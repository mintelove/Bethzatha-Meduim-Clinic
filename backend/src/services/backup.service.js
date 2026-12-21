import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import BackupRecord from '../models/BackupRecord.js';
import { getNextSequence } from '../models/Counter.js';
import { ApiError } from '../utils/ApiError.js';
import { recordAuditLog } from './audit.service.js';

const { EJSON } = mongoose.mongo.BSON;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const getBackupDir = () =>
  path.resolve(process.env.BACKUP_DIR || path.join(__dirname, '../../backups'));

export const getBackupPolicy = () => ({
  schedule: process.env.BACKUP_CRON_SCHEDULE || 'Daily 02:00 EAT (Atlas Continuous + Logical EJSON)',
  retentionCount: Number(process.env.BACKUP_RETENTION_COUNT || 30),
  storageLocation: 'Encrypted Atlas M0/Dedicated Snapshots + Local Restricted backend/backups/ (.gitignore excluded)',
});

const safeResolveBackupPath = (fileName) => {
  const baseDir = getBackupDir();
  const cleanName = path.basename(String(fileName || ''));
  const resolved = path.resolve(baseDir, cleanName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new ApiError(400, 'INVALID_BACKUP_PATH', 'Invalid backup filename.');
  }
  return resolved;
};

export const createDatabaseBackup = async ({ actor = null, notes = '', reqMeta = {} } = {}) => {
  const db = mongoose.connection.db;
  if (!db) {
    throw new ApiError(503, 'DB_DISCONNECTED', 'Database connection is unavailable.');
  }

  const backupDir = getBackupDir();
  await fs.mkdir(backupDir, { recursive: true });

  const now = new Date();
  const dateBucket = now.toISOString().slice(0, 10);
  const compactDate = dateBucket.replace(/-/g, '');
  const seq = await getNextSequence(`backup:${dateBucket}`);
  const backupNumber = `BKP-${compactDate}-${String(seq).padStart(4, '0')}`;
  const fileName = `${backupNumber}.json.gz`;
  const filePath = safeResolveBackupPath(fileName);

  const cols = await db.listCollections().toArray();
  const collectionNames = cols
    .map((c) => c.name)
    .filter((n) => !n.startsWith('system.') && n !== 'backuprecords')
    .sort();

  const collectionsData = {};
  const collectionCounts = {};
  let totalDocuments = 0;

  for (const name of collectionNames) {
    const docs = await db.collection(name).find({}).toArray();
    collectionsData[name] = docs;
    collectionCounts[name] = docs.length;
    totalDocuments += docs.length;
  }

  const snapshot = {
    meta: {
      backupNumber,
      databaseName: mongoose.connection.name,
      createdAt: now.toISOString(),
      totalDocuments,
      collectionCounts,
    },
    collections: collectionsData,
  };

  const jsonPayload = EJSON.stringify(snapshot, { relaxed: false });
  const compressed = zlib.gzipSync(Buffer.from(jsonPayload, 'utf8'));
  const sha256 = crypto.createHash('sha256').update(compressed).digest('hex');

  await fs.writeFile(filePath, compressed);

  const record = await BackupRecord.create({
    backupNumber,
    fileName,
    databaseName: mongoose.connection.name,
    sizeBytes: compressed.length,
    sha256,
    collectionCounts,
    totalDocuments,
    status: 'CREATED',
    notes,
    createdBy: actor?._id || null,
  });

  // Retention pruning (keep newest retentionCount files/records)
  const retention = getBackupPolicy().retentionCount;
  const oldRecords = await BackupRecord.find({})
    .sort({ createdAt: -1 })
    .skip(retention)
    .lean();
  for (const old of oldRecords) {
    try {
      await fs.unlink(safeResolveBackupPath(old.fileName));
    } catch {
      // Ignore already-deleted files
    }
    await BackupRecord.deleteOne({ _id: old._id });
  }

  await recordAuditLog({
    actor,
    action: 'BACKUP_CREATED',
    entityType: 'BackupRecord',
    entityId: record._id,
    metadata: {
      backupNumber,
      totalDocuments,
      sizeBytes: compressed.length,
      sha256,
    },
    reqMeta,
  });

  return record.toObject();
};

