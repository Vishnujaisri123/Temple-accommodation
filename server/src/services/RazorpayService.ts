import crypto from 'crypto';
import mongoose from 'mongoose';
import { Booking, IBooking } from '../models/Booking';
import { Accommodation } from '../models/Accommodation';
import { Bed } from '../models/Bed';
import { PaymentAuditLog } from '../models/PaymentAuditLog';
import { WebhookEvent } from '../models/WebhookEvent';
import { EmailService } from './emailService';
import { securityLogger } from '../utils/securityLogger';

export interface RazorpayConfig {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  mode: 'TEST' | 'LIVE';
  liveEnabled: boolean;
}

export interface RazorpayOrderResult {
  success: boolean;
  orderId?: string;
  keyId?: string;
  amountPaise: number;
  currency: string;
  mode: 'TEST' | 'LIVE';
  message?: string;
}

export interface RazorpayPaymentRecord {
  id: string;
  order_id: string;
  amount: number; // integer paise
  currency: string;
  status: 'created' | 'authorized' | 'captured' | 'refunded' | 'failed';
  error_description?: string;
  error_reason?: string;
}

export interface RazorpayMockHandler {
  onCreateOrder?: (payload: {
    amount: number;
    currency: string;
    receipt: string;
    payment_capture: number;
    notes: Record<string, string>;
  }) => Promise<{ id: string; amount: number; currency: string; status: string }>;
  onFetchPayment?: (paymentId: string) => Promise<RazorpayPaymentRecord>;
}

export interface ProcessPaymentResult {
  success: boolean;
  alreadyProcessed?: boolean;
  reconciliationRequired?: boolean;
  bookingStatus: string;
  paymentStatus: string;
  reconciliationStatus?: string;
  message: string;
}

export class RazorpayService {
  private static mockHandler: RazorpayMockHandler | null = null;

  public static setMockHandler(handler: RazorpayMockHandler | null) {
    this.mockHandler = handler;
  }

  /**
   * Resolves Razorpay credentials strictly from backend server environment variables.
   * Keeps live payments strictly disabled unless RAZORPAY_LIVE_ENABLED === 'true' AND RAZORPAY_MODE === 'LIVE'.
   */
  public static getConfig(): RazorpayConfig {
    const requestedMode = (process.env.RAZORPAY_MODE || 'TEST').toUpperCase() === 'LIVE' ? 'LIVE' : 'TEST';
    const liveEnabled = process.env.RAZORPAY_LIVE_ENABLED === 'true';

    // Hard safety lock: prevent live charges until explicitly activated and enabled
    if (requestedMode === 'LIVE' && !liveEnabled) {
      throw new Error(
        'Live Razorpay payments are disabled until merchant activation and RAZORPAY_LIVE_ENABLED=true are configured.'
      );
    }

    const mode: 'TEST' | 'LIVE' = requestedMode === 'LIVE' && liveEnabled ? 'LIVE' : 'TEST';
    const isTest = mode === 'TEST';

    const keyId =
      process.env.RAZORPAY_KEY_ID ||
      (process.env.NODE_ENV !== 'production' ? 'rzp_test_VadapalliSanctuary' : '');
    const keySecret =
      process.env.RAZORPAY_KEY_SECRET ||
      (process.env.NODE_ENV !== 'production' ? 'test_secret_vadapalli_only' : '');
    const webhookSecret =
      process.env.RAZORPAY_WEBHOOK_SECRET ||
      (process.env.NODE_ENV !== 'production' ? 'test_webhook_secret_vadapalli' : '');

    if (isTest && keyId && keyId.startsWith('rzp_live_')) {
      throw new Error('Security exception: Live Razorpay key cannot be used while test mode is enforced.');
    }

    if (!isTest && (!keyId || !keyId.startsWith('rzp_live_'))) {
      throw new Error('Production live mode requires a valid live Razorpay key ID.');
    }

    return {
      keyId,
      keySecret,
      webhookSecret,
      mode,
      liveEnabled
    };
  }

