import { Router, Request, Response } from 'express';
import { createBooking } from '../controllers/bookingController';
import { AvailabilityService } from '../services/availabilityService';
import { BookingService } from '../services/BookingService';
import { Booking } from '../models/Booking';
import {
  requireBookingOwnership,
  checkOwnerSession,
  extractBookingCredentials,
  BookingAuthorizedRequest
} from '../middleware/ownershipMiddleware';
import { maskCustomerPII, verifyBookingAccessToken, handleServerError } from '../utils/security';
import { noCachePrivateMiddleware } from '../middleware/httpsEnforcer';
import {
  bookingCreationRateLimiter,
  scrapingProtectionRateLimiter,
  statusLookupRateLimiter,
  qrVerificationRateLimiter,
  pdfDownloadRateLimiter
} from '../middleware/rateLimiter';
import { botProtectionMiddleware, honeypotMiddleware } from '../middleware/botProtection';
import { antiScrapingMiddleware } from '../middleware/antiScrapingMiddleware';
import { AvailabilityQuerySchema, PaymentSubmissionSchema } from '@vadapalli/validation';
import { BookingPdfService } from '../services/BookingPdfService';
import { getPrasadamInclusionText, PRASADAM_HEADING } from '../utils/accommodationOrder';

const router = Router();

// ----------------------------------------------------
// 1. AVAILABILITY CHECK
// ----------------------------------------------------
// Get Availability for selected date range (Protected against automated scraping)
router.get('/availability', scrapingProtectionRateLimiter, async (req: Request, res: Response) => {
  try {
    const parsed = AvailabilityQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ success: false, message: parsed.error.issues[0]?.message || 'checkIn and checkOut dates are required' });
    }
    const { checkIn, checkOut } = parsed.data;
    const result = await AvailabilityService.checkAvailability(checkIn, checkOut);
    res.json({
      success: true,
      data: result.accommodations,
      summary: result.summary,
      accommodations: result.accommodations
    });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message || 'Error checking availability' });
  }
});

// Authoritative server stay price quote (no hold created; matches createBookingHold billing rules)
router.get('/quote', scrapingProtectionRateLimiter, async (req: Request, res: Response) => {
  try {
    const { accommodationId, checkIn, checkOut, bedIds } = req.query;
    if (
      typeof accommodationId !== 'string' ||
      !accommodationId.trim() ||
      typeof checkIn !== 'string' ||
      typeof checkOut !== 'string'
    ) {
      return res.status(400).json({
        success: false,
        message: 'accommodationId, checkIn, and checkOut query parameters are required.'
      });
    }
    const parsedBedIds =
      typeof bedIds === 'string' && bedIds.trim()
        ? bedIds.split(',').map((id) => id.trim()).filter(Boolean)
        : [];
    const quote = await BookingService.calculateStayQuote({
      accommodationIdOrSlug: accommodationId,
      checkIn,
      checkOut,
      bedIds: parsedBedIds
    });
    return res.json({ success: true, data: quote });
  } catch (error: any) {
    return res.status(400).json({ success: false, message: error.message || 'Error computing stay quote.' });
  }
});

// ----------------------------------------------------
// 2. CREATE BOOKING (Protected against bots, reservation hoarding, and honeypot traps)
// ----------------------------------------------------
router.post(
  '/',
  bookingCreationRateLimiter,
  botProtectionMiddleware,
  honeypotMiddleware,
  createBooking
);