export const listBackups = async () => {
  const backups = await BackupRecord.find({})
    .sort({ createdAt: -1 })
    .limit(50)
    .populate('createdBy', 'username displayName')
    .lean();
  return {
    backups,
    policy: getBackupPolicy(),
  };
};

export const verifyAndTestRestoreBackup = async (backupId, actor = null, reqMeta = {}) => {
  const record = await BackupRecord.findById(backupId);
  if (!record) {
    throw new ApiError(404, 'BACKUP_NOT_FOUND', 'Backup record not found.');
  }

  const filePath = safeResolveBackupPath(record.fileName);
  const compressed = await fs.readFile(filePath).catch(() => null);
  if (!compressed) {
    record.status = 'VERIFICATION_FAILED';
    await record.save();
    throw new ApiError(404, 'BACKUP_FILE_MISSING', 'Backup archive file missing from storage.');
  }

  const actualSha = crypto.createHash('sha256').update(compressed).digest('hex');
  if (actualSha !== record.sha256) {
    record.status = 'VERIFICATION_FAILED';
    await record.save();
    throw new ApiError(409, 'BACKUP_CORRUPTED', 'SHA-256 checksum mismatch on backup archive.');
  }

  const decompressed = zlib.gunzipSync(compressed).toString('utf8');
  const snapshot = EJSON.parse(decompressed);

  // Restore into an isolated temporary verification database on the active MongoDB cluster
  const sandboxDbName = `betezata_restore_verify_${Date.now()}`;
  const sandboxConn = mongoose.connection.useDb(sandboxDbName, { useCache: false });
  const sandboxDb = sandboxConn.db;

  const verifiedCounts = {};
  let restoredDocuments = 0;

  try {
    const collections = snapshot.collections || {};
    for (const [colName, docs] of Object.entries(collections)) {
      if (Array.isArray(docs) && docs.length > 0) {
        await sandboxDb.collection(colName).insertMany(docs, { ordered: false });
      }
      const insertedCount = await sandboxDb.collection(colName).countDocuments();
      verifiedCounts[colName] = insertedCount;
      restoredDocuments += insertedCount;

      const expectedCount = record.collectionCounts?.[colName] ?? 0;
      if (insertedCount !== expectedCount) {
        record.status = 'VERIFICATION_FAILED';
        await record.save();
        throw new ApiError(
          500,
          'RESTORE_COUNT_MISMATCH',
          `Verification failed for collection ${colName}: expected ${expectedCount}, restored ${insertedCount}.`
        );
      }
    }

    record.status = 'VERIFIED_RESTORABLE';
    record.lastVerifiedAt = new Date();
    record.verifiedCollectionCounts = verifiedCounts;
    await record.save();

    await recordAuditLog({
      actor,
      action: 'BACKUP_RESTORE_VERIFIED',
      entityType: 'BackupRecord',
      entityId: record._id,
      metadata: {
        backupNumber: record.backupNumber,
        restoredDocuments,
        collectionsVerified: Object.keys(verifiedCounts).length,
      },
      reqMeta,
    });

    return {
      backupNumber: record.backupNumber,
      sha256Verified: true,
      restoredDocuments,
      collectionsVerified: Object.keys(verifiedCounts).length,
      verifiedCollectionCounts: verifiedCounts,
      verifiedAt: record.lastVerifiedAt,
    };
  } finally {
    await sandboxDb.dropDatabase().catch(() => {});
  }
};

export const getBackupDownloadBuffer = async (backupId) => {
  const record = await BackupRecord.findById(backupId).lean();
  if (!record) {
    throw new ApiError(404, 'BACKUP_NOT_FOUND', 'Backup record not found.');
  }
  const filePath = safeResolveBackupPath(record.fileName);
  const buffer = await fs.readFile(filePath).catch(() => null);
  if (!buffer) {
    throw new ApiError(404, 'BACKUP_FILE_MISSING', 'Backup archive file missing from storage.');
  }
  return { fileName: record.fileName, buffer };
};
