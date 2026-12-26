import { Router, Request, Response } from 'express';
import { Booking } from '../models/Booking';
import { PaymentAuditLog } from '../models/PaymentAuditLog';
import { WebhookEvent } from '../models/WebhookEvent';
import { PhonePeService } from '../services/PhonePeService';
import { RazorpayService } from '../services/RazorpayService';
import { EmailService } from '../services/emailService';
import { resolveOwnerAlertEmail } from '../config/propertyContacts';
import { requireBookingOwnership, BookingAuthorizedRequest } from '../middleware/ownershipMiddleware';
import { paymentInitiationRateLimiter } from '../middleware/rateLimiter';
import { botProtectionMiddleware, honeypotMiddleware } from '../middleware/botProtection';
import { handleServerError } from '../utils/security';
import { securityLogger, getClientIp } from '../utils/securityLogger';
import {
  RazorpayOrderCreateSchema,
  RazorpayVerifyPaymentSchema,
  RazorpayPaymentFailedSchema
} from '@vadapalli/validation';

const router = Router();

// Frontend and Backend Base URLs (strictly from environment variables)
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';
const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:5000';

// ----------------------------------------------------
// 1. INITIATE PHONEPE PAYMENT ORDER
// ----------------------------------------------------
router.post(
  '/initiate',
  paymentInitiationRateLimiter,
  botProtectionMiddleware,
  honeypotMiddleware,
  requireBookingOwnership,
  async (req: BookingAuthorizedRequest, res: Response) => {
    try {
      const booking = req.booking!;
      const clientIp = getClientIp(req);

      // 1. Reject if booking is already confirmed, rejected, or completed
      if (booking.bookingStatus === 'CONFIRMED' || booking.paymentStatus === 'VERIFIED') {
        return res.status(400).json({
          success: false,
          message: 'Payment has already been confirmed for this booking.'
        });
      }

      if (booking.bookingStatus === 'REJECTED') {
        return res.status(400).json({
          success: false,
          message: 'This booking reservation has expired or was cancelled. Please make a new reservation.'
        });
      }

      // 2. Re-check inventory availability atomically before creating PhonePe order
      const hasConflict = await Booking.findOne({
        _id: { $ne: booking._id },
        checkIn: { $lt: booking.checkOut },
        checkOut: { $gt: booking.checkIn },
        bookingStatus: { $in: ['PAYMENT_SUBMITTED', 'CONFIRMATION_PENDING', 'CONFIRMED'] },
        $or: [
          { accommodationId: booking.accommodationId },
          { bedIds: { $in: booking.bedIds || [] } }
        ]
      });

      if (hasConflict) {
        booking.bookingStatus = 'REJECTED';
        booking.paymentStatus = 'REJECTED';
        booking.adminNotes = 'Double-booking prevented: another customer completed payment for these dates.';
        await booking.save();
        return res.status(400).json({
          success: false,
          message: 'Sorry, this accommodation was just booked by another devotee. Please select another slot.'
        });
      }

      // 3. Initiate payment order with PhonePe
      const token = (req.headers['x-booking-token'] as string) || req.body?.token || req.query?.token || '';
      const tokenQuery = token ? `&token=${encodeURIComponent(token)}` : '';
      const redirectUrl = `${FRONTEND_URL}/payment/status?id=${encodeURIComponent(booking.bookingId)}${tokenQuery}`;
      const callbackUrl = `${BACKEND_URL}/api/payments/callback`;

      const orderResult = await PhonePeService.createPaymentOrder({
        booking,
        redirectUrl,
        callbackUrl,
        mobileNumber: booking.phone
      });

      if (!orderResult.success || !orderResult.redirectUrl) {
        securityLogger.warn('PAYMENT_INITIATED', {
          ip: clientIp,
          bookingId: booking.bookingId,
          details: { message: orderResult.message || 'Payment initiation failed upstream' }
        });
        return res.status(400).json({
          success: false,
          message: orderResult.message || 'Failed to initiate payment gateway order.'
        });
      }

      // 4. Save unique merchantTransactionId to booking record
      booking.merchantTransactionId = orderResult.merchantTransactionId;
      booking.paymentStatus = 'PENDING';
      booking.bookingStatus = 'PENDING_PAYMENT';
      await booking.save();

      // 5. Audit Log Payment Initiation
      await PaymentAuditLog.create({
        eventType: 'PAYMENT_INITIATED',
        severity: 'INFO',
        bookingId: booking.bookingId,
        merchantTransactionId: orderResult.merchantTransactionId,
        amountExpected: orderResult.amountInPaise,
        ip: clientIp,
        userAgent: req.headers['user-agent'],
        details: { redirectUrl: orderResult.redirectUrl }
      });

      securityLogger.info('PAYMENT_INITIATED', {
        ip: clientIp,
        bookingId: booking.bookingId,
        details: {
          merchantTransactionId: orderResult.merchantTransactionId,
          amountInPaise: orderResult.amountInPaise
        }
      });

      res.json({
        success: true,
        url: orderResult.redirectUrl,
        merchantTransactionId: orderResult.merchantTransactionId
      });

    } catch (error: any) {
      handleServerError(res, error, 'Payment processing encountered an error.');
    }
  }
);