  /**
   * Computes exact expected amount in INR paise strictly from server booking record.
   */
  public static getExpectedAmountPaise(booking: IBooking): number {
    if (typeof booking.expectedAmountPaise === 'number' && booking.expectedAmountPaise > 0) {
      return Math.round(booking.expectedAmountPaise);
    }
    return Math.round(booking.totalAmount * 100);
  }

  /**
   * Creates or reuses an active Razorpay Order on the server for a pending booking hold.
   */
  public static async createOrder(booking: IBooking): Promise<RazorpayOrderResult> {
    const config = this.getConfig();
    if (!config.keyId || !config.keySecret) {
      throw new Error('Razorpay credentials are not configured on the server.');
    }

    const amountPaise = this.getExpectedAmountPaise(booking);
    const currency = (booking.currency || 'INR').toUpperCase();

    if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
      throw new Error('Invalid server-calculated payable amount in paise.');
    }

    if (currency !== 'INR') {
      throw new Error('Unsupported booking currency.');
    }

    // Reuse existing active order ID if booking hold is still active and amount matches
    const now = new Date();
    const isHoldExpired = booking.holdExpiresAt ? booking.holdExpiresAt < now : false;
    if (isHoldExpired) {
      throw new Error('Your 15-minute reservation hold has expired. Please check availability and start a new booking.');
    }

    if (booking.razorpayOrderId && booking.bookingStatus === 'PENDING_PAYMENT') {
      return {
        success: true,
        orderId: booking.razorpayOrderId,
        keyId: config.keyId,
        amountPaise,
        currency,
        mode: config.mode
      };
    }

    const orderPayload = {
      amount: amountPaise,
      currency,
      receipt: booking.bookingId,
      payment_capture: 1,
      notes: {
        bookingId: booking.bookingId,
        accommodationType: booking.accommodationType,
        mode: config.mode
      }
    };

    if (this.mockHandler?.onCreateOrder) {
      const mockOrder = await this.mockHandler.onCreateOrder(orderPayload);
      return {
        success: true,
        orderId: mockOrder.id,
        keyId: config.keyId,
        amountPaise,
        currency,
        mode: config.mode
      };
    }

