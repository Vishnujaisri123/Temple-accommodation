import { Accommodation } from '../models/Accommodation';
import { Owner } from '../models/Owner';
import { Settings } from '../models/Settings';
import {
  DEFAULT_OWNER_EMAIL,
  LEGACY_DEFAULT_OWNER_EMAIL,
  PROPERTY_WHATSAPP,
  SETTINGS_DEFAULT_PHONE_STRING
} from '../config/propertyContacts';

export const PRASADAM_HEADING = 'Free prasadam with your stay';

export interface ServerPrasadamRow {
  icon: 'laddu' | 'pulihora';
  quantityLabel: string;
  textAfterQuantity: string;
  fullText: string;
}

export const getPrasadamInclusionText = (
  acc: { name?: string; type?: string } | null | undefined,
  bookedBedCount: number = 1
): { cardText: string; stayText: string; cardRows: ServerPrasadamRow[]; stayRows: ServerPrasadamRow[] } => {
  const order = acc ? getAccommodationSortOrder(acc) : 0;
  if (order === 3 || acc?.type === 'HALL') {
    const count = Math.max(1, Math.floor(bookedBedCount || 1));
    const noun = count === 1 ? 'laddu' : 'laddus';
    return {
      cardText: '1 free laddu per booked bed',
      stayText: `${count} free ${noun}`,
      cardRows: [
        {
          icon: 'laddu',
          quantityLabel: '1',
          textAfterQuantity: ' free laddu per booked bed',
          fullText: '1 free laddu per booked bed'
        }
      ],
      stayRows: [
        {
          icon: 'laddu',
          quantityLabel: String(count),
          textAfterQuantity: ` free ${noun}`,
          fullText: `${count} free ${noun}`
        }
      ]
    };
  }
  if (order === 2) {
    const rows: ServerPrasadamRow[] = [
      {
        icon: 'laddu',
        quantityLabel: '2',
        textAfterQuantity: ' free laddus',
        fullText: '2 free laddus'
      }
    ];
    return {
      cardText: '2 free laddus',
      stayText: '2 free laddus',
      cardRows: rows,
      stayRows: rows
    };
  }
  const suiteRows: ServerPrasadamRow[] = [
    {
      icon: 'laddu',
      quantityLabel: '2',
      textAfterQuantity: ' free laddus',
      fullText: '2 free laddus'
    },
    {
      icon: 'pulihora',
      quantityLabel: '2',
      textAfterQuantity: ' free pulihora packets',
      fullText: '2 free pulihora packets'
    }
  ];
  return {
    cardText: '2 free laddus, 2 free pulihora packets',
    stayText: '2 free laddus & 2 free pulihora packets',
    cardRows: suiteRows,
    stayRows: suiteRows
  };
};

export const getAccommodationSortOrder = (acc: { name?: string; type?: string }): number => {
  const name = (acc.name || '').toLowerCase();
  if (acc.type === 'HALL' || name.includes('hall')) return 3;
  if (name.includes('room 3') || name.includes('room3') || name.includes('mini')) return 2;
  if (name.includes('room 2') || name.includes('room2')) return 1;
  if (name.includes('room 1') || name.includes('room1')) return 0;
  return 4;
};

export const sortAccommodationsCanonical = <T extends { name?: string; type?: string }>(list: T[]): T[] =>
  [...list].sort((a, b) => getAccommodationSortOrder(a) - getAccommodationSortOrder(b));

/**
 * Idempotently ensures "Room 3 (Mini)" exists in the database without resetting
 * or modifying existing Room 1, Room 2, Hall, Bed, or Booking records.
 */
export const ensureRoom3MiniSeeded = async (): Promise<{ created: boolean; accommodationId: string }> => {
  const existingRoom3 = await Accommodation.findOne({ name: /room\s*3|mini/i });
  if (existingRoom3) {
    return { created: false, accommodationId: existingRoom3._id.toString() };
  }

  const created = await Accommodation.create({
    name: 'Room 3 (Mini)',
    type: 'PRIVATE_ROOM',
    description:
      'Compact private room with double bed, ceiling fan, wall charging socket, and shared bathroom with hot water geyser. Located 200m from Sri Venkateswara Swamy Temple.',
    capacity: { adults: 2, children: 0 },
    pricePerDay: 700,
    bathroomType: 'Shared',
    amenities: [
      'Double Bed',
      'Ceiling Fan',
      'Wall Charging Socket',
      'Shared Bathroom with Geyser',
      'Purified RO Water'
    ],
    images: ['/images/rooms/room-3-1200.webp', '/images/rooms/shared-bath-1200.webp'],
    active: true
  });

  return { created: true, accommodationId: created._id.toString() };
};

/**
 * Non-destructively migrates legacy placeholder owner email and property contact
 * defaults in an existing database while preserving owner roles, passwords, MFA,
 * pricing, and bookings.
 */
export const syncLegacyOwnerAndContacts = async (
  targetOwnerEmail: string = process.env.ADMIN_EMAIL || DEFAULT_OWNER_EMAIL
): Promise<{ ownerEmailUpdated: boolean; settingsUpdated: boolean }> => {
  const cleanTargetEmail = targetOwnerEmail.toLowerCase().trim();
  let ownerEmailUpdated = false;
  let settingsUpdated = false;

  if (cleanTargetEmail && cleanTargetEmail !== LEGACY_DEFAULT_OWNER_EMAIL) {
    const conflict = await Owner.findOne({ email: cleanTargetEmail });
    if (!conflict) {
      const legacyOwner = await Owner.findOne({ email: LEGACY_DEFAULT_OWNER_EMAIL });
      if (legacyOwner) {
        legacyOwner.email = cleanTargetEmail;
        await legacyOwner.save();
        ownerEmailUpdated = true;
      }
    }
  }

  const settings = await Settings.findOne();
  if (settings) {
    let dirty = false;
    if (!settings.phone || settings.phone.includes('8555085539') || settings.phone.includes('85550 85539')) {
      settings.phone = SETTINGS_DEFAULT_PHONE_STRING;
      dirty = true;
    }
    if (!settings.whatsapp || settings.whatsapp.includes('8555085539') || settings.whatsapp.includes('85550 85539')) {
      settings.whatsapp = PROPERTY_WHATSAPP.display;
      dirty = true;
    }
    if (dirty) {
      await settings.save();
      settingsUpdated = true;
    }
  }

  return { ownerEmailUpdated, settingsUpdated };
};
