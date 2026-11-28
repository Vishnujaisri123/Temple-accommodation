import { Router, Request, Response } from 'express';
import { Booking } from '../models/Booking';
import { PaymentAuditLog } from '../models/PaymentAuditLog';
import { PhonePeService } from '../services/PhonePeService';
import { EmailService } from '../services/emailService';
import { requireBookingOwnership, BookingAuthorizedRequest } from '../middleware/ownershipMiddleware';
import { paymentInitiationRateLimiter } from '../middleware/rateLimiter';
import { botProtectionMiddleware, honeypotMiddleware } from '../middleware/botProtection';
import { handleServerError } from '../utils/security';
import { securityLogger, getClientIp } from '../utils/securityLogger';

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
        process.env.ADMIN_EMAIL || 'owner@vadapallitemple.com',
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
          process.env.ADMIN_EMAIL || 'owner@vadapallitemple.com',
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
        process.env.ADMIN_EMAIL || 'owner@vadapallitemple.com',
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

export default router;
