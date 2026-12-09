import mongoose, { Schema, Document } from 'mongoose';
import bcrypt from 'bcryptjs';
import { generateSecureToken, hashToken } from '../utils/security';

export interface IOwner extends Document {
  username: string;
  email: string;
  passwordHash: string;
  role: 'OWNER' | 'ADMIN' | 'STAFF';
  isEmailVerified: boolean;
  emailVerificationToken?: string;
  emailVerificationExpires?: Date;
  passwordResetToken?: string;
  passwordResetExpires?: Date;
  passwordChangedAt?: Date;
  failedLoginAttempts: number;
  lockUntil?: Date;
  lastLogin?: Date;
  mfaEnabled: boolean;
  mfaSecret?: string;
  mfaBackupCodes?: string[];
  loginHistory: Array<{
    ip: string;
    timestamp: Date;
    userAgent?: string;
  }>;
  comparePassword(candidatePassword: string): Promise<boolean>;
  isLocked(): boolean;
  incrementFailedAttempts(): Promise<void>;
  resetLock(): Promise<void>;
  createPasswordResetToken(): string;
  createEmailVerificationToken(): string;
  isPasswordChangedAfter(jwtTimestamp: number): boolean;
}

const ownerSchema = new Schema({
  username: { type: String, required: true, unique: true, trim: true, lowercase: true },
  email: { type: String, required: true, unique: true, trim: true, lowercase: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['OWNER', 'ADMIN', 'STAFF'], default: 'OWNER' },
  isEmailVerified: { type: Boolean, default: false },
  emailVerificationToken: { type: String, select: false },
  emailVerificationExpires: { type: Date, select: false },
  passwordResetToken: { type: String, select: false },
  passwordResetExpires: { type: Date, select: false },
  passwordChangedAt: { type: Date },
  failedLoginAttempts: { type: Number, default: 0 },
  lockUntil: { type: Date },
  lastLogin: { type: Date },
  mfaEnabled: { type: Boolean, default: false },
  mfaSecret: { type: String, select: false },
  mfaBackupCodes: { type: [String], select: false },
  loginHistory: {
    type: [{
      ip: { type: String },
      timestamp: { type: Date, default: Date.now },
      userAgent: { type: String }
    }],
    default: [],
    select: false
  }
}, {
  timestamps: true,
  toJSON: {
    transform: function(_doc, ret: any) {
      delete ret.passwordHash;
      delete ret.passwordResetToken;
      delete ret.passwordResetExpires;
      delete ret.emailVerificationToken;
      delete ret.emailVerificationExpires;
      delete ret.mfaSecret;
      delete ret.mfaBackupCodes;
      delete ret.__v;
      return ret;
    }
  },
  toObject: {
    transform: function(_doc, ret: any) {
      delete ret.passwordHash;
      delete ret.passwordResetToken;
      delete ret.passwordResetExpires;
      delete ret.emailVerificationToken;
      delete ret.emailVerificationExpires;
      delete ret.mfaSecret;
      delete ret.mfaBackupCodes;
      delete ret.__v;
      return ret;
    }
  }
});

// Check if account is currently locked due to failed login attempts
ownerSchema.methods.isLocked = function(): boolean {
  return !!(this.lockUntil && this.lockUntil > new Date());
};

// Compare candidate password against stored hash using bcrypt
ownerSchema.methods.comparePassword = async function(candidatePassword: string): Promise<boolean> {
  return bcrypt.compare(candidatePassword, this.passwordHash);
};

// Increment failed attempts and apply lockout if threshold reached (5 attempts -> 15 min lock)
ownerSchema.methods.incrementFailedAttempts = async function(): Promise<void> {
  const MAX_ATTEMPTS = 5;
  const LOCK_TIME_MS = 15 * 60 * 1000; // 15 minutes

  this.failedLoginAttempts = (this.failedLoginAttempts || 0) + 1;
  if (this.failedLoginAttempts >= MAX_ATTEMPTS) {
    this.lockUntil = new Date(Date.now() + LOCK_TIME_MS);
  }
  await this.save();
};

// Reset failed attempts upon successful login
ownerSchema.methods.resetLock = async function(): Promise<void> {
  this.failedLoginAttempts = 0;
  this.lockUntil = undefined;
  this.lastLogin = new Date();
  await this.save();
};

// Generate and hash a single-use password reset token (15-minute expiration window)
ownerSchema.methods.createPasswordResetToken = function(): string {
  const resetToken = generateSecureToken(32);
  // Store the SHA-256 hash in MongoDB
  this.passwordResetToken = hashToken(resetToken);
  // Set 15-minute expiration
  this.passwordResetExpires = new Date(Date.now() + 15 * 60 * 1000);
  return resetToken; // Return cleartext token exclusively for delivery to the owner
};

// Generate and hash an email verification token (24-hour expiration window)
ownerSchema.methods.createEmailVerificationToken = function(): string {
  const verificationToken = generateSecureToken(32);
  this.emailVerificationToken = hashToken(verificationToken);
  this.emailVerificationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);
  return verificationToken;
};

// Check if password was changed after the JWT token was issued (session invalidation)
ownerSchema.methods.isPasswordChangedAfter = function(jwtTimestamp: number): boolean {
  if (this.passwordChangedAt) {
    const changedTimestamp = Math.floor(this.passwordChangedAt.getTime() / 1000);
    return jwtTimestamp < changedTimestamp;
  }
  return false;
};

export const Owner = mongoose.model<IOwner>('Owner', ownerSchema);
