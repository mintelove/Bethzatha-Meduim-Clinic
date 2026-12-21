import { env } from '../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { initializeMedicineBatches } from '../src/services/batchInitialization.service.js';

const run = async () => {
  try {
    await connectDatabase(env.mongodbUri, env.dbName);
    const summary = await initializeMedicineBatches();
    console.log(JSON.stringify(summary, null, 2));
  } catch (err) {
    console.error('[BatchInit] Error:', err.message);
    process.exitCode = 1;
  } finally {
    await disconnectDatabase();
  }
};

run();