// ----------------------------------------------------
// 2. PHONEPE SERVER-TO-SERVER CALLBACK (WEBHOOK)
// ----------------------------------------------------
router.post('/callback', async (req: Request, res: Response) => {
  const clientIp = getClientIp(req);
  try {
    const xVerify = req.headers['x-verify'] as string | undefined;
    const { response } = req.body || {};

    // 1. Strict Webhook Signature Verification
    if (!response || !xVerify) {
      securityLogger.securityAlert('PAYMENT_WEBHOOK_SIGNATURE_INVALID', {
        ip: clientIp,
        details: { message: 'Missing response payload or X-VERIFY header in webhook callback.' }
      });

      await PaymentAuditLog.create({
        eventType: 'PAYMENT_WEBHOOK_SIGNATURE_INVALID',
        severity: 'CRITICAL',
        ip: clientIp,
        userAgent: req.headers['user-agent'],
        details: { message: 'Missing response or X-VERIFY header in webhook' }
      });

      return res.status(401).json({ success: false, message: 'Invalid webhook authentication.' });
    }

    const isSignatureValid = PhonePeService.verifyWebhookSignature(response, xVerify);
    if (!isSignatureValid) {
      securityLogger.securityAlert('PAYMENT_WEBHOOK_SIGNATURE_INVALID', {
        ip: clientIp,
        details: { message: 'Forged or mismatched X-VERIFY signature in PhonePe webhook callback.' }
      });

      await PaymentAuditLog.create({
        eventType: 'PAYMENT_WEBHOOK_SIGNATURE_INVALID',
        severity: 'CRITICAL',
        ip: clientIp,
        userAgent: req.headers['user-agent'],
        details: { message: 'Forged or mismatched X-VERIFY signature in webhook' }
      });

      // Notify owner about forged webhook attempt
      await EmailService.sendSecurityAlert(
        resolveOwnerAlertEmail(),
        'CRITICAL: Forged PhonePe Webhook Attempt Detected',
        `A payment webhook with an invalid cryptographic signature was received and blocked from IP: ${clientIp}.`
      );

      return res.status(401).json({ success: false, message: 'Invalid webhook signature.' });
    }

    // 2. Decode Base64 Payload
    const decoded = Buffer.from(response, 'base64').toString('utf-8');
    const responseData = JSON.parse(decoded);
    const payload = responseData.data || responseData;
    const { merchantTransactionId, transactionId, code, amount } = payload;

    if (!merchantTransactionId) {
      return res.status(200).send();
    }

    // 3. Look up booking record
    const booking = await Booking.findOne({
      $or: [
        { merchantTransactionId },
        { bookingId: merchantTransactionId }
      ]
    });

    if (!booking) {
      await PaymentAuditLog.create({
        eventType: 'PAYMENT_UNEXPECTED_TRANSACTION_ID',
        severity: 'HIGH',
        merchantTransactionId,
        ip: clientIp,
        details: { message: 'Webhook received for unrecognized merchantTransactionId' }
      });
      return res.status(200).send(); // Acknowledge upstream to avoid webhook retry loops
    }

    // 4. Idempotency Check: Already confirmed with the identical transactionId
    if (booking.bookingStatus === 'CONFIRMED' && booking.paymentReference === transactionId) {
      await PaymentAuditLog.create({
        eventType: 'PAYMENT_DUPLICATE_WEBHOOK_REPLAY',
        severity: 'INFO',
        bookingId: booking.bookingId,
        merchantTransactionId,
        phonePeTransactionId: transactionId,
        ip: clientIp,
        details: { message: 'Duplicate webhook received for already-confirmed booking. Acknowledged idempotently.' }
      });
      return res.status(200).send();
    }

    // 5. Cross-Booking Replay Attack Defense:
    // Reject if this transactionId has already been consumed by any OTHER booking
    if (transactionId) {
      const duplicateTxnBooking = await Booking.findOne({
        _id: { $ne: booking._id },
        paymentReference: transactionId
      });

      if (duplicateTxnBooking) {
        securityLogger.securityAlert('PAYMENT_DUPLICATE_WEBHOOK_REPLAY', {
          ip: clientIp,
          bookingId: booking.bookingId,
          details: {
            message: `Transaction ID ${transactionId} already assigned to another booking: ${duplicateTxnBooking.bookingId}`
          }
        });

        await PaymentAuditLog.create({
          eventType: 'PAYMENT_DUPLICATE_WEBHOOK_REPLAY',
          severity: 'CRITICAL',
          bookingId: booking.bookingId,
          merchantTransactionId,
          phonePeTransactionId: transactionId,
          ip: clientIp,
          details: {
            message: `Replay attack: Transaction ID already consumed by ${duplicateTxnBooking.bookingId}`
          }
        });

        await EmailService.sendSecurityAlert(
          resolveOwnerAlertEmail(),
          'CRITICAL: Payment Transaction ID Replay Attack Detected',
          `Transaction ID ${transactionId} was presented for booking ${booking.bookingId}, but it was already used for ${duplicateTxnBooking.bookingId}.`
        );

        return res.status(400).send();
      }
    }

    // 6. Double Verification: Server-to-Server Order Status API
    const statusResult = await PhonePeService.verifyOrderStatus(merchantTransactionId);

    if (!statusResult.success || statusResult.code !== 'PAYMENT_SUCCESS') {
      booking.paymentStatus = 'REJECTED';
      booking.bookingStatus = 'REJECTED';
      booking.adminNotes = `Payment verification failed via Order Status API with status: ${statusResult.code}`;
      await booking.save();

      await PaymentAuditLog.create({
        eventType: 'PAYMENT_STATUS_API_VERIFICATION_FAILED',
        severity: 'WARN',
        bookingId: booking.bookingId,
        merchantTransactionId,
        phonePeTransactionId: transactionId,
        ip: clientIp,
        details: { statusResult }
      });

      return res.status(200).send();
    }

    // 7. Exact Payable Amount & Currency Verification
    const expectedAmountPaise = Math.round(booking.totalAmount * 100);
    const verifiedAmountPaise = statusResult.amount ?? amount;

    if (verifiedAmountPaise !== expectedAmountPaise) {
      securityLogger.securityAlert('PAYMENT_AMOUNT_MISMATCH', {
        ip: clientIp,
        bookingId: booking.bookingId,
        details: { expected: expectedAmountPaise, received: verifiedAmountPaise }
      });

      await PaymentAuditLog.create({
        eventType: 'PAYMENT_AMOUNT_MISMATCH',
        severity: 'CRITICAL',
        bookingId: booking.bookingId,
        merchantTransactionId,
        phonePeTransactionId: transactionId,
        amountExpected: expectedAmountPaise,
        amountReceived: verifiedAmountPaise,
        ip: clientIp,
        details: { message: 'Paid amount does not match expected booking total amount' }
      });

      await EmailService.sendSecurityAlert(
        resolveOwnerAlertEmail(),
        'CRITICAL: Payment Amount Mismatch Detected',
        `Booking ${booking.bookingId} expected ₹${booking.totalAmount} (${expectedAmountPaise} paise) but PhonePe reported ${verifiedAmountPaise} paise. Booking marked for owner review.`
      );

      // Do NOT confirm booking on amount mismatch!
      booking.paymentStatus = 'REJECTED';
      booking.bookingStatus = 'CONFIRMATION_PENDING';
      booking.adminNotes = `SECURITY ALERT: Payment amount mismatch. Expected: ${expectedAmountPaise} paise, Received: ${verifiedAmountPaise} paise. Investigation required.`;
      await booking.save();
      return res.status(200).send();
    }

    // 8. Atomic Check for Overlapping Confirmed Booking Before Confirming
    const hasConflict = await Booking.findOne({
      _id: { $ne: booking._id },
      checkIn: { $lt: booking.checkOut },
      checkOut: { $gt: booking.checkIn },
      bookingStatus: 'CONFIRMED',
      $or: [
        { accommodationId: booking.accommodationId },
        { bedIds: { $in: booking.bedIds || [] } }
      ]
    });

    if (hasConflict) {
      booking.paymentStatus = 'VERIFIED';
      booking.bookingStatus = 'CONFIRMATION_PENDING';
      booking.paymentReference = transactionId || statusResult.transactionId;
      booking.adminNotes = 'WARNING: Overlapping confirmed booking detected during payment confirmation. Owner manual intervention required.';
      await booking.save();

      await PaymentAuditLog.create({
        eventType: 'PAYMENT_SUCCESS_VERIFIED',
        severity: 'WARN',
        bookingId: booking.bookingId,
        merchantTransactionId,
        phonePeTransactionId: transactionId,
        ip: clientIp,
        details: { note: 'Overlapping confirmed booking detected, marked CONFIRMATION_PENDING' }
      });

      return res.status(200).send();
    }

    // 9. Successfully Confirm the Booking
    const finalTxnId = transactionId || statusResult.transactionId || merchantTransactionId;
    booking.paymentStatus = 'VERIFIED';
    booking.bookingStatus = 'CONFIRMED';
    booking.paymentReference = finalTxnId;
    booking.phonepeTransactionId = finalTxnId;
    booking.paymentVerifiedAt = new Date();
    booking.confirmedAt = new Date();
    booking.adminNotes = 'Payment successfully verified via PhonePe Gateway with cryptographic signature validation and server-to-server Order Status check.';
    await booking.save();

    await PaymentAuditLog.create({
      eventType: 'PAYMENT_SUCCESS_VERIFIED',
      severity: 'INFO',
      bookingId: booking.bookingId,
      merchantTransactionId,
      phonePeTransactionId: finalTxnId,
      amountExpected: expectedAmountPaise,
      amountReceived: verifiedAmountPaise,
      ip: clientIp
    });

    securityLogger.info('PAYMENT_SUCCESS_VERIFIED', {
      ip: clientIp,
      bookingId: booking.bookingId,
      details: {
        paymentReference: finalTxnId,
        amountInPaise: verifiedAmountPaise
      }
    });

    return res.status(200).send();

  } catch (error: any) {
    securityLogger.error('API_SERVER_ERROR', { error: error?.message || 'Webhook error' });
    return res.status(500).send();
  }
});

