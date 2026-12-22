import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import argon2 from 'argon2';
import mongoose from 'mongoose';
import BackupRecord from '../models/BackupRecord.js';
import User from '../models/User.js';
import { getNextSequence } from '../models/Counter.js';
import { ROLES, isAdminRole } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { recordAuditLog } from './audit.service.js';

const { EJSON } = mongoose.mongo.BSON;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PRESERVED_COLLECTIONS = new Set(['auditlogs', 'backuprecords']);
const MAX_UPLOAD_COMPRESSED_BYTES = 25 * 1024 * 1024; // 25 MB gzipped
const MAX_UNCOMPRESSED_BYTES = 150 * 1024 * 1024; // 150 MB EJSON guard

// Dependency-aware order so parent records exist before child records
const COLLECTION_RESTORE_ORDER = [
  'settings',
  'counters',
  'users',
  'medicinecategories',
  'suppliers',
  'medicines',
  'inventorybatches',
  'purchases',
  'laboratorytestcategories',
  'laboratorytesttypes',
  'ultrasoundtemplates',
  'patients',
  'allergies',
  'patientvisits',
  'appointments',
  'patienttransferevents',
  'vitalsigns',
  'consultations',
  'diagnoses',
  'laboratoryrequests',
  'laboratoryrequestitems',
  'laboratoryresults',
  'ultrasoundrequests',
  'ultrasoundreports',
  'prescriptions',
  'prescriptionitems',
  'invoices',
  'invoiceitems',
  'payments',
  'receipts',
  'refunds',
  'stocktransactions',
  'notifications',
];

// Business unique keys used for duplicate detection during MERGE restore
const UNIQUE_BUSINESS_KEYS = {
  users: ['usernameNormalized'],
  patients: ['patientCode'],
  patientvisits: ['visitNumber'],
  appointments: ['appointmentNumber'],
  invoices: ['invoiceNumber'],
  payments: ['paymentNumber'],
  receipts: ['receiptNumber'],
  laboratoryrequests: ['requestNumber'],
  ultrasoundrequests: ['requestNumber'],
  ultrasoundreports: ['reportNumber'],
  prescriptions: ['prescriptionNumber'],
  purchases: ['purchaseNumber'],
  medicines: ['sku'],
  medicinecategories: ['code'],
  laboratorytestcategories: ['code'],
  laboratorytesttypes: ['code'],
  ultrasoundtemplates: ['code'],
  suppliers: ['code'],
};

const SAFE_COLLECTION_NAME = /^[a-zA-Z0-9_]+$/;

export const getBackupDir = () =>
  path.resolve(process.env.BACKUP_DIR || path.join(__dirname, '../../backups'));

