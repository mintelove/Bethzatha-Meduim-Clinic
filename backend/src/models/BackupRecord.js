import mongoose from 'mongoose';

const backupRecordSchema = new mongoose.Schema(
  {
    backupNumber: { type: String, required: true, trim: true, uppercase: true },
    fileName: { type: String, required: true, trim: true },
    databaseName: { type: String, required: true, trim: true },
    sizeBytes: { type: Number, required: true, min: 0 },
    sha256: { type: String, required: true, trim: true },
    collectionCounts: { type: mongoose.Schema.Types.Mixed, default: {} },
    totalDocuments: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: ['CREATED', 'VERIFIED_RESTORABLE', 'VERIFICATION_FAILED'],
      default: 'CREATED',
    },
    lastVerifiedAt: { type: Date, default: null },
    verifiedCollectionCounts: { type: mongoose.Schema.Types.Mixed, default: null },
    notes: { type: String, trim: true, maxlength: 300, default: '' },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

backupRecordSchema.index({ backupNumber: 1 }, { unique: true });
backupRecordSchema.index({ createdAt: -1 });

const BackupRecord = mongoose.model('BackupRecord', backupRecordSchema);
export default BackupRecord;
