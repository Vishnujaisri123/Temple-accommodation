import { Request, Response } from 'express';
import { BookingService } from '../services/BookingService';

export const createBooking = async (req: Request, res: Response) => {
  try {
    const result = await BookingService.createBookingHold(req.body);

    res.status(201).json({
      success: true,
      message: 'Temporary 15-minute reservation hold created successfully',
      data: {
        bookingId: result.bookingId,
        bookingAccessToken: result.bookingAccessToken,
        baseAmount: result.baseAmount,
        gstRate: result.gstRate,
        gstAmount: result.gstAmount,
        totalAmount: result.totalAmount,
        expectedAmountPaise: result.expectedAmountPaise,
        currency: result.currency,
        holdExpiresAt: result.holdExpiresAt.toISOString()
      }
    });
  } catch (error: any) {
    res.status(400).json({
      success: false,
      message: error.message || 'Error processing booking'
    });
  }
};
