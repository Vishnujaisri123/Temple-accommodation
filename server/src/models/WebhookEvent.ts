import mongoose, { Schema, Document } from 'mongoose';

export interface IWebhookEvent extends Document {
  eventId: string;
  provider: 'RAZORPAY' | 'PHONEPE';
  eventType: string;
  orderId?: string;
  paymentId?: string;
  bookingId?: string;
  processedAt: Date;
}

const webhookEventSchema = new Schema(
  {
    eventId: { type: String, required: true, unique: true, index: true },
    provider: { type: String, enum: ['RAZORPAY', 'PHONEPE'], required: true },
    eventType: { type: String, required: true },
    orderId: { type: String, index: true },
    paymentId: { type: String, index: true },
    bookingId: { type: String, index: true },
    processedAt: { type: Date, default: Date.now }
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export const WebhookEvent = mongoose.model<IWebhookEvent>('WebhookEvent', webhookEventSchema);
