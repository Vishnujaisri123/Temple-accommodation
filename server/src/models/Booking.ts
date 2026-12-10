import mongoose, { Schema, Document } from 'mongoose';

export interface IBooking extends Document {
  bookingId: string;
  customerName: string;
  phone: string;
  address: string;
  checkIn: Date;
  checkOut: Date;
  adults: number;
  children: number;
  childrenAges: number[];
  accommodationType: 'PRIVATE_ROOM' | 'HALL';
  accommodationId: mongoose.Types.ObjectId;
  bedIds: mongoose.Types.ObjectId[];
  baseAmount: number;
  gstRate: number;
  gstAmount: number;
  totalAmount: number;
  expectedAmountPaise: number;
  currency: string;
  holdExpiresAt?: Date;
  paymentProvider?: 'RAZORPAY' | 'PHONEPE' | 'MANUAL';
  paymentStatus: 'PENDING' | 'SUBMITTED' | 'VERIFIED' | 'REJECTED' | 'FAILED';
  paymentReference?: string;
  merchantTransactionId?: string;
  phonepeTransactionId?: string;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  bookingStatus:
    | 'PENDING_PAYMENT'
    | 'PAYMENT_SUBMITTED'
    | 'CONFIRMATION_PENDING'
    | 'CONFIRMED'
    | 'COMPLETED'
    | 'REJECTED'
    | 'RECONCILIATION_REQUIRED';
  reconciliationStatus?: 'NONE' | 'NEEDS_RECONCILIATION' | 'RESOLVED_REASSIGNED' | 'RESOLVED_REFUND_NEEDED';
  reconciliationNotes?: string;
  policyAccepted: boolean;
  policyAcceptedAt?: Date;
  paymentSubmittedAt?: Date;
  paymentVerifiedAt?: Date;
  confirmedAt?: Date;
  completedAt?: Date;
  verificationToken?: string;
  adminNotes?: string;
}

const bookingSchema = new Schema({
  bookingId: { type: String, required: true, unique: true },
  customerName: { type: String, required: true },
  phone: { type: String, required: true },
  address: { type: String, required: true },
  checkIn: { type: Date, required: true },
  checkOut: { type: Date, required: true },
  adults: { type: Number, required: true },
  children: { type: Number, required: true },
  childrenAges: [{ type: Number }],
  accommodationType: { type: String, enum: ['PRIVATE_ROOM', 'HALL'], required: true },
  accommodationId: { type: Schema.Types.ObjectId, ref: 'Accommodation', required: true },
  bedIds: [{ type: Schema.Types.ObjectId, ref: 'Bed' }],
  baseAmount: { type: Number, required: true },
  gstRate: { type: Number, default: 0 },
  gstAmount: { type: Number, default: 0 },
  totalAmount: { type: Number, required: true },
  expectedAmountPaise: { type: Number },
  currency: { type: String, default: 'INR' },
  holdExpiresAt: { type: Date, index: true },
  paymentProvider: { type: String, enum: ['RAZORPAY', 'PHONEPE', 'MANUAL'], default: 'RAZORPAY' },
  paymentStatus: { type: String, enum: ['PENDING', 'SUBMITTED', 'VERIFIED', 'REJECTED', 'FAILED'], default: 'PENDING' },
  paymentReference: { type: String },
  merchantTransactionId: { type: String, sparse: true, index: true },
  phonepeTransactionId: { type: String, sparse: true, index: true },
  razorpayOrderId: { type: String, sparse: true, index: true },
  razorpayPaymentId: { type: String, sparse: true, index: true },
  bookingStatus: {
    type: String,
    enum: [
      'PENDING_PAYMENT',
      'PAYMENT_SUBMITTED',
      'CONFIRMATION_PENDING',
      'CONFIRMED',
      'COMPLETED',
      'REJECTED',
      'RECONCILIATION_REQUIRED'
    ],
    default: 'PENDING_PAYMENT'
  },
  reconciliationStatus: {
    type: String,
    enum: ['NONE', 'NEEDS_RECONCILIATION', 'RESOLVED_REASSIGNED', 'RESOLVED_REFUND_NEEDED'],
    default: 'NONE'
  },
  reconciliationNotes: { type: String },
  policyAccepted: { type: Boolean, required: true },
  policyAcceptedAt: { type: Date },
  paymentSubmittedAt: { type: Date },
  paymentVerifiedAt: { type: Date },
  confirmedAt: { type: Date },
  completedAt: { type: Date },
  verificationToken: { type: String, unique: true, sparse: true, index: true },
  adminNotes: { type: String }
}, { timestamps: true });

// Prevent double bookings: a specific accommodation or bed cannot be 'CONFIRMED' for overlapping dates
// We handle this via application logic using transactions and atomic updates, but indexing checkIn and checkOut helps performance.
bookingSchema.index({ accommodationId: 1, checkIn: 1, checkOut: 1 });
bookingSchema.index({ bedIds: 1, checkIn: 1, checkOut: 1 });
bookingSchema.index({ bookingStatus: 1, createdAt: 1 });
bookingSchema.index({ checkIn: 1, checkOut: 1, bookingStatus: 1 });
bookingSchema.index({ paymentReference: 1 }, { sparse: true });

export const Booking = mongoose.model<IBooking>('Booking', bookingSchema);
