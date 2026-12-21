import mongoose from 'mongoose';
import { ALL_ROLES, LANGUAGES, THEMES } from '../config/constants.js';

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 60,
    },
    usernameNormalized: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    displayName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      enum: ALL_ROLES,
      required: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    mustChangePassword: {
      type: Boolean,
      default: true,
    },
    isInitialAccount: {
      type: Boolean,
      default: false,
      immutable: true,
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
    tokenVersion: {
      type: Number,
      default: 0,
    },
    department: {
      type: String,
      trim: true,
      maxlength: 80,
      default: '',
    },
    preferredLanguage: {
      type: String,
      enum: LANGUAGES,
      default: 'en',
    },
    preferredTheme: {
      type: String,
      enum: THEMES,
      default: 'dark',
    },
    failedLoginAttempts: {
      type: Number,
      default: 0,
    },
    lockUntil: {
      type: Date,
      default: null,
    },
    lastLoginAt: {
      type: Date,
      default: null,
    },
    passwordChangedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.passwordHash;
        delete ret.__v;
        return ret;
      },
    },
    toObject: {
      transform(_doc, ret) {
        delete ret.passwordHash;
        delete ret.__v;
        return ret;
      },
    },
  }
);

userSchema.index({ usernameNormalized: 1 }, { unique: true });
userSchema.index({ role: 1, isActive: 1 });
userSchema.index({ isInitialAccount: 1, role: 1 });

userSchema.pre('validate', function syncNormalizedUsername(next) {
  if (this.username) {
    this.usernameNormalized = this.username.trim().toLowerCase();
  }
  next();
});

const User = mongoose.model('User', userSchema);
export default User;