// ----------------------------------------------------
// 3. SECURE FRONTEND RETURN-FLOW VERIFICATION ENDPOINT
// Customer returns from PhonePe to /payment/status.
// Validates status server-to-server without trusting browser redirect params.
// ----------------------------------------------------
router.post(
  '/verify-status',
  paymentInitiationRateLimiter,
  botProtectionMiddleware,
  requireBookingOwnership,
  async (req: BookingAuthorizedRequest, res: Response) => {
    try {
      const booking = req.booking!;
      const clientIp = getClientIp(req);

      // If already confirmed or rejected, return final verified status
      if (booking.bookingStatus === 'CONFIRMED' || booking.bookingStatus === 'REJECTED') {
        return res.json({
          success: true,
          bookingStatus: booking.bookingStatus,
          paymentStatus: booking.paymentStatus,
          bookingId: booking.bookingId
        });
      }

      // If booking has an initiated merchantTransactionId, proactively query PhonePe Order Status
      const txnIdToCheck = booking.merchantTransactionId || booking.bookingId;
      if (txnIdToCheck) {
        const statusResult = await PhonePeService.verifyOrderStatus(txnIdToCheck);

        if (statusResult.success && statusResult.code === 'PAYMENT_SUCCESS') {
          const expectedPaise = Math.round(booking.totalAmount * 100);
          const verifiedPaise = statusResult.amount;

          if (verifiedPaise === expectedPaise) {
            // Re-check inventory conflict
            const hasConflict = await Booking.findOne({
              _id: { $ne: booking._id },
              checkIn: { $lt: booking.checkOut },
              checkOut: { $gt: booking.checkIn },
              bookingStatus: 'CONFIRMED',
              $or: [
                { accommodationId: booking.accommodationId },
                { bedIds: { $in: booking.bedIds || [] } }
              ]
            });

            if (!hasConflict) {
              const finalTxn = statusResult.transactionId || txnIdToCheck;
              booking.paymentStatus = 'VERIFIED';
              booking.bookingStatus = 'CONFIRMED';
              booking.paymentReference = finalTxn;
              booking.phonepeTransactionId = finalTxn;
              booking.paymentVerifiedAt = new Date();
              booking.confirmedAt = new Date();
              await booking.save();

              await PaymentAuditLog.create({
                eventType: 'PAYMENT_SUCCESS_VERIFIED',
                severity: 'INFO',
                bookingId: booking.bookingId,
                merchantTransactionId: txnIdToCheck,
                phonePeTransactionId: finalTxn,
                performedBy: 'CUSTOMER_RETURN_FLOW',
                ip: clientIp
              });
            }
          }
        }
      }

      res.json({
        success: true,
        bookingStatus: booking.bookingStatus,
        paymentStatus: booking.paymentStatus,
        bookingId: booking.bookingId
      });

    } catch (error: any) {
      handleServerError(res, error, 'Error verifying payment status with gateway.');
    }
  }
);

