import mongoose from 'mongoose';

const laboratoryRequestItemSchema = new mongoose.Schema(
  {
    labRequestId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'LaboratoryRequest',
      required: true,
    },
    visitId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PatientVisit',
      required: true,
    },
    testTypeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'LaboratoryTestType',
      required: true,
    },
    testCodeSnapshot: { type: String, required: true, trim: true },
    testNameSnapshotEn: { type: String, required: true, trim: true },
    testNameSnapshotAm: { type: String, trim: true, default: '' },
    departmentTypeSnapshot: {
      type: String,
      enum: ['LABORATORY', 'RADIOLOGY'],
      default: 'LABORATORY',
    },
    sampleTypeSnapshot: { type: String, trim: true, default: '' },
    unitPriceSnapshot: { type: Number, required: true, min: 0 },
    isPackageSnapshot: { type: Boolean, default: false },
    includedComponentsSnapshot: { type: [String], default: [] },
    itemStatus: {
      type: String,
      enum: [
        'PENDING_PAYMENT',
        'READY_FOR_SAMPLE',
        'SAMPLE_COLLECTED',
        'IN_TESTING',
        'COMPLETED',
        'CANCELLED',
      ],
      default: 'PENDING_PAYMENT',
    },
  },
  { timestamps: true }
);

laboratoryRequestItemSchema.index({ labRequestId: 1 });
laboratoryRequestItemSchema.index({ labRequestId: 1, testTypeId: 1 }, { unique: true });
laboratoryRequestItemSchema.index({ visitId: 1 });

const LaboratoryRequestItem = mongoose.model(
  'LaboratoryRequestItem',
  laboratoryRequestItemSchema
);
export default LaboratoryRequestItem;
