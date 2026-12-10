import { Router } from 'express';
import mongoose from 'mongoose';
import { Accommodation } from '../models/Accommodation';
import { MediaAsset } from '../models/MediaAsset';
import { Settings } from '../models/Settings';
import { handleServerError } from '../utils/security';
import { getCanonicalUnitSlug, sortAccommodationsCanonical } from '../utils/accommodationOrder';
import {
  PROPERTY_ADDRESS,
  PROPERTY_DISPLAY_NAME,
  PROPERTY_WHATSAPP,
  SETTINGS_DEFAULT_PHONE_STRING
} from '../config/propertyContacts';

const router = Router();

// Stream persistently stored owner-uploaded accommodation photos (JPEG/PNG/WebP)
router.get('/media/:mediaId', async (req, res) => {
  try {
    const mediaId = String(req.params.mediaId || '').trim();
    if (!mongoose.isValidObjectId(mediaId)) {
      return res.status(404).json({ success: false, message: 'Media asset not found.' });
    }
    const asset = await MediaAsset.findById(mediaId);
    if (!asset) {
      return res.status(404).json({ success: false, message: 'Media asset not found.' });
    }

    res.setHeader('Content-Type', asset.contentType);
    res.setHeader('Content-Length', String(asset.data.length));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return res.send(asset.data);
  } catch (error: any) {
    handleServerError(res, error, 'Error retrieving image asset.');
  }
});

// Get all active accommodations in canonical order: Room 1, Room 2, Room 3 (Mini), Devotee Hall
router.get('/', async (_req, res) => {
  try {
    const accommodations = await Accommodation.find({ active: true });
    const serialized = sortAccommodationsCanonical(accommodations).map((acc) => ({
      ...acc.toObject(),
      slug: getCanonicalUnitSlug(acc)
    }));
    res.json({ success: true, data: serialized });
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
