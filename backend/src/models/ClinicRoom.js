import mongoose from 'mongoose';

const clinicRoomSchema = new mongoose.Schema(
  {
    roomNumber: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 30,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    wardType: {
      type: String,
      enum: [
        'OBSERVATION',
        'GENERAL',
        'PRIVATE',
        'SEMI_PRIVATE',
        'EMERGENCY',
        'MATERNITY',
        'PEDIATRIC',
        'ISOLATION',
      ],
      default: 'GENERAL',
    },
    floor: {
      type: String,
      trim: true,
      maxlength: 40,
      default: 'Ground Floor',
    },
    dailyPrice: {
      type: Number,
      min: 0,
      default: null,
    },
    roomStatus: {
      type: String,
      enum: ['AVAILABLE', 'OCCUPIED', 'MAINTENANCE', 'INACTIVE'],
      default: 'AVAILABLE',
    },
    description: {
      type: String,
      trim: true,
      maxlength: 300,
      default: '',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

clinicRoomSchema.index({ roomNumber: 1 }, { unique: true });

const ClinicRoom = mongoose.model('ClinicRoom', clinicRoomSchema);
export default ClinicRoom;