// ----------------------------------------------------
// 3. GET BOOKING STATUS (Protected against IDOR & Automated Scraping)
// Verifies access BEFORE returning any guest details.
// ----------------------------------------------------
router.get(
  '/status/:bookingId',
  noCachePrivateMiddleware,
  statusLookupRateLimiter,
  scrapingProtectionRateLimiter,
  antiScrapingMiddleware,
  async (req: Request, res: Response) => {
  try {
    const searchParam = req.params.bookingId.trim();
    const isBookingIdFormat = /^VAD-\d{4}-[A-Z0-9-]+$/i.test(searchParam);

    // Extract potential ownership credentials from request
    const { token, phone } = extractBookingCredentials(req);
    const owner = await checkOwnerSession(req);

    if (isBookingIdFormat) {
      const booking = await Booking.findOne({ bookingId: searchParam.toUpperCase() })
        .populate('accommodationId', 'name type pricePerDay description')
        .populate('bedIds', 'bedNumber pricePerDay')
        .select('-adminNotes');
      if (!booking) {
        return res.status(404).json({ success: false, message: 'Booking not found.' });
      }

      // Verify ownership BEFORE returning guest details
      let isAuthorized = false;

      // 1. Authenticated temple owner
      if (owner) {
        isAuthorized = true;
      }

      // 2. Cryptographic booking access token
      if (!isAuthorized && token) {
        const decoded = verifyBookingAccessToken(token);
        if (decoded && decoded.bookingId === booking.bookingId) {
          isAuthorized = true;
        }
      }

      // 3. Verified registered 10-digit phone match
      if (!isAuthorized && phone) {
        const cleanReq = phone.replace(/\D/g, '');
        const cleanBooking = booking.phone.replace(/\D/g, '');
        if (cleanReq.length >= 10 && (cleanReq === cleanBooking || cleanBooking.endsWith(cleanReq))) {
          isAuthorized = true;
        }
      }

      if (isAuthorized) {
        const sanitizedBooking = booking.toObject() as any;
        if (
          sanitizedBooking.bookingStatus !== 'CONFIRMED' ||
          sanitizedBooking.paymentStatus !== 'VERIFIED'
        ) {
          delete sanitizedBooking.verificationToken;
        }
        return res.json({
          success: true,
          isAuthorized: true,
          data: sanitizedBooking
        });
      }

      // Unverified lookup: verify access BEFORE returning guest details (do not leak PII!)
      return res.status(403).json({
        success: false,
        isAuthorized: false,
        requiresVerification: true,
        message: 'Access verification required: Enter the 10-digit registered mobile number or open your confirmation link to view reservation details.'
      });
    }

    // Direct lookup by phone number alone is restricted:
    // Require authenticated owner OR a valid booking access token matching that phone number.
    const cleanPhone = searchParam.replace(/\D/g, '');
    if (cleanPhone.length < 10) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid Booking ID (e.g. VAD-2026-00001) and your registered 10-digit mobile number.'
      });
    }

    let phoneLookupAuthorized = !!owner;
    if (!phoneLookupAuthorized && token) {
      const decoded = verifyBookingAccessToken(token);
      if (decoded && decoded.phone.replace(/\D/g, '').endsWith(cleanPhone)) {
        phoneLookupAuthorized = true;
      }
    }

    if (!phoneLookupAuthorized) {
      return res.status(403).json({
        success: false,
        isAuthorized: false,
        requiresVerification: true,
        message: 'Please provide your Booking ID along with your registered mobile number to verify ownership.'
      });
    }

    const booking = await Booking.findOne({ phone: new RegExp(cleanPhone + '$') })
      .populate('accommodationId', 'name type pricePerDay description')
      .populate('bedIds', 'bedNumber pricePerDay')
      .sort({ createdAt: -1 })
      .select('-adminNotes');

    if (!booking) {
      return res.status(404).json({ success: false, message: 'No bookings found for the provided mobile number.' });
    }

    const sanitizedPhoneBooking = booking.toObject() as any;
    if (
      sanitizedPhoneBooking.bookingStatus !== 'CONFIRMED' ||
      sanitizedPhoneBooking.paymentStatus !== 'VERIFIED'
    ) {
      delete sanitizedPhoneBooking.verificationToken;
    }

    return res.json({
      success: true,
      isAuthorized: true,
      data: sanitizedPhoneBooking
    });
  } catch (error: any) {
    handleServerError(res, error, 'Error fetching booking status.');
  }
});

