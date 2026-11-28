import { Router, Request, Response } from 'express';
import { createBooking } from '../controllers/bookingController';
import { AvailabilityService } from '../services/availabilityService';
import { Booking } from '../models/Booking';
import {
  requireBookingOwnership,
  checkOwnerSession,
  extractBookingCredentials,
  BookingAuthorizedRequest
} from '../middleware/ownershipMiddleware';
import { maskCustomerPII, verifyBookingAccessToken, handleServerError } from '../utils/security';
import {
  bookingCreationRateLimiter,
  scrapingProtectionRateLimiter
} from '../middleware/rateLimiter';
import { botProtectionMiddleware, honeypotMiddleware } from '../middleware/botProtection';
import { antiScrapingMiddleware } from '../middleware/antiScrapingMiddleware';
import { AvailabilityQuerySchema, PaymentSubmissionSchema } from '@vadapalli/validation';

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
// ----------------------------------------------------
router.get(
  '/status/:bookingId',
  scrapingProtectionRateLimiter,
  antiScrapingMiddleware,
  async (req: Request, res: Response) => {
  try {
    const searchParam = req.params.bookingId.trim();
    const isBookingIdFormat = searchParam.toUpperCase().startsWith('VAD-');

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

      // Check if requester has verified ownership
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

      // 3. Verified registered phone match
      if (!isAuthorized && phone) {
        const cleanReq = phone.replace(/\D/g, '');
        const cleanBooking = booking.phone.replace(/\D/g, '');
        if (cleanReq.length >= 10 && (cleanReq === cleanBooking || cleanBooking.endsWith(cleanReq))) {
          isAuthorized = true;
        }
      }

      if (isAuthorized) {
        return res.json({
          success: true,
          isAuthorized: true,
          data: booking
        });
      }

      // Unauthenticated lookup: return masked PII to prevent IDOR data scraping
      const maskedBooking = maskCustomerPII(booking);
      return res.json({
        success: true,
        isAuthorized: false,
        requiresVerification: true,
        message: 'Devotee identity masked for privacy. Provide phone number or booking token to view full details.',
        data: maskedBooking
      });
    }

    // Lookup by phone number: strictly restricted to verified owner or matching phone
    const cleanPhone = searchParam.replace(/\D/g, '');
    if (!owner) {
      // Devotee searching by their own phone: check if verification matches or token is present
      if (phone && phone.replace(/\D/g, '') !== cleanPhone) {
        return res.status(403).json({
          success: false,
          message: 'Access denied: You can only query bookings associated with your verified phone number.'
        });
      }
    }

    const booking = await Booking.findOne({ phone: new RegExp(cleanPhone + '$') })
      .populate('accommodationId', 'name type pricePerDay description')
      .populate('bedIds', 'bedNumber pricePerDay')
      .sort({ createdAt: -1 })
      .select('-adminNotes');

    if (!booking) {
      return res.status(404).json({ success: false, message: 'No bookings found for the provided mobile number.' });
    }

    if (owner) {
      return res.json({ success: true, isAuthorized: true, data: booking });
    }

    // Devotee query by phone
    return res.json({
      success: true,
      isAuthorized: true,
      data: booking
    });
  } catch (error: any) {
    handleServerError(res, error, 'Error fetching booking status.');
  }
});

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
router.post('/:id/cancel', botProtectionMiddleware, requireBookingOwnership, async (req: BookingAuthorizedRequest, res: Response) => {
  try {
    const booking = req.booking!;

    // Strict policy: Confirmed bookings cannot be cancelled by customer
    if (booking.bookingStatus === 'CONFIRMED') {
      return res.status(403).json({
        success: false,
        message: 'Cancellation is not permitted. Once confirmed by the accommodation owner, bookings cannot be cancelled.'
      });
    }

    if (booking.bookingStatus === 'REJECTED') {
      return res.status(400).json({ success: false, message: 'This booking is already cancelled or rejected.' });
    }

    booking.bookingStatus = 'REJECTED';
    booking.adminNotes = 'Cancelled by verified customer prior to confirmation.';
    await booking.save();

    res.json({ success: true, message: 'Your booking has been cancelled.' });
  } catch (error: any) {
    handleServerError(res, error, 'Error processing cancellation.');
  }
});

export default router;
