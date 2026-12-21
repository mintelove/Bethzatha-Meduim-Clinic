import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { env, validateRuntimeEnv } from '../src/config/env.js';
import { connectDatabase, disconnectDatabase, pingDatabase } from '../src/config/db.js';

const runVerification = async () => {
  const verificationId = `verify_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const collectionName = 'connection_verifications';

  try {
    validateRuntimeEnv();
    console.log(`[Verify] Connecting to MongoDB Atlas (db: ${env.dbName})...`);
    await connectDatabase(env.mongodbUri, env.dbName);

    const dbName = mongoose.connection.name;
    console.log(`[Verify] Connected. Active database: ${dbName}`);

    const pingOk = await pingDatabase();
    console.log(`[Verify] Database ping result: ${pingOk ? 'OK (1)' : 'FAILED'}`);
    if (!pingOk) {
      throw new Error('Database ping failed.');
    }

    const collection = mongoose.connection.db.collection(collectionName);
    const testDoc = {
      verificationId,
      purpose: 'phase-1.5-atlas-verification',
      createdAt: new Date(),
    };

    const insertRes = await collection.insertOne(testDoc);
    console.log(`[Verify] Write test succeeded. Inserted _id: ${insertRes.insertedId}`);

    const readBack = await collection.findOne({ _id: insertRes.insertedId });
    if (!readBack || readBack.verificationId !== verificationId) {
      throw new Error('Read-back verification mismatch.');
    }
    console.log(
      `[Verify] Read-back & content verification passed (verificationId=${readBack.verificationId}).`
    );

    const deleteRes = await collection.deleteOne({ _id: insertRes.insertedId });
    const afterDelete = await collection.findOne({ _id: insertRes.insertedId });
    if (deleteRes.deletedCount !== 1 || afterDelete !== null) {
      throw new Error('Temporary document cleanup verification failed.');
    }
    console.log('[Verify] Cleanup confirmed (deletedCount=1, record removed).');
  } finally {
    await disconnectDatabase();
  }
};

runVerification()
  .then(() => {
    console.log('[Verify] ALL ATLAS CHECKS PASSED.');
    process.exit(0);
  })
  .catch((err) => {
    console.error('[Verify Error]', err.message);
    process.exit(1);
  });