// ----------------------------------------------------
// 3A. PUBLIC TOKENIZED QR RESERVATION VERIFICATION
// Reads current server status via unguessable random token.
// Returns ONLY minimum public non-PII details; noindex & no-store.
// ----------------------------------------------------
router.get(
  '/verify/:token',
  noCachePrivateMiddleware,
  qrVerificationRateLimiter,
  scrapingProtectionRateLimiter,
  async (req: Request, res: Response) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    try {
      const token = String(req.params.token || '').trim();
      if (!/^[A-Za-z0-9_-]{20,128}$/.test(token)) {
        return res.status(404).json({
          success: false,
          valid: false,
          status: 'INVALID',
          statusLabel: 'Invalid Reservation Pass',
          message: 'This QR verification code is invalid or no longer active.'
        });
      }

      const booking = await Booking.findOne({ verificationToken: token })
        .populate('accommodationId', 'name type')
        .populate('bedIds', 'bedNumber');

      if (!booking) {
        return res.status(404).json({
          success: false,
          valid: false,
          status: 'INVALID',
          statusLabel: 'Invalid Reservation Pass',
          message: 'No active booking record matches this QR verification token.'
        });
      }

      const accObj =
        booking.accommodationId && typeof booking.accommodationId === 'object'
          ? (booking.accommodationId as unknown as { name?: string; type?: string })
          : { type: booking.accommodationType };

      const bedNumbers = Array.isArray(booking.bedIds)
        ? booking.bedIds
            .map((b: any) => (b && typeof b === 'object' && b.bedNumber ? b.bedNumber : null))
            .filter((n): n is number => typeof n === 'number')
            .sort((a, b) => a - b)
        : [];

      const isValid =
        booking.bookingStatus === 'CONFIRMED' && booking.paymentStatus === 'VERIFIED';

      let status: 'VALID' | 'CANCELLED' | 'PENDING_CONFIRMATION' | 'NOT_VALID' = 'NOT_VALID';
      let statusLabel = 'Reservation Not Confirmed';

      if (isValid) {
        status = 'VALID';
        statusLabel = 'Confirmed & Valid Reservation';
      } else if (booking.bookingStatus === 'REJECTED') {
        status = 'CANCELLED';
        statusLabel = 'Cancelled / Invalidated Reservation';
      } else if (
        booking.bookingStatus === 'CONFIRMATION_PENDING' &&
        booking.paymentStatus === 'VERIFIED'
      ) {
        status = 'PENDING_CONFIRMATION';
        statusLabel = 'Paid — awaiting owner confirmation';
      } else if (booking.bookingStatus === 'RECONCILIATION_REQUIRED') {
        status = 'NOT_VALID';
        statusLabel = 'Awaiting Owner Reconciliation';
      }

      const bedCountForPrasadam =
        booking.accommodationType === 'HALL' ? Math.max(1, bedNumbers.length || 1) : 1;
      const prasadam = getPrasadamInclusionText(accObj, bedCountForPrasadam);

      return res.json({
        success: true,
        valid: isValid,
        status,
        statusLabel,
        data: {
          bookingId: booking.bookingId,
          bookingStatus: booking.bookingStatus,
          accommodationName:
            accObj?.name ||
            (booking.accommodationType === 'HALL' ? 'Devotee Community Hall' : 'Private Room'),
          accommodationType: booking.accommodationType,
          bedNumbers,
          checkIn: booking.checkIn,
          checkOut: booking.checkOut,
          prasadamHeading: PRASADAM_HEADING,
          prasadamText: prasadam.stayText
        }
      });
    } catch (error: any) {
      handleServerError(res, error, 'Error verifying booking token.');
    }
  }
);

