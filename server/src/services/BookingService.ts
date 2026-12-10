import mongoose from 'mongoose';
import { Booking, IBooking } from '../models/Booking';
import { Accommodation } from '../models/Accommodation';
import { Bed } from '../models/Bed';
import { Settings } from '../models/Settings';
import { Counter } from '../models/Counter';
import { BookingRequestSchema } from '@vadapalli/validation';
import { isPastDateTimeKolkata } from '../utils/dateTime';
import { generateBookingAccessToken } from '../utils/security';

export const HOLD_DURATION_MS = 15 * 60 * 1000;

export const getNextBookingId = async (): Promise<string> => {
  const year = new Date().getFullYear();
  const counterKey = `bookingId_${year}`;

  const counterDoc = await Counter.findOneAndUpdate(
    { _id: counterKey },
    { $inc: { seq: 1 } },
    { upsert: true, new: true }
  );

  let seqNum = counterDoc.seq;
  // Ensure sequence stays above any existing bookings if Counter was freshly added
  if (seqNum === 1) {
    const existingCount = await Booking.countDocuments();
    if (existingCount > 0) {
      const updated = await Counter.findOneAndUpdate(
        { _id: counterKey },
        { $inc: { seq: existingCount } },
        { new: true }
      );
      if (updated) {
        seqNum = updated.seq;
      }
    }
  }

  return `VAD-${year}-${String(seqNum).padStart(5, '0')}`;
};

export interface CreateHoldResult {
  booking: IBooking;
  bookingId: string;
  bookingAccessToken: string;
  baseAmount: number;
  gstRate: number;
  gstAmount: number;
  totalAmount: number;
  expectedAmountPaise: number;
  currency: string;
  holdExpiresAt: Date;
}

const isTransientTransactionError = (err: any): boolean => {
  if (!err) return false;
  if (typeof err.hasErrorLabel === 'function' && err.hasErrorLabel('TransientTransactionError')) {
    return true;
  }
  return (
    err.code === 112 || // WriteConflict
    err.codeName === 'WriteConflict' ||
    (typeof err.message === 'string' && err.message.includes('WriteConflict'))
  );
};

export class BookingService {
  /**
   * Authoritative server-side stay price quote calculator (12h darshan slots + GST).
   * Resolves accommodation by ObjectId or canonical slug without ever silently switching rooms.
   */
  static async calculateStayQuote(params: {
    accommodationIdOrSlug: string;
    checkIn: string;
    checkOut: string;
    bedIds?: string[];
  }): Promise<{
    accommodationId: string;
    accommodationName: string;
    slug: string;
    type: 'PRIVATE_ROOM' | 'HALL';
    unitRatePer12h: number;
    numberOfSlots: number;
    durationHours: number;
    baseAmount: number;
    gstEnabled: boolean;
    gstRate: number;
    gstAmount: number;
    totalAmount: number;
    expectedAmountPaise: number;
    currency: string;
  }> {
    const checkInDate = new Date(params.checkIn);
    const checkOutDate = new Date(params.checkOut);
    if (isNaN(checkInDate.getTime()) || isNaN(checkOutDate.getTime())) {
      throw new Error('Invalid check-in or check-out date.');
    }
    const diffMs = checkOutDate.getTime() - checkInDate.getTime();
    if (diffMs <= 0) {
      throw new Error('Check-out must be after check-in.');
    }
    const durationHours = Math.round(diffMs / (1000 * 60 * 60));
    const numberOfSlots = Math.ceil(diffMs / (1000 * 60 * 60 * 12));

    const key = (params.accommodationIdOrSlug || '').trim();
    const isHexId = /^[0-9a-fA-F]{24}$/.test(key);
    const acc = isHexId
      ? await Accommodation.findOne({ _id: key, active: true })
      : await Accommodation.findOne({ slug: key.toLowerCase(), active: true });

    if (!acc) {
      throw new Error('Requested accommodation is unavailable or not found.');
    }

    let baseAmount = 0;
    if (acc.type === 'PRIVATE_ROOM') {
      baseAmount = acc.pricePerDay * numberOfSlots;
    } else {
      const requestedBedIds = Array.from(new Set(params.bedIds || []));
      if (requestedBedIds.length > 0) {
        const beds = await Bed.find({
          _id: { $in: requestedBedIds },
          accommodationId: acc._id,
          active: true
        });
        if (beds.length !== requestedBedIds.length) {
          throw new Error('Some selected hall beds are invalid or inactive.');
        }
        baseAmount = beds.reduce((sum, b) => sum + b.pricePerDay, 0) * numberOfSlots;
      } else {
        baseAmount = acc.pricePerDay * numberOfSlots;
      }
    }

    const settings = await Settings.findOne().lean();
    const isGstEnabled = settings ? settings.gstEnabled !== false : true;
    const gstRate = settings?.gstPercent && settings.gstPercent > 0 ? settings.gstPercent : 12;
    const gstAmount = isGstEnabled ? Math.round(((baseAmount * gstRate) / 100) * 100) / 100 : 0;
    const totalAmount = Math.round((baseAmount + gstAmount) * 100) / 100;

    return {
      accommodationId: acc._id.toString(),
      accommodationName: acc.name,
      slug: acc.slug || (acc.type === 'HALL' ? 'hall' : /room\s*3|mini/i.test(acc.name) ? 'room-3' : /room\s*2/i.test(acc.name) ? 'room-2' : 'room-1'),
      type: acc.type,
      unitRatePer12h: acc.pricePerDay,
      numberOfSlots,
      durationHours,
      baseAmount,
      gstEnabled: isGstEnabled,
      gstRate: isGstEnabled ? gstRate : 0,
      gstAmount,
      totalAmount,
      expectedAmountPaise: Math.round(totalAmount * 100),
      currency: 'INR'
    };
  }

