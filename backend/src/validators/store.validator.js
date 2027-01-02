import { z } from 'zod';

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid MongoDB ID');

const nullablePurchasePrice = z
  .union([z.null(), z.literal(''), z.coerce.number().min(0, 'Purchase price must be 0 or greater')])
  .optional()
  .transform((v) => {
    if (v === undefined) return undefined;
    if (v === null || v === '') return null;
    return v;
  });

export const idParamSchema = z.object({
  id: objectId,
});

export const createCategorySchema = z.object({
  code: z.string().trim().min(2).max(30).optional(),
  nameEn: z.string().trim().min(2).max(100),
  nameAm: z.string().trim().max(100).optional(),
  description: z.string().trim().max(300).optional(),
  icon: z.string().trim().max(40).optional(),
  color: z.string().trim().regex(/^#[0-9a-fA-F]{3,8}$/, 'Color must be a valid hex code').optional(),
  isActive: z.boolean().optional(),
});

export const updateCategorySchema = createCategorySchema.partial();

export const createMedicineSchema = z.object({
  sku: z.string().trim().max(30).optional(),
  medicineName: z.string().trim().max(140).optional(),
  genericName: z.string().trim().min(2).max(140),
  genericNameAm: z.string().trim().max(140).optional(),
  brandName: z.string().trim().max(120).optional(),
  manufacturer: z.string().trim().max(140).optional(),
  category: z.string().trim().min(2).max(100),
  categoryId: objectId.optional().nullable(),
  dosageForm: z
    .enum(['TABLET', 'CAPSULE', 'SYRUP', 'INJECTION', 'CREAM', 'DROPS', 'INHALER', 'OTHER'])
    .default('TABLET'),
  strength: z.string().trim().max(60).optional(),
  unit: z
    .enum(['TAB', 'CAP', 'BOTTLE', 'VIAL', 'TUBE', 'BOX', 'PACK', 'UNIT'])
    .default('TAB'),
  sellingPrice: z.coerce.number().min(0).default(300),
  purchasePrice: nullablePurchasePrice,
  reorderLevel: z.coerce.number().int().min(0).default(20),
  description: z.string().trim().max(400).optional(),
  requiresPrescription: z.boolean().optional(),
  isActive: z.boolean().optional(),
  initialStock: z
    .object({
      quantity: z.coerce.number().int().min(1).max(100000),
      batchNumber: z.string().trim().min(1).max(60),
      expiryDate: z.string().min(4),
      supplierId: objectId.optional().nullable(),
      purchasePrice: nullablePurchasePrice,
      sellingPrice: z.coerce.number().min(0).optional(),
      manufactureDate: z.string().optional().nullable(),
    })
    .optional()
    .nullable(),
});

export const reassignCategorySchema = z.object({
  targetCategoryId: objectId,
});

export const profitQuerySchema = z.object({
  preset: z
    .enum([
      'TODAY',
      'YESTERDAY',
      'THIS_WEEK',
      'LAST_WEEK',
      'THIS_MONTH',
      'LAST_MONTH',
      'SINGLE_DATE',
      'CUSTOM_RANGE',
      'MULTIPLE_RANGES',
      'ALL',
    ])
    .optional()
    .default('THIS_MONTH'),
  datePreset: z.string().trim().max(40).optional(),
  date: z.string().trim().max(30).optional(),
  singleDate: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  dateRanges: z.any().optional(),
  timezone: z.string().trim().max(80).optional(),
  category: z.string().trim().max(100).optional(),
  q: z.string().trim().max(100).optional(),
  format: z.enum(['json', 'pdf']).optional().default('json'),
  orientation: z.enum(['portrait', 'landscape']).optional(),
});

export const updateMedicineSchema = createMedicineSchema.partial();

export const createSupplierSchema = z.object({
  supplierCode: z.string().trim().max(30).optional(),
  name: z.string().trim().min(2).max(160),
  contactPerson: z.string().trim().max(120).optional(),
  phone: z.string().trim().min(6).max(40),
  address: z.string().trim().max(250).optional(),
  notes: z.string().trim().max(500).optional(),
  isActive: z.boolean().optional(),
});

export const updateSupplierSchema = createSupplierSchema.partial();

export const createPurchaseSchema = z.object({
  supplierId: objectId,
  purchaseDate: z.string().optional(),
  receivedDate: z.string().optional(),
  supplierInvoiceRef: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(500).optional(),
  items: z
    .array(
      z.object({
        medicineId: objectId,
        batchNumber: z.string().trim().min(1).max(60),
        quantity: z.coerce.number().int().min(1).max(100000),
        purchaseCost: nullablePurchasePrice,
        sellingPrice: z.coerce.number().min(0),
        manufactureDate: z.string().optional().nullable(),
        expiryDate: z.string().min(4),
      })
    )
    .min(1),
});

export const batchAdjustmentSchema = z.object({
  batchId: objectId,
  transactionType: z.enum(['RETURN', 'ADJUSTMENT', 'EXPIRED', 'DAMAGED']),
  quantityChange: z.coerce.number().int().refine((n) => n !== 0, 'Quantity change must be non-zero'),
  reason: z.string().trim().min(3).max(300),
});

export const dispensePrescriptionSchema = z.object({
  items: z
    .array(
      z.object({
        prescriptionItemId: objectId,
        quantityToDispense: z.coerce.number().int().min(1).max(1000).optional(),
        preferredBatchId: objectId.optional(),
      })
    )
    .optional(),
  notes: z.string().trim().max(300).optional(),
});

export const ledgerQuerySchema = z.object({
  medicineId: objectId.optional(),
  transactionType: z.enum(['ALL', 'PURCHASE', 'DISPENSING', 'RETURN', 'ADJUSTMENT', 'EXPIRED', 'DAMAGED']).default('ALL'),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

export const directBatchSchema = z.object({
  medicineId: objectId,
  supplierId: objectId.optional().nullable(),
  batchNumber: z.string().trim().min(1).max(60),
  quantity: z.coerce.number().int().min(1).max(100000),
  purchaseCost: nullablePurchasePrice,
  sellingPrice: z.coerce.number().min(0).optional(),
  purchaseDate: z.string().optional().nullable(),
  manufactureDate: z.string().optional().nullable(),
  expiryDate: z.string().min(4),
  notes: z.string().trim().max(300).optional(),
});

export const verifyBatchSchema = z.object({
  batchNumber: z.string().trim().min(1).max(60),
  expiryDate: z.string().min(4),
  manufactureDate: z.string().optional().nullable(),
  purchaseCost: z.coerce.number().min(0).optional(),
  sellingPrice: z.coerce.number().min(0).optional(),
});

export const updateBatchSchema = z
  .object({
    batchNumber: z.string().trim().min(1, 'Batch number cannot be empty').max(60).optional(),
    expiryDate: z
      .string()
      .trim()
      .min(4, 'Valid expiry date is required')
      .refine((v) => !Number.isNaN(new Date(v).getTime()), 'Invalid expiry date format')
      .optional(),
    manufactureDate: z
      .union([
        z.literal(''),
        z.null(),
        z
          .string()
          .trim()
          .refine((v) => !Number.isNaN(new Date(v).getTime()), 'Invalid manufacture date format'),
      ])
      .optional(),
    unitCost: z.coerce.number().min(0, 'Purchase price must be 0 or greater').optional(),
    purchaseCost: z.coerce.number().min(0, 'Purchase price must be 0 or greater').optional(),
    sellingPrice: z.union([z.null(), z.literal(''), z.coerce.number().min(0)]).optional(),
    remainingQuantity: z.coerce.number().int().min(0, 'Quantity must be 0 or greater').max(1000000).optional(),
    supplierId: z.union([z.null(), z.literal(''), objectId]).optional(),
    branch: z.string().trim().max(120).optional(),
    reason: z.string().trim().max(300).optional(),
  })
  .refine(
    (d) =>
      d.batchNumber !== undefined ||
      d.expiryDate !== undefined ||
      d.manufactureDate !== undefined ||
      d.unitCost !== undefined ||
      d.purchaseCost !== undefined ||
      d.sellingPrice !== undefined ||
      d.remainingQuantity !== undefined ||
      d.supplierId !== undefined ||
      d.branch !== undefined,
    { message: 'At least one editable batch field must be provided.' }
  );

export const updateExpirySettingSchema = z.object({
  expiryAlertDays: z.coerce.number().int().min(1).max(365),
});

export const createManualPrescriptionSchema = z.object({
  patientId: objectId,
  visitId: objectId,
  prescribingDoctorName: z.string().trim().min(2, 'Prescribing doctor name is required').max(140),
  manualPrescriptionDate: z.string().optional().nullable(),
  clinicalNotes: z.string().trim().max(500).optional(),
  items: z
    .array(
      z.object({
        medicineId: objectId.optional().nullable(),
        medicineName: z.string().trim().min(2).max(140),
        strength: z.string().trim().max(60).optional(),
        dosage: z.string().trim().min(1).max(80).default('As handwritten'),
        frequency: z.string().trim().min(1).max(80).default('As directed'),
        durationDays: z.coerce.number().int().min(1).max(365).default(1),
        quantity: z.coerce.number().int().min(1).max(1000),
        route: z
          .enum(['ORAL', 'TOPICAL', 'INJECTION', 'IV', 'IM', 'SC', 'OPHTHALMIC', 'OTIC', 'NASAL', 'INHALATION', 'RECTAL', 'OTHER'])
          .default('ORAL'),
        instructions: z.string().trim().max(300).optional(),
        isAvailableInClinic: z.boolean().optional().default(true),
        unavailableNote: z.string().trim().max(300).optional(),
      })
    )
    .min(1, 'At least one medicine item is required'),
});

export const reportQuerySchema = z.object({
  type: z
    .enum([
      'CURRENT_STOCK',
      'STOCK_IN',
      'STOCK_OUT',
      'PURCHASES',
      'DISPENSING',
      'LOW_STOCK',
      'OUT_OF_STOCK',
      'NEAR_EXPIRY',
      'EXPIRED_STOCK',
      'DAMAGED_STOCK',
      'ADJUSTMENTS',
      'TOP_DISPENSED',
      'MEDICINE_SALES',
      'VALUATION',
    ])
    .default('CURRENT_STOCK'),
  preset: z.string().trim().max(40).optional(),
  datePreset: z.string().trim().max(40).optional(),
  date: z.string().trim().max(30).optional(),
  singleDate: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  dateRanges: z.any().optional(),
  timezone: z.string().trim().max(80).optional(),
  format: z.enum(['json', 'pdf', 'xlsx']).default('json'),
  orientation: z.enum(['portrait', 'landscape']).optional(),
});

export const walkInSaleSchema = z.object({
  customerType: z.enum(['WALK_IN', 'PATIENT']).default('WALK_IN'),
  patientId: objectId.optional().nullable(),
  walkInCustomerName: z.string().trim().max(140).optional().default(''),
  walkInCustomerPhone: z.string().trim().max(40).optional().default(''),
  paymentMethod: z.string().trim().min(2, 'Payment method is required.').max(40),
  externalTransactionRef: z.string().trim().max(100).optional().default(''),
  notes: z.string().trim().max(300).optional().default(''),
  prescriptionId: objectId.optional().nullable(),
  priceChangeAcknowledged: z.boolean().optional().default(false),
  expectedUnitPrices: z
    .record(z.string(), z.coerce.number().min(0))
    .optional(),
  matchedItemSources: z
    .array(
      z.object({
        medicineId: objectId,
        source: z.enum(['PHARMACY_SEARCH', 'MANUAL_TEXT_MATCHED']).default('MANUAL_TEXT_MATCHED'),
        manualEntryName: z.string().trim().max(200).optional().default(''),
      })
    )
    .optional()
    .default([]),
  items: z
    .array(
      z.object({
        medicineId: objectId,
        quantity: z.coerce.number().int().min(1).max(1000),
      })
    )
    .min(1, 'At least one medicine item is required'),
});

export const listWalkInSalesQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  preset: z.string().trim().max(40).optional(),
  datePreset: z.string().trim().max(40).optional(),
  date: z.string().trim().max(30).optional(),
  singleDate: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  dateRanges: z.any().optional(),
  timezone: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const stockCheckSchema = z.object({
  confirmAndCreateInvoice: z.boolean().optional().default(false),
  items: z
    .array(
      z.object({
        lineId: z.string().trim().max(80).optional(),
        medicineName: z.string().trim().min(1).max(160),
        matchedMedicineId: z.union([z.null(), z.literal(''), objectId]).optional(),
        requestedQty: z.coerce.number().int().min(1).max(1000).default(1),
        dosage: z.string().trim().max(80).optional().default('As prescribed'),
        frequency: z.string().trim().max(80).optional().default('As directed'),
        durationDays: z.coerce.number().int().min(1).max(365).optional().default(5),
        route: z
          .enum(['ORAL', 'TOPICAL', 'INJECTION', 'IV', 'IM', 'SC', 'OPHTHALMIC', 'OTIC', 'NASAL', 'INHALATION', 'RECTAL', 'OTHER'])
          .optional()
          .default('ORAL'),
        instructions: z.string().trim().max(300).optional().default(''),
        source: z
          .enum(['PHARMACY_SEARCH', 'MANUAL_TEXT_MATCHED'])
          .optional()
          .default('MANUAL_TEXT_MATCHED'),
        note: z.string().trim().max(300).optional().default(''),
      })
    )
    .min(1, 'Add at least one medicine line to check stock.'),
});

export const reportOutOfStockSchema = z.object({
  unavailableMedicines: z
    .array(z.string().trim().min(1).max(160))
    .min(1, 'Specify at least one unavailable medicine.'),
  note: z.string().trim().max(500).optional().default(''),
});