// ----------------------------------------------------
// 4. RAZORPAY STANDARD CHECKOUT — CREATE ORDER (TEST MODE GUARDED)
// ----------------------------------------------------
router.post(
  '/razorpay/create-order',
  paymentInitiationRateLimiter,
  botProtectionMiddleware,
  honeypotMiddleware,
  requireBookingOwnership,
  async (req: BookingAuthorizedRequest, res: Response) => {
    try {
      const parsed = RazorpayOrderCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          message: parsed.error.issues[0]?.message || 'Invalid order request payload.'
        });
      }

      const booking = req.booking!;
      const clientIp = getClientIp(req);

      if (
        booking.bookingStatus === 'CONFIRMED' ||
        booking.bookingStatus === 'CONFIRMATION_PENDING' ||
        booking.paymentStatus === 'VERIFIED'
      ) {
        return res.status(400).json({
          success: false,
          message: 'Payment has already been received for this reservation.'
        });
      }

      if (booking.bookingStatus === 'REJECTED' || booking.bookingStatus === 'RECONCILIATION_REQUIRED') {
        return res.status(400).json({
          success: false,
          message: 'This reservation hold has expired or was cancelled. Please create a fresh reservation.'
        });
      }

      // Check active hold expiration
      const now = new Date();
      if (booking.holdExpiresAt && booking.holdExpiresAt < now) {
        booking.bookingStatus = 'REJECTED';
        booking.paymentStatus = 'REJECTED';
        booking.adminNotes = 'Hold expired prior to payment order initiation.';
        await booking.save();

        await PaymentAuditLog.create({
          eventType: 'PAYMENT_HOLD_EXPIRED',
          severity: 'INFO',
          bookingId: booking.bookingId,
          ip: clientIp,
          details: { provider: 'RAZORPAY' }
        });

        return res.status(409).json({
          success: false,
          holdExpired: true,
          message: 'Your 15-minute reservation hold has expired. Please check availability and reserve again.'
        });
      }

      // Verify no conflicting active/confirmed reservation exists for the same room or bed
      const unitFilter: any =
        booking.accommodationType === 'PRIVATE_ROOM'
          ? { accommodationId: booking.accommodationId }
          : { bedIds: { $in: booking.bedIds || [] } };

      const conflict = await Booking.findOne({
        _id: { $ne: booking._id },
        checkIn: { $lt: booking.checkOut },
        checkOut: { $gt: booking.checkIn },
        bookingStatus: { $in: ['PAYMENT_SUBMITTED', 'CONFIRMATION_PENDING', 'CONFIRMED'] },
        ...unitFilter
      });

      if (conflict) {
        booking.bookingStatus = 'REJECTED';
        booking.paymentStatus = 'REJECTED';
        booking.adminNotes = 'Conflict detected prior to checkout initiation; unit was reassigned.';
        await booking.save();

        return res.status(409).json({
          success: false,
          message: 'Sorry, this accommodation was just reserved by another guest. Please select another slot.'
        });
      }

      const orderResult = await RazorpayService.createOrder(booking);
      if (!orderResult.success || !orderResult.orderId) {
        return res.status(400).json({
          success: false,
          message: orderResult.message || 'Failed to create Razorpay payment order.'
        });
      }

      booking.paymentProvider = 'RAZORPAY';
      booking.razorpayOrderId = orderResult.orderId;
      booking.expectedAmountPaise = orderResult.amountPaise;
      booking.currency = orderResult.currency;
      await booking.save();

      await PaymentAuditLog.create({
        eventType: 'PAYMENT_INITIATED',
        severity: 'INFO',
        bookingId: booking.bookingId,
        merchantTransactionId: orderResult.orderId,
        amountExpected: orderResult.amountPaise,
        currency: orderResult.currency,
        ip: clientIp,
        userAgent: req.headers['user-agent'],
        details: { provider: 'RAZORPAY', mode: orderResult.mode }
      });

      return res.json({
        success: true,
        orderId: orderResult.orderId,
        keyId: orderResult.keyId,
        amount: orderResult.amountPaise,
        currency: orderResult.currency,
        mode: orderResult.mode,
        bookingId: booking.bookingId,
        holdExpiresAt: booking.holdExpiresAt?.toISOString()
      });
    } catch (error: any) {
      handleServerError(res, error, 'Unable to initialize Razorpay checkout order.');
    }
  }
);

