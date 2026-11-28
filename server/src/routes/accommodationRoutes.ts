import { Router } from 'express';
import { Accommodation } from '../models/Accommodation';
import { handleServerError } from '../utils/security';

const router = Router();

// Get all active accommodations
router.get('/', async (req, res) => {
  try {
    const accommodations = await Accommodation.find({ active: true });
    res.json({ success: true, data: accommodations });
  } catch (error: any) {
    handleServerError(res, error, 'Error retrieving accommodations.');
  }
});

export default router;