    const authHeader = 'Basic ' + Buffer.from(`${config.keyId}:${config.keySecret}`).toString('base64');
    const response = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authHeader
      },
      body: JSON.stringify(orderPayload)
    });

    const data: any = await response.json();
    if (!response.ok || !data?.id) {
      return {
        success: false,
        amountPaise,
        currency,
        mode: config.mode,
        message: data?.error?.description || 'Failed to create Razorpay payment order.'
      };
    }

    if (data.amount !== amountPaise || String(data.currency).toUpperCase() !== currency) {
      throw new Error('Razorpay order response amount or currency mismatch.');
    }

    return {
      success: true,
      orderId: data.id,
      keyId: config.keyId,
      amountPaise,
      currency,
      mode: config.mode
    };
  }

  /**
   * Verifies Razorpay Checkout signature on server strictly against the stored order ID.
   * Expected HMAC-SHA256(storedOrderId + "|" + razorpayPaymentId, RAZORPAY_KEY_SECRET).
   */
  public static verifyCheckoutSignature(
    storedOrderId: string,
    razorpayPaymentId: string,
    receivedSignature: string
  ): boolean {
    if (!storedOrderId || !razorpayPaymentId || !receivedSignature) return false;

    const { keySecret } = this.getConfig();
    if (!keySecret) return false;

    const expectedSig = crypto
      .createHmac('sha256', keySecret)
      .update(`${storedOrderId}|${razorpayPaymentId}`)
      .digest('hex');

    try {
      const expectedBuf = Buffer.from(expectedSig, 'hex');
      const receivedBuf = Buffer.from(receivedSignature.trim(), 'hex');
      if (expectedBuf.length === 0 || expectedBuf.length !== receivedBuf.length) {
        return false;
      }
      return crypto.timingSafeEqual(expectedBuf, receivedBuf);
    } catch {
      return false;
    }
  }

  /**
   * Verifies Razorpay Webhook signature strictly against exact raw request body.
   */
  public static verifyWebhookSignature(rawBody: Buffer | string, signatureHeader?: string): boolean {
    if (!rawBody || !signatureHeader || typeof signatureHeader !== 'string') {
      return false;
    }

    const { webhookSecret } = this.getConfig();
    if (!webhookSecret) return false;

    const expectedSig = crypto
      .createHmac('sha256', webhookSecret)
      .update(rawBody)
      .digest('hex');

    try {
      const expectedBuf = Buffer.from(expectedSig, 'hex');
      const receivedBuf = Buffer.from(signatureHeader.trim(), 'hex');
      if (expectedBuf.length === 0 || expectedBuf.length !== receivedBuf.length) {
        return false;
      }
      return crypto.timingSafeEqual(expectedBuf, receivedBuf);
    } catch {
      return false;
    }
  }

  /**
   * Server-to-server Razorpay Payment API fetch to verify capture, amount, and currency.
   */
  public static async fetchPaymentDetails(paymentId: string): Promise<RazorpayPaymentRecord | null> {
    if (this.mockHandler?.onFetchPayment) {
      return await this.mockHandler.onFetchPayment(paymentId);
    }

    const config = this.getConfig();
    const authHeader = 'Basic ' + Buffer.from(`${config.keyId}:${config.keySecret}`).toString('base64');
    const response = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authHeader
      }
    });

    if (!response.ok) return null;
    const data: any = await response.json();
    return {
      id: data.id,
      order_id: data.order_id,
      amount: Number(data.amount),
      currency: String(data.currency || 'INR').toUpperCase(),
      status: data.status,
      error_description: data.error_description,
      error_reason: data.error_reason
    };
  }

  /**
   * Atomically and idempotently records a captured Razorpay payment.
   * - Enforces orderId, exact amount in paise, and INR currency matching.
   * - Detects cross-booking transaction replay attacks.
   * - Uses MongoDB transaction + unit write-lock to prevent double booking.
   * - Routes late payments (received after hold expiry when room/bed was reassigned)
   *   strictly into RECONCILIATION_REQUIRED without double-booking.
   * - Keeps paymentStatus ('VERIFIED') separate from owner confirmation ('CONFIRMATION_PENDING').
   */
  public static async processCapturedPayment(params: {
    bookingId?: string;
    orderId: string;
    paymentId: string;
    paymentRecord: RazorpayPaymentRecord;
    source: 'CHECKOUT_CALLBACK' | 'WEBHOOK';
    eventId?: string;
    clientIp?: string;
    userAgent?: string;
  }): Promise<ProcessPaymentResult> {
    const { bookingId, orderId, paymentId, paymentRecord, source, eventId, clientIp = 'unknown', userAgent } = params;

    // 1. Verify payment is genuinely captured
    if (paymentRecord.status !== 'captured') {
      return {
        success: false,
        bookingStatus: 'PENDING_PAYMENT',
        paymentStatus: 'PENDING',
        message: `Payment is in status '${paymentRecord.status}', awaiting capture.`
      };
    }

    // 2. Verify order ID in payment matches target order ID
    if (paymentRecord.order_id !== orderId) {
      await PaymentAuditLog.create({
        eventType: 'PAYMENT_UNEXPECTED_TRANSACTION_ID',
        severity: 'CRITICAL',
        bookingId,
        merchantTransactionId: orderId,
        phonePeTransactionId: paymentId,
        ip: clientIp,
        userAgent,
        details: {
          provider: 'RAZORPAY',
          source,
          expectedOrderId: orderId,
          receivedOrderId: paymentRecord.order_id
        }
      });
      throw new Error('Payment order ID does not match stored Razorpay order ID.');
    }

    // 3. Look up target booking
    const bookingQuery = bookingId
      ? { bookingId, razorpayOrderId: orderId }
      : { razorpayOrderId: orderId };
    const initialBooking = await Booking.findOne(bookingQuery);

    if (!initialBooking) {
      await PaymentAuditLog.create({
        eventType: 'PAYMENT_UNEXPECTED_TRANSACTION_ID',
        severity: 'HIGH',
        bookingId,
        merchantTransactionId: orderId,
        phonePeTransactionId: paymentId,
        ip: clientIp,
        userAgent,
        details: { provider: 'RAZORPAY', source, message: 'No booking found matching Razorpay order ID' }
      });
      throw new Error('Reservation matching this Razorpay order was not found.');
    }

    // 4. Cross-booking replay protection
    const replayBooking = await Booking.findOne({
      _id: { $ne: initialBooking._id },
      $or: [{ razorpayPaymentId: paymentId }, { paymentReference: paymentId }]
    });

    if (replayBooking) {
      securityLogger.securityAlert('PAYMENT_DUPLICATE_WEBHOOK_REPLAY', {
        ip: clientIp,
        bookingId: initialBooking.bookingId,
        details: { provider: 'RAZORPAY', paymentId, otherBookingId: replayBooking.bookingId }
      });
      await PaymentAuditLog.create({
        eventType: 'PAYMENT_DUPLICATE_WEBHOOK_REPLAY',
        severity: 'CRITICAL',
        bookingId: initialBooking.bookingId,
        merchantTransactionId: orderId,
        phonePeTransactionId: paymentId,
        ip: clientIp,
        userAgent,
        details: {
          provider: 'RAZORPAY',
          message: `Payment ID replay blocked; already assigned to ${replayBooking.bookingId}`
        }
      });
      await EmailService.sendSecurityAlert(
        process.env.ADMIN_EMAIL || 'owner@vadapallitemple.com',
        'CRITICAL: Razorpay Payment Replay Blocked',
        `Payment ${paymentId} was presented for ${initialBooking.bookingId}, but already consumed by ${replayBooking.bookingId}.`
      );
      throw new Error('Payment ID already applied to another reservation.');
    }

    // 5. Verify exact amount (paise) and currency ('INR')
    const expectedPaise = this.getExpectedAmountPaise(initialBooking);
    const expectedCurrency = (initialBooking.currency || 'INR').toUpperCase();
    const receivedPaise = Math.round(Number(paymentRecord.amount));
    const receivedCurrency = String(paymentRecord.currency || '').toUpperCase();

    if (receivedPaise !== expectedPaise || receivedCurrency !== expectedCurrency) {
      const eventType = receivedCurrency !== expectedCurrency ? 'PAYMENT_CURRENCY_MISMATCH' : 'PAYMENT_AMOUNT_MISMATCH';
      securityLogger.securityAlert(eventType, {
        ip: clientIp,
        bookingId: initialBooking.bookingId,
        details: { expectedPaise, receivedPaise, expectedCurrency, receivedCurrency }
      });
      await PaymentAuditLog.create({
        eventType,
        severity: 'CRITICAL',
        bookingId: initialBooking.bookingId,
        merchantTransactionId: orderId,
        phonePeTransactionId: paymentId,
        amountExpected: expectedPaise,
        amountReceived: receivedPaise,
        currency: receivedCurrency,
        ip: clientIp,
        userAgent,
        details: { provider: 'RAZORPAY', source, expectedCurrency }
      });
      await EmailService.sendSecurityAlert(
        process.env.ADMIN_EMAIL || 'owner@vadapallitemple.com',
        `CRITICAL: Razorpay ${eventType === 'PAYMENT_CURRENCY_MISMATCH' ? 'Currency' : 'Amount'} Mismatch`,
        `Booking ${initialBooking.bookingId} expected ${expectedPaise} ${expectedCurrency}, got ${receivedPaise} ${receivedCurrency}.`
      );
      return {
        success: false,
        bookingStatus: initialBooking.bookingStatus,
        paymentStatus: initialBooking.paymentStatus,
        message: 'Payment amount or currency mismatch detected. Flagged for owner review.'
      };
    }

    // 6. Atomic Transaction with Accommodation/Bed write lock
    const MAX_ATTEMPTS = 5;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const session = await mongoose.startSession();
      session.startTransaction();

      try {
        // Optional webhook event deduplication inside transaction
        if (eventId) {
          const existingEvt = await WebhookEvent.findOne({ eventId }).session(session);
          if (existingEvt) {
            const current = await Booking.findById(initialBooking._id).session(session);
            await session.commitTransaction();
            session.endSession();
            return {
              success: true,
              alreadyProcessed: true,
              reconciliationRequired: current?.reconciliationStatus === 'NEEDS_RECONCILIATION',
              bookingStatus: current?.bookingStatus || initialBooking.bookingStatus,
              paymentStatus: current?.paymentStatus || initialBooking.paymentStatus,
              reconciliationStatus: current?.reconciliationStatus,
              message: 'Duplicate webhook event ignored idempotently.'
            };
          }
          await WebhookEvent.create(
            [
              {
                eventId,
                provider: 'RAZORPAY',
                eventType: 'payment.captured',
                orderId,
                paymentId,
                bookingId: initialBooking.bookingId
              }
            ],
            { session }
          );
        }

        const booking = await Booking.findById(initialBooking._id).session(session);
        if (!booking) throw new Error('Booking missing during payment transaction.');

        // Idempotency check inside transaction
        if (
          booking.paymentStatus === 'VERIFIED' &&
          (booking.razorpayPaymentId === paymentId || booking.paymentReference === paymentId)
        ) {
          await session.commitTransaction();
          session.endSession();
          return {
            success: true,
            alreadyProcessed: true,
            reconciliationRequired: booking.reconciliationStatus === 'NEEDS_RECONCILIATION',
            bookingStatus: booking.bookingStatus,
            paymentStatus: booking.paymentStatus,
            reconciliationStatus: booking.reconciliationStatus,
            message: 'Payment already recorded idempotently.'
          };
        }

        // Lock unit document(s) so concurrent bookings/payments serialize cleanly
        await Accommodation.findOneAndUpdate(
          { _id: booking.accommodationId },
          { $inc: { lockVersion: 1 } },
          { session }
        );
        if (booking.accommodationType === 'HALL' && booking.bedIds?.length) {
          await Bed.updateMany(
            { _id: { $in: booking.bedIds } },
            { $inc: { lockVersion: 1 } }
          ).session(session);
        }

        const now = new Date();
        const fifteenMinutesAgo = new Date(now.getTime() - 15 * 60 * 1000);

        // Check for conflicting active holds, paid-pending, or confirmed bookings on the same room or beds
        const unitFilter: any =
          booking.accommodationType === 'PRIVATE_ROOM'
            ? { accommodationId: booking.accommodationId }
            : { bedIds: { $in: booking.bedIds || [] } };

        const conflictingBooking = await Booking.findOne({
          _id: { $ne: booking._id },
          checkIn: { $lt: booking.checkOut },
          checkOut: { $gt: booking.checkIn },
          $or: [
            { bookingStatus: { $in: ['PAYMENT_SUBMITTED', 'CONFIRMATION_PENDING', 'CONFIRMED'] } },
            {
              bookingStatus: 'PENDING_PAYMENT',
              $or: [
                { holdExpiresAt: { $gte: now } },
                { holdExpiresAt: { $exists: false }, createdAt: { $gte: fifteenMinutesAgo } }
              ]
            }
          ],
          ...unitFilter
        }).session(session);

        if (conflictingBooking) {
          // Late payment received after hold expiration & room/bed reassignment -> ENTER RECONCILIATION (NEVER double book!)
          booking.paymentProvider = 'RAZORPAY';
          booking.paymentStatus = 'VERIFIED';
          booking.bookingStatus = 'RECONCILIATION_REQUIRED';
          booking.reconciliationStatus = 'NEEDS_RECONCILIATION';
          booking.razorpayPaymentId = paymentId;
          booking.paymentReference = paymentId;
          booking.paymentVerifiedAt = now;
          booking.reconciliationNotes = `Late payment captured via ${source} after hold expiry; original unit was reassigned to ${conflictingBooking.bookingId}. Manual room reassignment or refund required.`;
          booking.adminNotes = booking.reconciliationNotes;

          await booking.save({ session });
          await session.commitTransaction();
          session.endSession();

          securityLogger.securityAlert('PAYMENT_LATE_CONFLICT_RECONCILIATION', {
            ip: clientIp,
            bookingId: booking.bookingId,
            details: {
              provider: 'RAZORPAY',
              conflictingBookingId: conflictingBooking.bookingId,
              amountPaise: receivedPaise
            }
          });

          await PaymentAuditLog.create({
            eventType: 'PAYMENT_LATE_CONFLICT_RECONCILIATION',
            severity: 'CRITICAL',
            bookingId: booking.bookingId,
            merchantTransactionId: orderId,
            phonePeTransactionId: paymentId,
            amountExpected: expectedPaise,
            amountReceived: receivedPaise,
            currency: receivedCurrency,
            ip: clientIp,
            userAgent,
            details: {
              provider: 'RAZORPAY',
              source,
              conflictingBookingId: conflictingBooking.bookingId
            }
          });

          await EmailService.sendSecurityAlert(
            process.env.ADMIN_EMAIL || 'owner@vadapallitemple.com',
            'ACTION REQUIRED: Late Payment Entered Reconciliation',
            `Booking ${booking.bookingId} paid ₹${booking.totalAmount} after hold expiry, but unit was reassigned to ${conflictingBooking.bookingId}. Please reassign or refund.`
          );

          return {
            success: true,
            reconciliationRequired: true,
            bookingStatus: booking.bookingStatus,
            paymentStatus: booking.paymentStatus,
            reconciliationStatus: booking.reconciliationStatus,
            message: 'Payment received after reservation hold expired. Unit was reassigned; booking moved to owner reconciliation.'
          };
        }

        // Standard verified payment -> Separate payment status ('VERIFIED') from owner confirmation ('CONFIRMATION_PENDING')
        booking.paymentProvider = 'RAZORPAY';
        booking.paymentStatus = 'VERIFIED';
        booking.bookingStatus = booking.bookingStatus === 'CONFIRMED' ? 'CONFIRMED' : 'CONFIRMATION_PENDING';
        booking.reconciliationStatus = 'NONE';
        booking.razorpayPaymentId = paymentId;
        booking.paymentReference = paymentId;
        booking.paymentVerifiedAt = now;
        booking.adminNotes =
          'Paid online via Razorpay Checkout; awaiting owner phone verification & confirmation.';

        await booking.save({ session });
        await session.commitTransaction();
        session.endSession();

        await PaymentAuditLog.create({
          eventType: 'PAYMENT_SUCCESS_VERIFIED',
          severity: 'INFO',
          bookingId: booking.bookingId,
          merchantTransactionId: orderId,
          phonePeTransactionId: paymentId,
          amountExpected: expectedPaise,
          amountReceived: receivedPaise,
          currency: receivedCurrency,
          ip: clientIp,
          userAgent,
          details: { provider: 'RAZORPAY', source, mode: this.getConfig().mode }
        });

        securityLogger.info('PAYMENT_SUCCESS_VERIFIED', {
          ip: clientIp,
          bookingId: booking.bookingId,
          details: { provider: 'RAZORPAY', source, amountPaise: receivedPaise }
        });

        return {
          success: true,
          reconciliationRequired: false,
          bookingStatus: booking.bookingStatus,
          paymentStatus: booking.paymentStatus,
          reconciliationStatus: booking.reconciliationStatus,
          message: 'Paid — awaiting owner confirmation.'
        };
      } catch (err: any) {
        try {
          await session.abortTransaction();
        } catch {
          // ignore
        }
        session.endSession();

        if (
          (err?.code === 112 || err?.codeName === 'WriteConflict') &&
          attempt < MAX_ATTEMPTS
        ) {
          await new Promise(resolve => setTimeout(resolve, 25 * attempt));
          continue;
        }
        throw err;
      }
    }

    throw new Error('Failed to record payment transaction safely.');
  }
}
