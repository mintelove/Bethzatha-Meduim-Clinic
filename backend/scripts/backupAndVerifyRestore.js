import 'dotenv/config';
import { env, validateRuntimeEnv } from '../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import {
  createDatabaseBackup,
  verifyAndTestRestoreBackup,
} from '../src/services/backup.service.js';

const run = async () => {
  const verifyRestore = process.argv.includes('--verify-restore');
  validateRuntimeEnv();
  await connectDatabase(env.mongodbUri, env.dbName);
  console.log(`[Backup CLI] Connected to MongoDB Atlas (${env.dbName}).`);

  const record = await createDatabaseBackup({
    actor: null,
    notes: 'Automated CLI backup snapshot',
  });
  console.log(
    `[Backup CLI] Created snapshot ${record.backupNumber} (${record.totalDocuments} docs, ${record.sizeBytes} bytes, sha256=${record.sha256})`
  );

  if (verifyRestore) {
    const verification = await verifyAndTestRestoreBackup(record._id);
    console.log(
      `[Backup CLI] Restoration test VERIFIED: ${verification.restoredDocuments} docs across ${verification.collectionsVerified} collections matched 100%.`
    );
  }

  await disconnectDatabase();
};

run().catch(async (err) => {
  console.error('[Backup CLI Error]', err.message);
  await disconnectDatabase().catch(() => {});
  process.exit(1);
});