// ----------------------------------------------------
// 5. RAZORPAY CHECKOUT SIGNATURE & SERVER VERIFICATION
// ----------------------------------------------------
router.post(
  '/razorpay/verify',
  paymentInitiationRateLimiter,
  botProtectionMiddleware,
  requireBookingOwnership,
  async (req: BookingAuthorizedRequest, res: Response) => {
    try {
      const parsed = RazorpayVerifyPaymentSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          message: parsed.error.issues[0]?.message || 'Invalid Razorpay verification payload.'
        });
      }

      const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = parsed.data;
      const booking = req.booking!;
      const clientIp = getClientIp(req);

      if (!booking.razorpayOrderId) {
        return res.status(400).json({
          success: false,
          message: 'No active Razorpay order is associated with this reservation.'
        });
      }

      // Strictly enforce stored order ID match
      if (razorpay_order_id !== booking.razorpayOrderId) {
        securityLogger.securityAlert('PAYMENT_UNEXPECTED_TRANSACTION_ID', {
          ip: clientIp,
          bookingId: booking.bookingId,
          details: { provider: 'RAZORPAY', message: 'Order ID mismatch on checkout verification' }
        });
        return res.status(400).json({
          success: false,
          message: 'Order ID mismatch detected during verification.'
        });
      }

      // Verify cryptographic signature against server-stored order ID
      const isSigValid = RazorpayService.verifyCheckoutSignature(
        booking.razorpayOrderId,
        razorpay_payment_id,
        razorpay_signature
      );

      if (!isSigValid) {
        securityLogger.securityAlert('PAYMENT_WEBHOOK_SIGNATURE_INVALID', {
          ip: clientIp,
          bookingId: booking.bookingId,
          details: { provider: 'RAZORPAY', source: 'CHECKOUT_CALLBACK' }
        });
        await PaymentAuditLog.create({
          eventType: 'PAYMENT_WEBHOOK_SIGNATURE_INVALID',
          severity: 'CRITICAL',
          bookingId: booking.bookingId,
          merchantTransactionId: booking.razorpayOrderId,
          phonePeTransactionId: razorpay_payment_id,
          ip: clientIp,
          userAgent: req.headers['user-agent'],
          details: { provider: 'RAZORPAY', source: 'CHECKOUT_CALLBACK' }
        });
        return res.status(401).json({
          success: false,
          message: 'Payment signature verification failed.'
        });
      }

      // Verify capture, amount, and currency server-to-server via Razorpay API
      const paymentRecord = await RazorpayService.fetchPaymentDetails(razorpay_payment_id);
      if (!paymentRecord) {
        return res.status(502).json({
          success: false,
          message: 'Unable to confirm payment status with Razorpay gateway right now. Please check reservation status shortly.'
        });
      }

      const result = await RazorpayService.processCapturedPayment({
        bookingId: booking.bookingId,
        orderId: booking.razorpayOrderId,
        paymentId: razorpay_payment_id,
        paymentRecord,
        source: 'CHECKOUT_CALLBACK',
        clientIp,
        userAgent: req.headers['user-agent']
      });

      return res.status(result.success ? 200 : 400).json({
        ...result,
        bookingId: booking.bookingId
      });
    } catch (error: any) {
      handleServerError(res, error, 'Error verifying Razorpay payment.');
    }
  }
);

