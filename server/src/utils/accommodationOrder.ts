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

export type CanonicalUnitSlug = 'room-1' | 'room-2' | 'room-3' | 'hall';

export const getCanonicalUnitSlug = (acc: { slug?: string; name?: string; type?: string }): CanonicalUnitSlug => {
  if (acc.slug === 'room-1' || acc.slug === 'room-2' || acc.slug === 'room-3' || acc.slug === 'hall') {
    return acc.slug;
  }
  const name = (acc.name || '').toLowerCase();
  if (acc.type === 'HALL' || name.includes('hall')) return 'hall';
  if (name.includes('room 3') || name.includes('room3') || name.includes('mini')) return 'room-3';
  if (name.includes('room 2') || name.includes('room2')) return 'room-2';
  return 'room-1';
};

export const getAccommodationSortOrder = (acc: { slug?: string; name?: string; type?: string }): number => {
  const slug = getCanonicalUnitSlug(acc);
  if (slug === 'room-1') return 0;
  if (slug === 'room-2') return 1;
  if (slug === 'room-3') return 2;
  if (slug === 'hall') return 3;
  return 4;
};

export const sortAccommodationsCanonical = <T extends { slug?: string; name?: string; type?: string }>(list: T[]): T[] =>
  [...list].sort((a, b) => getAccommodationSortOrder(a) - getAccommodationSortOrder(b));

/**
 * Idempotently ensures "Room 3 (Mini)" exists in the database and backfills
 * canonical slugs without resetting or modifying existing Room 1, Room 2,
 * Hall, Bed, photo, pricing, or Booking records.
 */
export const ensureRoom3MiniSeeded = async (): Promise<{
  created: boolean;
  accommodationId: string;
  slugsUpdated: number;
}> => {
  let existingRoom3 = await Accommodation.findOne({
    $or: [{ slug: 'room-3' }, { name: /room\s*3|mini/i }]
  });
  let created = false;

  if (!existingRoom3) {
    existingRoom3 = await Accommodation.create({
      slug: 'room-3',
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
      coverImage: '/images/rooms/room-3-1200.webp',
      images: ['/images/rooms/room-3-1200.webp', '/images/rooms/shared-bath-1200.webp'],
      active: true
    });
    created = true;
  }

  // Non-destructive canonical slug backfill across existing units
  let slugsUpdated = 0;
  const allUnits = await Accommodation.find();
  for (const unit of allUnits) {
    const expectedSlug = getCanonicalUnitSlug(unit);
    if (unit.slug !== expectedSlug) {
      unit.slug = expectedSlug;
      await unit.save();
      slugsUpdated++;
    }
  }

  return { created, accommodationId: existingRoom3._id.toString(), slugsUpdated };
};

/**
 * Resolves the single authoritative primary Owner document across target credentials
 * and legacy defaults ("owner" / "owner@vadapallitemple.com") so renaming
 * ADMIN_USERNAME or ADMIN_EMAIL never spawns duplicate OWNER accounts.
 */
export const resolveTargetOwnerRecord = async (params?: {
  targetUsername?: string;
  targetEmail?: string;
}) => {
  const cleanUsername = (params?.targetUsername || process.env.ADMIN_USERNAME || 'owner')
    .toLowerCase()
    .trim();
  const cleanEmail = (params?.targetEmail || process.env.ADMIN_EMAIL || DEFAULT_OWNER_EMAIL)
    .toLowerCase()
    .trim();

  const byEmail = await Owner.findOne({ email: cleanEmail }).select('+passwordHash');
  if (byEmail) return byEmail;

  if (cleanUsername) {
    const byUsername = await Owner.findOne({ username: cleanUsername }).select('+passwordHash');
    if (byUsername) return byUsername;
  }

  const byLegacyEmail = await Owner.findOne({ email: LEGACY_DEFAULT_OWNER_EMAIL }).select('+passwordHash');
  if (byLegacyEmail) return byLegacyEmail;

  const byDefaultUsername = await Owner.findOne({ username: 'owner', role: 'OWNER' }).select('+passwordHash');
  if (byDefaultUsername) return byDefaultUsername;

  const primaryOwners = await Owner.find({ role: 'OWNER' }).select('+passwordHash').limit(2);
  if (primaryOwners.length === 1) {
    return primaryOwners[0];
  }

  return null;
};

/**
 * Non-destructively migrates legacy placeholder owner email/username and property
 * contact defaults in an existing database while preserving owner roles, passwords,
 * MFA, pricing, and bookings.
 */
export const syncLegacyOwnerAndContacts = async (
  targetOwnerEmail: string = process.env.ADMIN_EMAIL || DEFAULT_OWNER_EMAIL,
  targetOwnerUsername: string = process.env.ADMIN_USERNAME || ''
): Promise<{ ownerEmailUpdated: boolean; ownerUsernameUpdated: boolean; settingsUpdated: boolean }> => {
  const cleanTargetEmail = targetOwnerEmail.toLowerCase().trim();
  const cleanTargetUsername = targetOwnerUsername.toLowerCase().trim();
  let ownerEmailUpdated = false;
  let ownerUsernameUpdated = false;
  let settingsUpdated = false;

  const candidateOwner = await resolveTargetOwnerRecord({
    targetEmail: cleanTargetEmail,
    targetUsername: cleanTargetUsername || undefined
  });

  if (candidateOwner) {
    let ownerDirty = false;
    if (
      cleanTargetEmail &&
      candidateOwner.email !== cleanTargetEmail &&
      (candidateOwner.email === LEGACY_DEFAULT_OWNER_EMAIL || candidateOwner.role === 'OWNER')
    ) {
      const emailConflict = await Owner.exists({
        email: cleanTargetEmail,
        _id: { $ne: candidateOwner._id }
      });
      if (!emailConflict) {
        candidateOwner.email = cleanTargetEmail;
        ownerEmailUpdated = true;
        ownerDirty = true;
      }
    }

    if (
      cleanTargetUsername &&
      candidateOwner.username !== cleanTargetUsername &&
      (candidateOwner.username === 'owner' || candidateOwner.role === 'OWNER')
    ) {
      const usernameConflict = await Owner.exists({
        username: cleanTargetUsername,
        _id: { $ne: candidateOwner._id }
      });
      if (!usernameConflict) {
        candidateOwner.username = cleanTargetUsername;
        ownerUsernameUpdated = true;
        ownerDirty = true;
      }
    }

    if (ownerDirty) {
      await candidateOwner.save();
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

  return { ownerEmailUpdated, ownerUsernameUpdated, settingsUpdated };
};
