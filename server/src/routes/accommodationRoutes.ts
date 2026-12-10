import { Router } from 'express';
import { Accommodation } from '../models/Accommodation';
import { Settings } from '../models/Settings';
import { handleServerError } from '../utils/security';
import { sortAccommodationsCanonical } from '../utils/accommodationOrder';
import {
  PROPERTY_ADDRESS,
  PROPERTY_DISPLAY_NAME,
  PROPERTY_WHATSAPP,
  SETTINGS_DEFAULT_PHONE_STRING
} from '../config/propertyContacts';

const router = Router();

// Get all active accommodations in canonical order: Room 1, Room 2, Room 3 (Mini), Devotee Hall
router.get('/', async (req, res) => {
  try {
    const accommodations = await Accommodation.find({ active: true });
    res.json({ success: true, data: sortAccommodationsCanonical(accommodations) });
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
        propertyName: PROPERTY_DISPLAY_NAME,
        phone: SETTINGS_DEFAULT_PHONE_STRING,
        whatsapp: PROPERTY_WHATSAPP.display,
        address: PROPERTY_ADDRESS,
        mapUrl: 'https://maps.google.com/?q=Sri+Venkateswara+Swamy+Temple+Vadapalli+533237',
        gstEnabled: true,
        gstPercent: 12
      }
    });
  } catch (error: any) {
    handleServerError(res, error, 'Error retrieving public property settings.');
  }
});

export default router;