export const getBackupPolicy = () => ({
  schedule: process.env.BACKUP_CRON_SCHEDULE || 'Daily 02:00 EAT (Atlas Continuous + Logical EJSON)',
  retentionCount: Number(process.env.BACKUP_RETENTION_COUNT || 30),
  storageLocation: 'Encrypted Atlas M0/Dedicated Snapshots + Local Restricted backend/backups/ (.gitignore excluded)',
  preservedOnOverwrite: Array.from(PRESERVED_COLLECTIONS),
  supportedExportFormats: ['MONGODB_EJSON_GZ', 'EXCEL_XLSX', 'PDF_SUMMARY'],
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

const orderCollectionNames = (names) => {
  const rank = new Map(COLLECTION_RESTORE_ORDER.map((n, i) => [n, i]));
  return [...names].sort((a, b) => {
    const ra = rank.has(a) ? rank.get(a) : 1000;
    const rb = rank.has(b) ? rank.get(b) : 1000;
    if (ra !== rb) return ra - rb;
    return a.localeCompare(b);
  });
};

const verifyAdminDoublePasswordForRestore = async ({ actor, password, confirmPassword, reqMeta }) => {
  if (!actor || !isAdminRole(actor.role)) {
    throw new ApiError(403, 'FORBIDDEN', 'Only System Admin or Developer may execute database restoration.');
  }
  if (!password || !confirmPassword) {
    throw new ApiError(400, 'PASSWORD_CONFIRMATION_REQUIRED', 'Enter your administrative password twice.');
  }
  if (password !== confirmPassword) {
    throw new ApiError(400, 'PASSWORD_CONFIRMATION_MISMATCH', 'Both administrative password entries must match.');
  }
  const adminUser = await User.findById(actor._id).select('+passwordHash');
  if (!adminUser) {
    throw new ApiError(404, 'USER_NOT_FOUND', 'Authenticated Admin account not found.');
  }
  const ok = await argon2.verify(adminUser.passwordHash, password);
  if (!ok) {
    await recordAuditLog({
      actor,
      action: 'BACKUP_RESTORE_FAILED_AUTH',
      entityType: 'System',
      entityId: 'backup_restore',
      status: 'FAILURE',
      metadata: { reason: 'INVALID_ADMIN_PASSWORD' },
      reqMeta,
    });
    throw new ApiError(401, 'INVALID_ADMIN_PASSWORD', 'Administrative password verification failed.');
  }
};

export const validateBackupBuffer = (compressedBuffer) => {
  if (!Buffer.isBuffer(compressedBuffer) || compressedBuffer.length === 0) {
    throw new ApiError(400, 'INVALID_BACKUP_FILE', 'Backup archive is empty or unreadable.');
  }
  if (compressedBuffer.length > MAX_UPLOAD_COMPRESSED_BYTES) {
    throw new ApiError(400, 'BACKUP_TOO_LARGE', 'Compressed backup archive exceeds the 25 MB limit.');
  }

  const sha256 = crypto.createHash('sha256').update(compressedBuffer).digest('hex');

  let decompressed;
  try {
    decompressed = zlib.gunzipSync(compressedBuffer, { maxOutputLength: MAX_UNCOMPRESSED_BYTES });
  } catch {
    throw new ApiError(400, 'INVALID_GZIP_ARCHIVE', 'Uploaded file is not a valid gzip (.json.gz) MongoDB EJSON backup.');
  }

  let snapshot;
  try {
    snapshot = EJSON.parse(decompressed.toString('utf8'));
  } catch {
    throw new ApiError(400, 'INVALID_EJSON_SNAPSHOT', 'Backup contents are not valid MongoDB EJSON.');
  }

  if (!snapshot || typeof snapshot !== 'object' || !snapshot.collections || typeof snapshot.collections !== 'object' || Array.isArray(snapshot.collections)) {
    throw new ApiError(400, 'INVALID_BACKUP_SCHEMA', 'Backup archive is missing the required collections payload.');
  }

  const collectionCounts = {};
  let totalDocuments = 0;

  for (const [colName, docs] of Object.entries(snapshot.collections)) {
    if (!SAFE_COLLECTION_NAME.test(colName) || colName.startsWith('system.')) {
      throw new ApiError(400, 'INVALID_COLLECTION_NAME', `Invalid collection name in backup: ${colName}`);
    }
    if (!Array.isArray(docs)) {
      throw new ApiError(400, 'INVALID_COLLECTION_PAYLOAD', `Collection "${colName}" must be an array of documents.`);
    }
    collectionCounts[colName] = docs.length;
    totalDocuments += docs.length;
  }

  return {
    snapshot,
    sha256,
    sizeBytes: compressedBuffer.length,
    collectionCounts,
    totalDocuments,
    hasIndexes: Boolean(snapshot.indexes && typeof snapshot.indexes === 'object'),
    meta: snapshot.meta || {},
  };
};

const loadBackupFromSource = async ({ backupId = null, archiveBase64 = null, fileName = 'uploaded-backup.json.gz' }) => {
  if (backupId) {
    const record = await BackupRecord.findById(backupId).lean();
    if (!record) {
      throw new ApiError(404, 'BACKUP_NOT_FOUND', 'Backup record not found.');
    }
    const filePath = safeResolveBackupPath(record.fileName);
    const buffer = await fs.readFile(filePath).catch(() => null);
    if (!buffer) {
      throw new ApiError(404, 'BACKUP_FILE_MISSING', 'Backup archive file missing from storage.');
    }
    const parsed = validateBackupBuffer(buffer);
    if (parsed.sha256 !== record.sha256) {
      throw new ApiError(409, 'BACKUP_CORRUPTED', 'SHA-256 checksum mismatch on stored backup archive.');
    }
    return {
      ...parsed,
      sourceType: 'STORED_BACKUP',
      backupRecord: record,
      sourceLabel: record.backupNumber,
    };
  }

  if (archiveBase64) {
    const raw = String(archiveBase64).replace(/^data:[^;]+;base64,/, '').trim();
    const buffer = Buffer.from(raw, 'base64');
    const parsed = validateBackupBuffer(buffer);
    return {
      ...parsed,
      sourceType: 'UPLOADED_ARCHIVE',
      backupRecord: null,
      sourceLabel: path.basename(String(fileName || 'uploaded-backup.json.gz')),
    };
  }

  throw new ApiError(400, 'BACKUP_SOURCE_REQUIRED', 'Specify a stored backup ID or upload a .json.gz backup archive.');
};

const getUniqueKeyValue = (doc, fields = []) => {
  for (const field of fields) {
    const val = doc?.[field];
    if (val !== undefined && val !== null && val !== '') {
      return { field, value: val };
    }
  }
  return null;
};

const analyzeCollectionForMerge = async (db, colName, docs) => {
  const existingDocs = await db.collection(colName).find({}).toArray();
  const existingById = new Map(existingDocs.map((d) => [String(d._id), d]));
  const uniqueFields = UNIQUE_BUSINESS_KEYS[colName] || [];
  const existingByKey = new Map();

  if (uniqueFields.length > 0) {
    for (const d of existingDocs) {
      for (const f of uniqueFields) {
        if (d[f] !== undefined && d[f] !== null && d[f] !== '') {
          existingByKey.set(`${f}::${String(d[f]).toLowerCase()}`, d);
        }
      }
    }
  }

  let newCount = 0;
  let duplicateByIdCount = 0;
  let duplicateByKeyCount = 0;
  const plan = [];

  for (const incoming of docs) {
    const idStr = incoming._id !== undefined && incoming._id !== null ? String(incoming._id) : null;
    if (idStr && existingById.has(idStr)) {
      duplicateByIdCount += 1;
      plan.push({ incoming, matchType: 'ID', targetDoc: existingById.get(idStr) });
      continue;
    }
    let keyMatch = null;
    if (uniqueFields.length > 0) {
      const kv = getUniqueKeyValue(incoming, uniqueFields);
      if (kv) {
        const hit = existingByKey.get(`${kv.field}::${String(kv.value).toLowerCase()}`);
        if (hit) keyMatch = hit;
      }
    }
    if (keyMatch) {
      duplicateByKeyCount += 1;
      plan.push({ incoming, matchType: 'KEY', targetDoc: keyMatch });
      continue;
    }
    newCount += 1;
    plan.push({ incoming, matchType: 'NEW', targetDoc: null });
  }

  return {
    existingCount: existingDocs.length,
    newCount,
    duplicateByIdCount,
    duplicateByKeyCount,
    plan,
  };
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
  const indexesMeta = {};
  let totalDocuments = 0;

  for (const name of collectionNames) {
    const col = db.collection(name);
    const docs = await col.find({}).toArray();
    collectionsData[name] = docs;
    collectionCounts[name] = docs.length;
    totalDocuments += docs.length;

    try {
      const idxList = await col.indexes();
      indexesMeta[name] = idxList
        .filter((idx) => idx.name !== '_id_')
        .map(({ key, name: idxName, unique, sparse, expireAfterSeconds }) => ({
          key,
          name: idxName,
          ...(unique ? { unique: true } : {}),
          ...(sparse ? { sparse: true } : {}),
          ...(expireAfterSeconds !== undefined ? { expireAfterSeconds } : {}),
        }));
    } catch {
      indexesMeta[name] = [];
    }
  }

  const snapshot = {
    meta: {
      backupNumber,
      databaseName: mongoose.connection.name,
      createdAt: now.toISOString(),
      totalDocuments,
      collectionCounts,
      includesIndexes: true,
      formatVersion: 2,
    },
    indexes: indexesMeta,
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
      includesIndexes: true,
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

export const previewBackupRestore = async ({
  backupId = null,
  archiveBase64 = null,
  fileName = null,
  mode = 'MERGE',
  conflictPolicy = 'SKIP',
}) => {
  const db = mongoose.connection.db;
  if (!db) {
    throw new ApiError(503, 'DB_DISCONNECTED', 'Database connection is unavailable.');
  }

  const restoreMode = mode === 'OVERWRITE' ? 'OVERWRITE' : 'MERGE';
  const policy = conflictPolicy === 'UPDATE' ? 'UPDATE' : 'SKIP';
  const source = await loadBackupFromSource({ backupId, archiveBase64, fileName });

  const orderedCols = orderCollectionNames(Object.keys(source.snapshot.collections || {}));
  const collections = [];
  let totalIncoming = 0;
  let totalNew = 0;
  let totalDuplicates = 0;
  let totalExisting = 0;

  for (const colName of orderedCols) {
    const docs = source.snapshot.collections[colName] || [];
    const preserved = PRESERVED_COLLECTIONS.has(colName);
    if (preserved) {
      const existingCount = await db.collection(colName).countDocuments();
      collections.push({
        collection: colName,
        preserved: true,
        incomingCount: docs.length,
        existingCount,
        newCount: 0,
        duplicateByIdCount: 0,
        duplicateByKeyCount: 0,
        wouldInsert: 0,
        wouldUpdate: 0,
        wouldSkip: docs.length,
      });
      continue;
    }

    totalIncoming += docs.length;
    if (restoreMode === 'MERGE') {
      const analysis = await analyzeCollectionForMerge(db, colName, docs);
      const dupTotal = analysis.duplicateByIdCount + analysis.duplicateByKeyCount;
      totalNew += analysis.newCount;
      totalDuplicates += dupTotal;
      totalExisting += analysis.existingCount;

      collections.push({
        collection: colName,
        preserved: false,
        incomingCount: docs.length,
        existingCount: analysis.existingCount,
        newCount: analysis.newCount,
        duplicateByIdCount: analysis.duplicateByIdCount,
        duplicateByKeyCount: analysis.duplicateByKeyCount,
        wouldInsert: analysis.newCount,
        wouldUpdate: policy === 'UPDATE' ? dupTotal : 0,
        wouldSkip: policy === 'SKIP' ? dupTotal : 0,
      });
    } else {
      const existingCount = await db.collection(colName).countDocuments();
      totalExisting += existingCount;
      totalNew += docs.length;
      collections.push({
        collection: colName,
        preserved: false,
        incomingCount: docs.length,
        existingCount,
        newCount: docs.length,
        duplicateByIdCount: 0,
        duplicateByKeyCount: 0,
        wouldInsert: docs.length,
        wouldUpdate: 0,
        wouldSkip: 0,
        wouldReplace: existingCount,
      });
    }
  }

  const warnings = [];
  if (restoreMode === 'OVERWRITE') {
    warnings.push(
      'OVERWRITE mode replaces existing clinic collections with this backup. An automatic safety backup will be created before wiping any data.'
    );
    warnings.push('auditlogs and backuprecords are permanently preserved for security and accountability.');
  } else {
    warnings.push(
      policy === 'SKIP'
        ? 'MERGE mode (SKIP duplicates) preserves all existing records and inserts only missing documents.'
        : 'MERGE mode (UPDATE duplicates) inserts missing records and overwrites matching records by _id or unique business key.'
    );
  }
  if (!source.hasIndexes) {
    warnings.push('This older backup archive does not embed index metadata; active application indexes remain in place.');
  }

  return {
    sourceType: source.sourceType,
    sourceLabel: source.sourceLabel,
    sha256: source.sha256,
    sizeBytes: source.sizeBytes,
    mode: restoreMode,
    conflictPolicy: policy,
    backupMeta: source.meta,
    hasIndexes: source.hasIndexes,
    preservedCollections: Array.from(PRESERVED_COLLECTIONS),
    totals: {
      collectionsCount: collections.filter((c) => !c.preserved).length,
      totalIncoming,
      totalExisting,
      totalNew,
      totalDuplicates,
    },
    warnings,
    collections,
  };
};

export const executeBackupRestore = async ({
  backupId = null,
  archiveBase64 = null,
  fileName = null,
  mode = 'MERGE',
  conflictPolicy = 'SKIP',
  password = '',
  confirmPassword = '',
  confirmedDestructive = false,
  actor = null,
  reqMeta = {},
}) => {
  const db = mongoose.connection.db;
  if (!db) {
    throw new ApiError(503, 'DB_DISCONNECTED', 'Database connection is unavailable.');
  }

  const restoreMode = mode === 'OVERWRITE' ? 'OVERWRITE' : 'MERGE';
  const policy = conflictPolicy === 'UPDATE' ? 'UPDATE' : 'SKIP';

  if (restoreMode === 'OVERWRITE') {
    if (!confirmedDestructive) {
      throw new ApiError(400, 'CONFIRMATION_REQUIRED', 'Explicit confirmation is required for Overwrite restoration.');
    }
    await verifyAdminDoublePasswordForRestore({ actor, password, confirmPassword, reqMeta });
  } else if (!actor || !isAdminRole(actor.role)) {
    throw new ApiError(403, 'FORBIDDEN', 'Only System Admin or Developer may execute database restoration.');
  }

  const source = await loadBackupFromSource({ backupId, archiveBase64, fileName });

  // Automatic safety backup before ANY overwrite restore
  let safetyBackup = null;
  if (restoreMode === 'OVERWRITE') {
    safetyBackup = await createDatabaseBackup({
      actor,
      notes: `Automatic safety backup before OVERWRITE restore from ${source.sourceLabel}`,
      reqMeta,
    });
  }

  const orderedCols = orderCollectionNames(Object.keys(source.snapshot.collections || {}));
  const summary = {};
  let totalInserted = 0;
  let totalUpdated = 0;
  let totalSkipped = 0;
  let totalDeleted = 0;
  const warnings = [];

  for (const colName of orderedCols) {
    if (PRESERVED_COLLECTIONS.has(colName)) {
      summary[colName] = { preserved: true, skipped: (source.snapshot.collections[colName] || []).length };
      continue;
    }

    const docs = source.snapshot.collections[colName] || [];
    const col = db.collection(colName);

    if (restoreMode === 'MERGE') {
      const analysis = await analyzeCollectionForMerge(db, colName, docs);
      let inserted = 0;
      let updated = 0;
      let skipped = 0;

      for (const item of analysis.plan) {
        if (item.matchType === 'NEW') {
          await col.insertOne(item.incoming);
          inserted += 1;
        } else if (policy === 'UPDATE' && item.targetDoc) {
          const replacement = { ...item.incoming, _id: item.targetDoc._id };
          await col.replaceOne({ _id: item.targetDoc._id }, replacement);
          updated += 1;
        } else {
          skipped += 1;
        }
      }

      summary[colName] = { inserted, updated, skipped };
      totalInserted += inserted;
      totalUpdated += updated;
      totalSkipped += skipped;
    } else {
      const del = await col.deleteMany({});
      let inserted = 0;
      if (docs.length > 0) {
        await col.insertMany(docs, { ordered: false });
        inserted = docs.length;
      }

      const postCount = await col.countDocuments();
      if (postCount !== docs.length) {
        throw new ApiError(
          500,
          'RESTORE_VERIFICATION_MISMATCH',
          `Post-restore count mismatch in ${colName}: expected ${docs.length}, found ${postCount}. Safety backup ${safetyBackup?.backupNumber} is available.`
        );
      }

      // Restore embedded non-_id_ indexes if present
      const idxSpecs = source.snapshot.indexes?.[colName];
      if (Array.isArray(idxSpecs) && idxSpecs.length > 0) {
        for (const spec of idxSpecs) {
          try {
            const { key, ...opts } = spec;
            await col.createIndex(key, opts);
          } catch (err) {
            warnings.push(`Index notice on ${colName}.${spec.name || 'idx'}: ${err.message}`);
          }
        }
      }

      summary[colName] = {
        deleted: del.deletedCount || 0,
        inserted,
        verifiedCount: postCount,
      };
      totalDeleted += del.deletedCount || 0;
      totalInserted += inserted;
    }
  }

  await recordAuditLog({
    actor,
    action: 'BACKUP_RESTORED',
    entityType: 'BackupRecord',
    entityId: source.backupRecord?._id || source.sourceLabel,
    status: 'SUCCESS',
    metadata: {
      sourceType: source.sourceType,
      sourceLabel: source.sourceLabel,
      sha256: source.sha256,
      mode: restoreMode,
      conflictPolicy: policy,
      safetyBackupNumber: safetyBackup?.backupNumber || null,
      totals: { totalInserted, totalUpdated, totalSkipped, totalDeleted },
      preservedCollections: Array.from(PRESERVED_COLLECTIONS),
    },
    reqMeta,
  });

  return {
    sourceType: source.sourceType,
    sourceLabel: source.sourceLabel,
    mode: restoreMode,
    conflictPolicy: policy,
    safetyBackupNumber: safetyBackup?.backupNumber || null,
    preservedCollections: Array.from(PRESERVED_COLLECTIONS),
    totals: {
      totalInserted,
      totalUpdated,
      totalSkipped,
      totalDeleted,
    },
    warnings,
    collections: summary,
    restoredAt: new Date().toISOString(),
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
