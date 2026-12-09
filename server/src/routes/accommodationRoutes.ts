import { Router } from 'express';
import { Accommodation } from '../models/Accommodation';
import { Settings } from '../models/Settings';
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

// Public non-secret property contact & exact map pin metadata
router.get('/public-settings', async (_req, res) => {
  try {
    const settings = await Settings.findOne().select(
      'propertyName phone whatsapp address locationLat locationLng mapUrl gstEnabled gstPercent'
    );
    res.json({
      success: true,
      data: settings || {
        propertyName: 'Vadapalli Sanctuary',
        phone: '+91 8555085539',
        whatsapp: '+91 8555085539',
        address: 'Temple Car Street, Vadapalli, Dr. B.R. Ambedkar Konaseema District, Andhra Pradesh 533237',
        mapUrl: 'https://maps.google.com/?q=Vadapalli+Venkateswara+Swamy+Temple',
        gstEnabled: true,
        gstPercent: 12
      }
    });
  } catch (error: any) {
    handleServerError(res, error, 'Error retrieving public property settings.');
  }
});

export default router;
