import http from 'node:http';
import app from './app.js';
import { env, validateRuntimeEnv } from './config/env.js';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { initSocketServer } from './config/socket.js';
import { seedInitialUsers } from './seeds/initSystem.js';
import { getOrCreateGlobalSettings } from './models/Setting.js';
import { seedDefaultLabCatalog } from './seeds/labCatalogSeed.js';
import { seedDefaultStoreCategories } from './seeds/storeCatalogSeed.js';
import { seedDefaultUltrasoundTemplates } from './seeds/ultrasoundTemplateSeed.js';
import { seedDefaultClinicRoomsAndBeds } from './seeds/clinicBedsSeed.js';
import { expirePreviousDayOpdQueueEntries } from './services/queueLifecycle.service.js';

const bootstrap = async () => {
  try {
    validateRuntimeEnv();
    await connectDatabase(env.mongodbUri, env.dbName);
    console.log(`[DB] Connected to MongoDB Atlas (database: ${env.dbName}).`);

    await getOrCreateGlobalSettings();
    await seedDefaultLabCatalog();
    await seedDefaultStoreCategories();
    await seedDefaultUltrasoundTemplates();
    await seedDefaultClinicRoomsAndBeds();

    if (env.seedInitialUsers) {
      const seeded = await seedInitialUsers();
      if (seeded.length > 0) {
        console.log(`[Seed] Created initial accounts: ${seeded.join(', ')}`);
      } else {
        console.log('[Seed] Initial accounts already present.');
      }
    }

    // Expire any stale previous-day OPD queue entries on startup and every 5 minutes
    const initExpiry = await expirePreviousDayOpdQueueEntries({ force: true, emitSocket: false });
    if (initExpiry.expiredCount > 0 || initExpiry.completedSynced > 0) {
      console.log(
        `[QueueLifecycle] Startup sync (${initExpiry.todayBucket} Africa/Addis_Ababa): expired=${initExpiry.expiredCount}, completedSynced=${initExpiry.completedSynced}`
      );
    }
    const queueExpiryInterval = setInterval(() => {
      expirePreviousDayOpdQueueEntries({ emitSocket: true }).catch((err) => {
        console.error('[QueueLifecycle] Scheduled expiration error:', err.message);
      });
    }, 5 * 60 * 1000);
    if (typeof queueExpiryInterval.unref === 'function') queueExpiryInterval.unref();

    const httpServer = http.createServer(app);
    initSocketServer(httpServer);

    httpServer.listen(env.port, '0.0.0.0', () => {
      console.log(
        `[Server] Bethzatha Medium Clinic API running on http://0.0.0.0:${env.port} (${env.nodeEnv})`
      );
    });

    const shutdown = async (signal) => {
      console.log(`[Server] ${signal} received. Shutting down gracefully...`);
      clearInterval(queueExpiryInterval);
      httpServer.close(async () => {
        await disconnectDatabase();
        process.exit(0);
      });
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  } catch (err) {
    console.error('[Startup Error]', err.message);
    process.exit(1);
  }
};

bootstrap();