  /**
   * Creates a temporary 15-minute inventory hold inside an atomic MongoDB transaction.
   * Acquires a document write-lock ($inc: { lockVersion: 1 }) on the target Accommodation
   * (and Bed documents for Hall bookings) so concurrent transactions targeting the same
   * room or bed are strictly serialized and prevented from double-booking.
   */
  static async createBookingHold(rawInput: unknown): Promise<CreateHoldResult> {
    const validatedData = BookingRequestSchema.parse(rawInput);

    const checkInDate = new Date(validatedData.checkIn);
    const checkOutDate = new Date(validatedData.checkOut);

    if (isPastDateTimeKolkata(checkInDate, 5)) {
      throw new Error('Check-in date and time cannot be in the past. Please select a valid future date and time.');
    }

    if (checkOutDate.getTime() <= checkInDate.getTime()) {
      throw new Error('Checkout date/time must be strictly after checkin date/time.');
    }

    const diffTime = checkOutDate.getTime() - checkInDate.getTime();
    const numberOfSlots = Math.ceil(diffTime / (1000 * 60 * 60 * 12));
    if (numberOfSlots < 1) {
      throw new Error('Checkout date/time must be at least one 12-hour slot after checkin date/time.');
    }

    const MAX_ATTEMPTS = 5;
    let lastError: any = null;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const session = await mongoose.startSession();
      session.startTransaction();

      try {
        const now = new Date();
        const fifteenMinutesAgo = new Date(now.getTime() - HOLD_DURATION_MS);

        // 1. Atomic Write-Lock on target Accommodation (forces concurrent requests for same room/hall to serialize)
        const lockedAccommodation = await Accommodation.findOneAndUpdate(
          { _id: validatedData.accommodationId, active: true },
          { $inc: { lockVersion: 1 } },
          { new: true, session }
        );

        if (!lockedAccommodation) {
          throw new Error('Selected accommodation was not found or is currently unavailable for booking.');
        }

        if (lockedAccommodation.type !== validatedData.accommodationType) {
          throw new Error('Selected accommodation type does not match inventory record.');
        }

        // 2. Validate capacity & lock beds if Hall
        let baseAmount = 0;
        if (lockedAccommodation.type === 'PRIVATE_ROOM') {
          if (validatedData.adults > lockedAccommodation.capacity.adults) {
            throw new Error(`Maximum ${lockedAccommodation.capacity.adults} adults allowed in private room.`);
          }
          if (validatedData.children > lockedAccommodation.capacity.children) {
            throw new Error(`Maximum ${lockedAccommodation.capacity.children} children allowed in private room.`);
          }
          baseAmount = lockedAccommodation.pricePerDay * numberOfSlots;
        } else if (lockedAccommodation.type === 'HALL') {
          if (!validatedData.bedIds || validatedData.bedIds.length === 0) {
            throw new Error('Must select at least one bed in the hall.');
          }
          const uniqueBedIds = Array.from(new Set(validatedData.bedIds));
          if (uniqueBedIds.length !== validatedData.bedIds.length) {
            throw new Error('Duplicate bed selections are not allowed.');
          }

          const lockedBeds = await Bed.find({
            _id: { $in: uniqueBedIds },
            accommodationId: lockedAccommodation._id,
            active: true
          }).session(session);

          if (lockedBeds.length !== uniqueBedIds.length) {
            throw new Error('Some selected beds are invalid or inactive.');
          }

          // Acquire write lock on each selected bed
          await Bed.updateMany(
            { _id: { $in: uniqueBedIds } },
            { $inc: { lockVersion: 1 } }
          ).session(session);

          const totalBedPricePerSlot = lockedBeds.reduce((sum, b) => sum + b.pricePerDay, 0);
          baseAmount = totalBedPricePerSlot * numberOfSlots;
        }

        // 3. Clean up expired pending holds (>15 min or holdExpiresAt < now)
        await Booking.updateMany(
          {
            bookingStatus: 'PENDING_PAYMENT',
            $or: [
              { holdExpiresAt: { $lt: now } },
              { holdExpiresAt: { $exists: false }, createdAt: { $lt: fifteenMinutesAgo } }
            ]
          },
          {
            $set: {
              bookingStatus: 'REJECTED',
              paymentStatus: 'REJECTED',
              adminNotes: 'Hold expired: payment not completed within 15 minutes.'
            }
          }
        ).session(session);

        // 4. Double-booking check inside serialized transaction
        const unitFilter: any =
          lockedAccommodation.type === 'PRIVATE_ROOM'
            ? { accommodationId: lockedAccommodation._id }
            : { bedIds: { $in: validatedData.bedIds || [] } };

        const overlappingBookings = await Booking.find({
          checkIn: { $lt: checkOutDate },
          checkOut: { $gt: checkInDate },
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

        if (overlappingBookings.length > 0) {
          throw new Error(
            'Sorry, the selected accommodation or beds are already reserved for this date and time. Please choose another unit or time slot.'
          );
        }

        // 5. Server-side GST & INR paise calculation
        let settings = await Settings.findOne().session(session);
        if (!settings) {
          settings = new Settings({ gstEnabled: true, gstPercent: 12 });
        }

        const isGstEnabled = settings.gstEnabled !== false;
        const gstRate = settings.gstPercent && settings.gstPercent > 0 ? settings.gstPercent : 12;

        let gstAmount = 0;
        if (isGstEnabled) {
          gstAmount = Math.round(((baseAmount * gstRate) / 100) * 100) / 100;
        }

        const totalAmount = Math.round((baseAmount + gstAmount) * 100) / 100;
        const expectedAmountPaise = Math.round(totalAmount * 100);
        const currency = 'INR';
        const holdExpiresAt = new Date(now.getTime() + HOLD_DURATION_MS);

        // 6. Generate unique booking ID atomically
        const bookingId = await getNextBookingId();

        const booking = new Booking({
          ...validatedData,
          bookingId,
          baseAmount,
          gstRate: isGstEnabled ? gstRate : 0,
          gstAmount,
          totalAmount,
          expectedAmountPaise,
          currency,
          holdExpiresAt,
          paymentProvider: 'RAZORPAY',
          bookingStatus: 'PENDING_PAYMENT',
          paymentStatus: 'PENDING',
          reconciliationStatus: 'NONE',
          policyAcceptedAt: now
        });

        await booking.save({ session });
        await session.commitTransaction();
        session.endSession();

        const bookingAccessToken = generateBookingAccessToken(bookingId, validatedData.phone);

        return {
          booking,
          bookingId,
          bookingAccessToken,
          baseAmount,
          gstRate: isGstEnabled ? gstRate : 0,
          gstAmount,
          totalAmount,
          expectedAmountPaise,
          currency,
          holdExpiresAt
        };
      } catch (err: any) {
        try {
          await session.abortTransaction();
        } catch {
          // Ignore abort failure
        }
        session.endSession();
        lastError = err;

        if (isTransientTransactionError(err) && attempt < MAX_ATTEMPTS) {
          // Exponential jitter backoff before retrying transient write lock conflict
          await new Promise(resolve => setTimeout(resolve, 25 * attempt + Math.floor(Math.random() * 25)));
          continue;
        }
        throw err;
      }
    }

    throw lastError || new Error('Failed to create reservation hold.');
  }
}
