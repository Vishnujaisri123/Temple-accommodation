import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { Booking, IBooking } from '../models/Booking';
import { Owner, IOwner } from '../models/Owner';
import { verifyBookingAccessToken, getJwtSecret } from '../utils/security';
import { securityLogger, getClientIp } from '../utils/securityLogger';

export interface BookingAuthorizedRequest extends Request {
  booking?: IBooking;
  bookingAuth?: {
    isOwner: boolean;
    isDevotee: boolean;
    bookingId: string;
    verifiedPhone?: string;
  };
  owner?: IOwner;
}

/**
 * Extracts and verifies owner authentication from cookies or Authorization header.
 * Returns the Owner document if authenticated; null otherwise.
 */
export const checkOwnerSession = async (req: Request): Promise<IOwner | null> => {
  try {
    let token = req.cookies?.auth_token;
    if (!token && req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
      token = req.headers.authorization.split(' ')[1];
    }
    if (!token) return null;

    const decoded = jwt.verify(token, getJwtSecret()) as any;
    if (!decoded || !decoded.id) return null;

    const owner = await Owner.findById(decoded.id);
    if (!owner) return null;

    if (owner.passwordChangedAt) {
      const changedTimestamp = Math.floor(owner.passwordChangedAt.getTime() / 1000);
      if (decoded.iat && decoded.iat < changedTimestamp) return null;
    }

    return owner;
  } catch {
    return null;
  }
};

/**
 * Extracts booking identification and ownership credentials from headers, body, or query.
 */
export const extractBookingCredentials = (req: Request) => {
  // Booking identifier can be in params (:id or :bookingId), body, or query
  const bookingId = (
    req.params.id ||
    req.params.bookingId ||
    req.body?.bookingId ||
    req.query?.bookingId ||
    req.query?.id
  )?.toString().trim();

  // Booking access token can be in custom header, bearer token, body, or query
  let token = (req.headers['x-booking-token'] as string)?.trim();
  if (!token && req.headers.authorization?.startsWith('Bearer ')) {
    token = req.headers.authorization.split(' ')[1]?.trim();
  }
  if (!token && req.body?.token) {
    token = String(req.body.token).trim();
  }
  if (!token && req.query?.token) {
    token = String(req.query.token).trim();
  }

  // Devotee phone number verification
  const phone = (
    (req.headers['x-booking-phone'] as string) ||
    req.body?.phone ||
    req.query?.phone
  )?.toString().trim();

  return { bookingId, token, phone };
};

/**
 * Middleware that strictly enforces booking ownership.
 * Access is granted ONLY if:
 * 1. Requester is an authenticated Temple Owner, OR
 * 2. Requester provides a valid, unexpired booking access token matching the booking, OR
 * 3. Requester provides the registered phone number matching the booking record.
 *
 * If unauthorized, immediately rejects with 403 Forbidden to prevent IDOR attacks.
 */
export const requireBookingOwnership = async (
  req: BookingAuthorizedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { bookingId, token, phone } = extractBookingCredentials(req);

    if (!bookingId) {
      return res.status(400).json({
        success: false,
        message: 'Booking identifier is required.'
      });
    }

    // Find the target booking
    const booking = await Booking.findOne({ bookingId });
    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found.'
      });
    }

    // 1. Check Owner Authorization
    const owner = await checkOwnerSession(req);
    if (owner) {
      req.owner = owner;
      req.booking = booking;
      req.bookingAuth = {
        isOwner: true,
        isDevotee: false,
        bookingId: booking.bookingId
      };
      return next();
    }

    // 2. Check Cryptographic Booking Access Token
    if (token) {
      const decoded = verifyBookingAccessToken(token);
      if (decoded && decoded.bookingId === booking.bookingId) {
        req.booking = booking;
        req.bookingAuth = {
          isOwner: false,
          isDevotee: true,
          bookingId: booking.bookingId,
          verifiedPhone: decoded.phone
        };
        return next();
      }
    }

    // 3. Check Registered Phone Number Verification
    if (phone) {
      const normalizedReqPhone = phone.replace(/\D/g, '');
      const normalizedBookingPhone = booking.phone.replace(/\D/g, '');

      if (
        normalizedReqPhone.length >= 10 &&
        (normalizedBookingPhone === normalizedReqPhone ||
         normalizedBookingPhone.endsWith(normalizedReqPhone) ||
         normalizedReqPhone.endsWith(normalizedBookingPhone))
      ) {
        req.booking = booking;
        req.bookingAuth = {
          isOwner: false,
          isDevotee: true,
          bookingId: booking.bookingId,
          verifiedPhone: booking.phone
        };
        return next();
      }
    }

    // Unauthorized - IDOR attempt or missing proof of ownership
    securityLogger.warn('IDOR_ACCESS_DENIED', {
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'],
      path: req.originalUrl || req.path,
      method: req.method,
      bookingId: booking.bookingId,
      details: {
        reason: 'Unauthorized access: missing or mismatched capability token and phone verification',
        hasToken: !!token,
        hasPhone: !!phone
      }
    });

    return res.status(403).json({
      success: false,
      message: 'Access denied: You do not have permission to view or modify this booking. Please provide your booking access token or registered mobile number.'
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error.message || 'Authorization error verifying booking ownership.'
    });
  }
};
