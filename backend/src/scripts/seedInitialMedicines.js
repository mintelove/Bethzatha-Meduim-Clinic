import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { seedInitialPharmacyCatalog } from '../seeds/initialMedicinesSeed.js';

dotenv.config();

const run = async () => {
  await mongoose.connect(process.env.MONGODB_URI, {
    dbName: process.env.DB_NAME || 'betezata_clinic',
  });
  const summary = await seedInitialPharmacyCatalog();
  console.log('[InitialPharmacySeed]', JSON.stringify(summary));
  await mongoose.disconnect();
};

run().catch((err) => {
  console.error('[InitialPharmacySeed] Error:', err);
  process.exit(1);
});