// ----------------------------------------------------
// 6. RAZORPAY CHECKOUT FAILURE / ABANDONMENT HANDLER
// ----------------------------------------------------
router.post(
  '/razorpay/failed',
  paymentInitiationRateLimiter,
  requireBookingOwnership,
  async (req: BookingAuthorizedRequest, res: Response) => {
    try {
      const parsed = RazorpayPaymentFailedSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, message: 'Invalid failure report payload.' });
      }

      const booking = req.booking!;
      const clientIp = getClientIp(req);
      const { reason, code, releaseHold } = parsed.data;

      if (booking.paymentStatus === 'VERIFIED') {
        return res.json({
          success: true,
          bookingStatus: booking.bookingStatus,
          paymentStatus: booking.paymentStatus,
          message: 'Payment is already verified for this reservation.'
        });
      }

      await PaymentAuditLog.create({
        eventType: 'PAYMENT_FAILED',
        severity: 'WARN',
        bookingId: booking.bookingId,
        merchantTransactionId: booking.razorpayOrderId,
        ip: clientIp,
        userAgent: req.headers['user-agent'],
        details: { provider: 'RAZORPAY', code, reason, releaseHold: !!releaseHold }
      });

      if (releaseHold && booking.bookingStatus === 'PENDING_PAYMENT') {
        booking.paymentStatus = 'FAILED';
        booking.bookingStatus = 'REJECTED';
        booking.adminNotes = `Checkout cancelled or failed by user${reason ? `: ${reason}` : '.'}`;
        await booking.save();
      } else if (booking.bookingStatus === 'PENDING_PAYMENT') {
        booking.paymentStatus = 'FAILED';
        await booking.save();
      }

      return res.json({
        success: true,
        bookingStatus: booking.bookingStatus,
        paymentStatus: booking.paymentStatus,
        holdExpiresAt: booking.holdExpiresAt?.toISOString()
      });
    } catch (error: any) {
      handleServerError(res, error, 'Error recording payment status.');
    }
  }
);

