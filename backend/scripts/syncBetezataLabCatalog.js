import { env } from '../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { syncBetezataLabCatalog } from '../src/seeds/labCatalogSeed.js';
import TestCategory from '../src/models/TestCategory.js';
import LaboratoryTestType from '../src/models/LaboratoryTestType.js';
import LaboratoryRequestItem from '../src/models/LaboratoryRequestItem.js';

const run = async () => {
  await connectDatabase(env.mongodbUri, env.dbName);
  const summary = await syncBetezataLabCatalog();

  const activeCategories = await TestCategory.find({ isActive: true }).sort({ sortOrder: 1 }).lean();
  const activeTests = await LaboratoryTestType.find({ isActive: true }).populate('categoryId', 'code departmentType').lean();
  const activeLabCategories = activeCategories.filter((c) => c.departmentType === 'LABORATORY');
  const activeLabTests = activeTests.filter((t) => t.categoryId?.departmentType === 'LABORATORY');
  const activeRadTests = activeTests.filter((t) => t.categoryId?.departmentType === 'RADIOLOGY');
  const pricedActiveTests = activeTests.filter((t) => t.price !== null && t.price !== undefined).length;
  const unpricedActiveTests = activeTests.filter((t) => t.price === null || t.price === undefined).length;
  const histCount = await LaboratoryRequestItem.countDocuments();

  const perCategory = {};
  for (const cat of activeCategories) {
    perCategory[cat.code] = activeTests.filter((t) => String(t.categoryId?._id) === String(cat._id)).length;
  }

  console.log(
    JSON.stringify(
      {
        database: env.dbName,
        summary,
        totals: {
          activeCategories: activeCategories.length,
          activeLabCategories: activeLabCategories.length,
          activeLabTests: activeLabTests.length,
          activeRadTests: activeRadTests.length,
          activeTestsTotal: activeTests.length,
          pricedActiveTests,
          unpricedActiveTests,
          historicalRequestItemsCount: histCount,
        },
        perCategory,
      },
      null,
      2
    )
  );
  await disconnectDatabase();
  process.exit(0);
};

run().catch(async (err) => {
  console.error(err);
  await disconnectDatabase().catch(() => {});
  process.exit(1);
});