// ----------------------------------------------------
// 3B. DOWNLOAD CONFIRMED BOOKING PDF (Protected by guest verification or owner login)
// Issued ONLY after payment is VERIFIED and booking is CONFIRMED by owner.
// ----------------------------------------------------
router.get(
  '/:id/pdf',
  noCachePrivateMiddleware,
  pdfDownloadRateLimiter,
  scrapingProtectionRateLimiter,
  requireBookingOwnership,
  async (req: BookingAuthorizedRequest, res: Response) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    try {
      const booking = await Booking.findById(req.booking!._id)
        .populate('accommodationId', 'name type pricePerDay')
        .populate('bedIds', 'bedNumber pricePerDay');

      if (!booking) {
        return res.status(404).json({ success: false, message: 'Booking not found.' });
      }

      if (booking.bookingStatus === 'CONFIRMATION_PENDING' && booking.paymentStatus === 'VERIFIED') {
        return res.status(403).json({
          success: false,
          message: 'Paid — awaiting owner confirmation. Confirmed booking PDF will be available after owner approval.'
        });
      }

      if (booking.bookingStatus !== 'CONFIRMED' || booking.paymentStatus !== 'VERIFIED') {
        return res.status(403).json({
          success: false,
          message: 'Confirmed booking PDF can only be downloaded for owner-confirmed, payment-verified stays.'
        });
      }

      const { buffer, filename } = await BookingPdfService.generateConfirmedVoucherPdf(booking);

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(buffer.length));
      return res.send(buffer);
    } catch (error: any) {
      handleServerError(res, error, 'Error generating booking confirmation PDF.');
    }
  }
);

// Unused import reference check: retain maskCustomerPII export compatibility cleanly
void maskCustomerPII;

// ----------------------------------------------------
// 4. SUBMIT PAYMENT UTR (Protected by Bot Defense & Ownership Verification)
// ----------------------------------------------------
router.patch('/:id/payment', botProtectionMiddleware, requireBookingOwnership, async (req: BookingAuthorizedRequest, res: Response) => {
  try {
    const parsed = PaymentSubmissionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, message: parsed.error.issues[0]?.message || 'Valid payment reference is required.' });
    }
    const reference = (parsed.data.paymentReference || parsed.data.utrReference)!.trim();

    const booking = req.booking!;

    booking.paymentReference = reference;
    booking.paymentStatus = 'SUBMITTED';
    booking.bookingStatus = 'PAYMENT_SUBMITTED';
    booking.paymentSubmittedAt = new Date();
    await booking.save();

    res.json({ success: true, message: 'Payment submitted successfully.' });
  } catch (error: any) {
    handleServerError(res, error, 'Error submitting payment.');
  }
});

// ----------------------------------------------------
// 5. CUSTOMER CANCELLATION REQUEST (Protected by Bot Defense & Ownership Verification)
// ----------------------------------------------------
router.post('/:id/cancel', noCachePrivateMiddleware, botProtectionMiddleware, requireBookingOwnership, async (req: BookingAuthorizedRequest, res: Response) => {
  try {
    const booking = req.booking!;

    // Strict policy: Confirmed bookings cannot be cancelled by customer
    if (booking.bookingStatus === 'CONFIRMED') {
      return res.status(403).json({
        success: false,
        message: 'Cancellation is not permitted. Once verified and confirmed by the accommodation owner, reservations cannot be cancelled or refunded.'
      });
    }

    if (booking.bookingStatus === 'REJECTED') {
      return res.status(400).json({ success: false, message: 'This booking is already cancelled or rejected.' });
    }

    const wasPaid = booking.paymentStatus === 'VERIFIED';
    booking.bookingStatus = 'REJECTED';
    if (wasPaid) {
      booking.reconciliationStatus = 'RESOLVED_REFUND_NEEDED';
      booking.reconciliationNotes = 'Cancelled by verified guest before owner confirmation. Refund review required.';
      booking.adminNotes = booking.reconciliationNotes;
    } else {
      booking.adminNotes = 'Cancelled by verified guest prior to owner confirmation.';
    }
    await booking.save();

    res.json({
      success: true,
      refundPending: wasPaid,
      data: booking,
      message: wasPaid
        ? 'Your pre-confirmation reservation has been cancelled. Our property manager will process your refund review.'
        : 'Your pending reservation has been cancelled and the inventory hold has been released.'
    });
  } catch (error: any) {
    handleServerError(res, error, 'Error processing cancellation.');
  }
});

export default router;