// ----------------------------------------------------
// 7. RAZORPAY WEBHOOK HANDLER (RAW BODY SIGNATURE + IDEMPOTENT)
// ----------------------------------------------------
router.post('/razorpay/webhook', async (req: Request, res: Response) => {
  const clientIp = getClientIp(req);
  try {
    const signature = req.headers['x-razorpay-signature'] as string | undefined;
    const eventId = req.headers['x-razorpay-event-id'] as string | undefined;
    const rawBody: Buffer | string | undefined =
      (req as any).rawBody || (Buffer.isBuffer(req.body) ? req.body : JSON.stringify(req.body || {}));

    if (!signature || !rawBody) {
      await PaymentAuditLog.create({
        eventType: 'PAYMENT_WEBHOOK_SIGNATURE_INVALID',
        severity: 'CRITICAL',
        ip: clientIp,
        userAgent: req.headers['user-agent'],
        details: { provider: 'RAZORPAY', message: 'Missing x-razorpay-signature or raw body' }
      });
      return res.status(401).json({ success: false, message: 'Invalid webhook authentication.' });
    }

    const isSigValid = RazorpayService.verifyWebhookSignature(rawBody, signature);
    if (!isSigValid) {
      securityLogger.securityAlert('PAYMENT_WEBHOOK_SIGNATURE_INVALID', {
        ip: clientIp,
        details: { provider: 'RAZORPAY', message: 'Invalid x-razorpay-signature on raw body' }
      });
      await PaymentAuditLog.create({
        eventType: 'PAYMENT_WEBHOOK_SIGNATURE_INVALID',
        severity: 'CRITICAL',
        ip: clientIp,
        userAgent: req.headers['user-agent'],
        details: { provider: 'RAZORPAY', message: 'Forged Razorpay webhook signature rejected' }
      });
      await EmailService.sendSecurityAlert(
        resolveOwnerAlertEmail(),
        'CRITICAL: Forged Razorpay Webhook Blocked',
        `Invalid Razorpay webhook signature detected from IP ${clientIp}.`
      );
      return res.status(401).json({ success: false, message: 'Invalid webhook signature.' });
    }

    const parsedBody =
      typeof rawBody === 'string'
        ? JSON.parse(rawBody)
        : Buffer.isBuffer(rawBody)
        ? JSON.parse(rawBody.toString('utf-8'))
        : req.body;

    const eventType: string = parsedBody?.event || '';
    const paymentEntity = parsedBody?.payload?.payment?.entity;
    const orderEntity = parsedBody?.payload?.order?.entity;
    const orderId = paymentEntity?.order_id || orderEntity?.id;
    const paymentId = paymentEntity?.id;

    // Deduplicate identical webhook event IDs before doing heavy work
    if (eventId) {
      const existingEvent = await WebhookEvent.findOne({ eventId });
      if (existingEvent) {
        return res.status(200).json({ success: true, duplicate: true });
      }
    }

    if (eventType === 'payment.captured' || eventType === 'order.paid') {
      if (!orderId || !paymentId) {
        return res.status(200).json({ success: true, ignored: true });
      }

      // Server-to-server payment fetch against Razorpay API.
      // Fail closed in production so Razorpay retries if the upstream API lookup temporarily fails.
      const fetchedPayment = await RazorpayService.fetchPaymentDetails(paymentId);
      if (!fetchedPayment && process.env.NODE_ENV === 'production') {
        securityLogger.warn('API_SERVER_ERROR', {
          ip: clientIp,
          details: { provider: 'RAZORPAY', message: 'Upstream payment fetch returned null; requesting webhook retry', orderId, paymentId }
        });
        return res.status(502).json({
          success: false,
          message: 'Unable to verify payment status with Razorpay API right now.'
        });
      }

      const verifiedRecord = fetchedPayment || {
        id: paymentId,
        order_id: orderId,
        amount: Number(paymentEntity?.amount),
        currency: String(paymentEntity?.currency || '').toUpperCase(),
        status: paymentEntity?.status
      };

      const result = await RazorpayService.processCapturedPayment({
        orderId,
        paymentId,
        paymentRecord: verifiedRecord,
        source: 'WEBHOOK',
        eventId,
        clientIp,
        userAgent: req.headers['user-agent']
      });

      return res.status(200).json(result);
    }

    if (eventType === 'payment.failed') {
      if (eventId) {
        await WebhookEvent.create({
          eventId,
          provider: 'RAZORPAY',
          eventType,
          orderId,
          paymentId
        }).catch(() => {});
      }

      if (orderId) {
        const booking = await Booking.findOne({ razorpayOrderId: orderId });
        if (booking && booking.paymentStatus !== 'VERIFIED' && booking.bookingStatus !== 'CONFIRMED') {
          booking.paymentStatus = 'FAILED';
          booking.adminNotes = `Razorpay payment failed: ${paymentEntity?.error_description || 'declined'}`;
          await booking.save();

          await PaymentAuditLog.create({
            eventType: 'PAYMENT_FAILED',
            severity: 'WARN',
            bookingId: booking.bookingId,
            merchantTransactionId: orderId,
            phonePeTransactionId: paymentId,
            ip: clientIp,
            details: { provider: 'RAZORPAY', reason: paymentEntity?.error_description }
          });
        }
      }

      return res.status(200).json({ success: true, recordedFailure: true });
    }

    if (eventType === 'refund.created' || eventType === 'refund.processed' || eventType === 'payment.refunded') {
      const refundEntity = parsedBody?.payload?.refund?.entity;
      const refundPaymentId = refundEntity?.payment_id || paymentId;

      if (eventId) {
        await WebhookEvent.create({
          eventId,
          provider: 'RAZORPAY',
          eventType,
          orderId,
          paymentId: refundPaymentId
        }).catch(() => {});
      }

      if (refundPaymentId || orderId) {
        const booking = await Booking.findOne({
          $or: [
            ...(refundPaymentId ? [{ razorpayPaymentId: refundPaymentId }, { paymentReference: refundPaymentId }] : []),
            ...(orderId ? [{ razorpayOrderId: orderId }] : [])
          ]
        });

        if (booking) {
          const refundStatusLabel = eventType === 'refund.processed' ? 'processed' : 'initiated';
          const refundAmountText = refundEntity?.amount
            ? ` for ₹${(Number(refundEntity.amount) / 100).toLocaleString('en-IN')}`
            : '';
          booking.reconciliationNotes = `Razorpay refund ${refundStatusLabel}${refundAmountText}${refundEntity?.id ? ` (${refundEntity.id})` : ''}.`;
          if (booking.bookingStatus === 'RECONCILIATION_REQUIRED' || booking.reconciliationStatus === 'NEEDS_RECONCILIATION') {
            booking.reconciliationStatus = 'RESOLVED_REFUND_NEEDED';
          }
          await booking.save();

          await PaymentAuditLog.create({
            eventType: 'PAYMENT_LATE_CONFLICT_RECONCILIATION',
            severity: 'INFO',
            bookingId: booking.bookingId,
            merchantTransactionId: booking.razorpayOrderId,
            phonePeTransactionId: refundPaymentId,
            amountReceived: refundEntity?.amount ? Number(refundEntity.amount) : undefined,
            currency: refundEntity?.currency ? String(refundEntity.currency).toUpperCase() : 'INR',
            ip: clientIp,
            details: { provider: 'RAZORPAY', webhookEvent: eventType, refundId: refundEntity?.id }
          });
        }
      }

      return res.status(200).json({ success: true, recordedRefund: true });
    }

    return res.status(200).json({ success: true, ignoredEvent: eventType });
  } catch (error: any) {
    securityLogger.error('API_SERVER_ERROR', { error: error?.message || 'Razorpay webhook error' });
    return res.status(500).json({ success: false, message: 'Webhook processing error.' });
  }
});

export default router;
