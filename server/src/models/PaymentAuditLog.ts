import mongoose, { Schema, Document } from 'mongoose';

export interface IPaymentAuditLog extends Document {
  eventType: string;
  severity: 'INFO' | 'WARN' | 'HIGH' | 'CRITICAL';
  bookingId?: string;
  merchantTransactionId?: string;
  phonePeTransactionId?: string;
  amountExpected?: number;
  amountReceived?: number;
  currency?: string;
  ip?: string;
  userAgent?: string;
  performedBy?: string;
  details?: Record<string, any>;
  timestamp: Date;
}

const paymentAuditLogSchema = new Schema(
  {
    eventType: { type: String, required: true, index: true },
    severity: { type: String, enum: ['INFO', 'WARN', 'HIGH', 'CRITICAL'], default: 'INFO' },
    bookingId: { type: String, index: true },
    merchantTransactionId: { type: String, index: true },
    phonePeTransactionId: { type: String, index: true },
    amountExpected: { type: Number },
    amountReceived: { type: Number },
    currency: { type: String, default: 'INR' },
    ip: { type: String },
    userAgent: { type: String },
    performedBy: { type: String, default: 'SYSTEM' },
    details: { type: Schema.Types.Mixed },
    timestamp: { type: Date, default: Date.now, immutable: true, index: true }
  },
  {
    timestamps: { createdAt: true, updatedAt: false } // Immutable: no updatedAt
  }
);

// Enforce immutability - prevent updates or deletes on payment audit records
paymentAuditLogSchema.pre('updateOne', function() {
  throw new Error('PaymentAuditLog is immutable and cannot be updated.');
});
paymentAuditLogSchema.pre('updateMany', function() {
  throw new Error('PaymentAuditLog is immutable and cannot be updated.');
});
paymentAuditLogSchema.pre('findOneAndUpdate', function() {
  throw new Error('PaymentAuditLog is immutable and cannot be updated.');
});
paymentAuditLogSchema.pre('deleteOne', function() {
  throw new Error('PaymentAuditLog is immutable and cannot be deleted.');
});
paymentAuditLogSchema.pre('deleteMany', function() {
  throw new Error('PaymentAuditLog is immutable and cannot be deleted.');
});

export const PaymentAuditLog = mongoose.model<IPaymentAuditLog>('PaymentAuditLog', paymentAuditLogSchema);
