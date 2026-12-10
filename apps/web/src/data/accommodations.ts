import { resolveMediaUrl } from '../utils/api';

export type CanonicalUnitSlug = 'room-1' | 'room-2' | 'room-3' | 'hall';

export interface ResponsivePhotoEntry {
  src640: string;
  src1200: string;
  width: number;
  height: number;
  alt: string;
  caption?: string;
}

export interface AccommodationItem {
  _id: string;
  slug?: CanonicalUnitSlug;
  name: string;
  type: 'PRIVATE_ROOM' | 'HALL';
  description: string;
  capacity: { adults: number; children: number };
  pricePerDay: number;
  bathroomType: string;
  amenities?: string[];
  coverImage?: string;
  images?: string[];
  active: boolean;
  available?: boolean;
  totalBeds?: number;
  availableBeds?: number;
  availableBedIds?: string[];
  beds?: Array<{
    _id: string;
    bedNumber: number;
    pricePerDay: number;
    available: boolean;
  }>;
}

export const ROOM_PHOTO_SETS: Record<
  CanonicalUnitSlug,
  { primary: ResponsivePhotoEntry; gallery: ResponsivePhotoEntry[] }
> = {
  'room-1': {
    primary: {
      src640: '/images/rooms/room-1-640.webp',
      src1200: '/images/rooms/room-1-1200.webp',
      width: 1200,
      height: 675,
      alt: 'Venkata Durga Rooms Room 1 private suite with double bed and attached western bathroom'
    },
    gallery: []
  },
  'room-2': {
    primary: {
      src640: '/images/rooms/room-2-640.webp',
      src1200: '/images/rooms/room-2-1200.webp',
      width: 1200,
      height: 675,
      alt: 'Venkata Durga Rooms Room 2 private family suite with attached western bathroom'
    },
    gallery: []
  },
  'room-3': {
    primary: {
      src640: '/images/rooms/room-3-640.webp',
      src1200: '/images/rooms/room-3-1200.webp',
      width: 1200,
      height: 675,
      alt: 'Venkata Durga Rooms Room 3 (Mini) compact private room with double bed and ceiling fan'
    },
    gallery: [
      {
        src640: '/images/rooms/shared-bath-640.webp',
        src1200: '/images/rooms/shared-bath-1200.webp',
        width: 1200,
        height: 675,
        alt: 'Shared tiled bathroom with water heater geyser for Room 3 (Mini) and Devotee Hall',
        caption: 'Shared Bathroom with Geyser (Room 3 Mini & Hall)'
      }
    ]
  },
  hall: {
    primary: {
      src640: '/images/rooms/hall-640.webp',
      src1200: '/images/rooms/hall-1200.webp',
      width: 1200,
      height: 675,
      alt: 'Venkata Durga Rooms Devotee Community Hall with 5 individually bookable floor beds'
    },
    gallery: [
      {
        src640: '/images/rooms/shared-bath-640.webp',
        src1200: '/images/rooms/shared-bath-1200.webp',
        width: 1200,
        height: 675,
        alt: 'Clean shared bathroom with mounted hot-water geyser for Devotee Community Hall',
        caption: 'Clean Shared Bathroom with Hot Water Geyser'
      }
    ]
  }
};

export const resolveUnitSlug = (
  accOrSlug: Pick<AccommodationItem, '_id' | 'name' | 'type' | 'slug'> | string
): CanonicalUnitSlug => {
  if (typeof accOrSlug === 'string') {
    const lower = accOrSlug.toLowerCase().trim();
    if (lower.includes('hall')) return 'hall';
    if (lower.includes('room-3') || lower.includes('room3') || lower.includes('room 3') || lower.includes('mini')) {
      return 'room-3';
    }
    if (lower.includes('room-2') || lower.includes('room2') || lower.includes('room 2')) {
      return 'room-2';
    }
    return 'room-1';
  }

  if (accOrSlug.slug) return accOrSlug.slug;
  const lowerName = (accOrSlug.name || '').toLowerCase();
  if (accOrSlug.type === 'HALL' || lowerName.includes('hall')) return 'hall';
  if (lowerName.includes('room 3') || lowerName.includes('room3') || lowerName.includes('mini')) return 'room-3';
  if (lowerName.includes('room 2') || lowerName.includes('room2')) return 'room-2';
  return 'room-1';
};

export const getUnitPhotoSet = (
  accOrSlug: Pick<AccommodationItem, '_id' | 'name' | 'type' | 'slug' | 'coverImage' | 'images'> | string
): { primary: ResponsivePhotoEntry; gallery: ResponsivePhotoEntry[] } => {
  const slug = resolveUnitSlug(accOrSlug);
  const baseSet = ROOM_PHOTO_SETS[slug];

  if (typeof accOrSlug === 'string') {
    return baseSet;
  }

  const rawImages = Array.isArray(accOrSlug.images) ? accOrSlug.images.filter(Boolean) : [];
  const rawCover = (accOrSlug.coverImage || rawImages[0] || '').trim();

  if (!rawCover && rawImages.length === 0) {
    return baseSet;
  }

  const resolvedCover = resolveMediaUrl(rawCover);
  const isDefaultPrimary =
    !rawCover ||
    rawCover === baseSet.primary.src1200 ||
    rawCover === baseSet.primary.src640;

  const primary: ResponsivePhotoEntry = isDefaultPrimary
    ? baseSet.primary
    : {
        src640: resolvedCover,
        src1200: resolvedCover,
        width: 1200,
        height: 675,
        alt: `${accOrSlug.name} photo at Venkata Durga Rooms (VDR)`
      };

  const galleryUrls = rawImages.filter((u) => u && u !== rawCover);
  const gallery: ResponsivePhotoEntry[] =
    galleryUrls.length > 0
      ? galleryUrls.map((u, idx) => {
          const matchingBuiltIn = baseSet.gallery.find((g) => g.src1200 === u || g.src640 === u);
          if (matchingBuiltIn) return matchingBuiltIn;
          const resolved = resolveMediaUrl(u);
          return {
            src640: resolved,
            src1200: resolved,
            width: 1200,
            height: 675,
            alt: `${accOrSlug.name} gallery photo ${idx + 1}`,
            caption: `${accOrSlug.name} — Gallery ${idx + 1}`
          };
        })
      : rawImages.length === 0 && isDefaultPrimary
        ? baseSet.gallery
        : [];

  return { primary, gallery };
};

export const PRASADAM_HEADING = 'Free prasadam with your stay';

export type PrasadamIconKind = 'laddu' | 'pulihora';

export interface PrasadamRow {
  icon: PrasadamIconKind;
  quantityLabel: string;
  textAfterQuantity: string;
  fullText: string;
}

export interface PrasadamInclusion {
  heading: string;
  cardRows: PrasadamRow[];
  reviewRows: PrasadamRow[];
  cardText: string;
  reviewText: string;
}

/**
 * Computes complimentary Sri Venkateswara Swamy prasadam stay inclusion
 * with zero price adjustment.
 */
export const getPrasadamInclusion = (
  accOrSlug: Pick<AccommodationItem, '_id' | 'name' | 'type' | 'slug'> | string,
  bookedBedCount: number = 1
): PrasadamInclusion => {
  const slug = resolveUnitSlug(accOrSlug);

  if (slug === 'hall') {
    const count = Math.max(1, Math.floor(bookedBedCount || 1));
    const noun = count === 1 ? 'laddu' : 'laddus';
    return {
      heading: PRASADAM_HEADING,
      cardRows: [
        {
          icon: 'laddu',
          quantityLabel: '1',
          textAfterQuantity: ' free laddu per booked bed',
          fullText: '1 free laddu per booked bed'
        }
      ],
      reviewRows: [
        {
          icon: 'laddu',
          quantityLabel: String(count),
          textAfterQuantity: ` free ${noun}`,
          fullText: `${count} free ${noun}`
        }
      ],
      cardText: '1 free laddu per booked bed',
      reviewText: `${count} free ${noun}`
    };
  }

  if (slug === 'room-3') {
    const rows: PrasadamRow[] = [
      {
        icon: 'laddu',
        quantityLabel: '2',
        textAfterQuantity: ' free laddus',
        fullText: '2 free laddus'
      }
    ];
    return {
      heading: PRASADAM_HEADING,
      cardRows: rows,
      reviewRows: rows,
      cardText: '2 free laddus',
      reviewText: '2 free laddus'
    };
  }

  const suiteRows: PrasadamRow[] = [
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
    heading: PRASADAM_HEADING,
    cardRows: suiteRows,
    reviewRows: suiteRows,
    cardText: '2 free laddus, 2 free pulihora packets',
    reviewText: '2 free laddus & 2 free pulihora packets'
  };
};

const SLUG_ORDER: Record<CanonicalUnitSlug, number> = {
  'room-1': 0,
  'room-2': 1,
  'room-3': 2,
  hall: 3
};

export const sortAccommodationsCanonical = <
  T extends Pick<AccommodationItem, '_id' | 'name' | 'type' | 'slug'>
>(
  list: T[]
): T[] => [...list].sort((a, b) => SLUG_ORDER[resolveUnitSlug(a)] - SLUG_ORDER[resolveUnitSlug(b)]);

const LEGACY_PLACEHOLDER_DESC = new Set(['large private room', 'shared hall', '']);

/**
 * Merges live MongoDB accommodation documents with curated fallback defaults ONLY
 * when legacy empty placeholders are present, so owner-edited descriptions,
 * amenities, cover photos, and galleries always take immediate precedence.
 */
export const mergeLiveAccommodations = (liveList: AccommodationItem[]): AccommodationItem[] => {
  const merged = liveList.map((live) => {
    const slug = resolveUnitSlug(live);
    const fallback = DEFAULT_ACCOMMODATIONS.find((d) => d.slug === slug);
    const liveDesc = (live.description || '').trim();
    const useLiveDesc = Boolean(liveDesc) && !LEGACY_PLACEHOLDER_DESC.has(liveDesc.toLowerCase());
    const liveAmenities = Array.isArray(live.amenities) ? live.amenities.filter(Boolean) : [];
    const liveImages = Array.isArray(live.images) ? live.images.filter(Boolean) : [];
    const liveCover = (live.coverImage || '').trim();

    return {
      ...live,
      slug,
      name: live.name || fallback?.name || 'Accommodation',
      description: useLiveDesc ? liveDesc : fallback?.description || liveDesc,
      amenities: liveAmenities.length > 0 ? liveAmenities : fallback?.amenities || [],
      coverImage: liveCover || (liveImages[0] || fallback?.coverImage),
      images: liveImages.length > 0 ? liveImages : fallback?.images || [],
      bathroomType: live.bathroomType || fallback?.bathroomType || 'Attached'
    };
  });

  return sortAccommodationsCanonical(merged);
};

/**
 * Verified property inventory for Venkata Durga Rooms (VDR), Vadapalli.
 * Order: Room 1, Room 2, Room 3 (Mini), Devotee Hall.
 */
export const DEFAULT_ACCOMMODATIONS: AccommodationItem[] = [
  {
    _id: 'room-1',
    slug: 'room-1',
    name: 'Room 1',
    type: 'PRIVATE_ROOM',
    description:
      'Spacious private suite with double bed, attached western bathroom, ceiling fan, built-in wall storage, and quiet entry. Located 200m from Sri Venkateswara Swamy Temple.',
    capacity: { adults: 2, children: 2 },
    pricePerDay: 1000,
    bathroomType: 'Attached Western',
    amenities: ['Attached Western Bath', 'Ceiling Fan', 'Built-in Storage', 'Purified RO Water', '200m to Temple'],
    coverImage: '/images/rooms/room-1-1200.webp',
    images: ['/images/rooms/room-1-1200.webp'],
    active: true
  },
  {
    _id: 'room-2',
    slug: 'room-2',
    name: 'Room 2',
    type: 'PRIVATE_ROOM',
    description:
      'Quiet private family suite with double bed, attached western bathroom, ceiling fan, clean bedding, and wall storage just 2 minutes from the temple sanctum.',
    capacity: { adults: 2, children: 2 },
    pricePerDay: 1000,
    bathroomType: 'Attached Western',
    amenities: ['Attached Western Bath', 'Ceiling Fan', 'Built-in Storage', 'Purified RO Water', '200m to Temple'],
    coverImage: '/images/rooms/room-2-1200.webp',
    images: ['/images/rooms/room-2-1200.webp'],
    active: true
  },
  {
    _id: 'room-3',
    slug: 'room-3',
    name: 'Room 3 (Mini)',
    type: 'PRIVATE_ROOM',
    description:
      'Compact private room with double bed, ceiling fan, wall charging socket, and shared bathroom with hot water geyser. Affordable private rest steps from the temple.',
    capacity: { adults: 2, children: 0 },
    pricePerDay: 700,
    bathroomType: 'Shared (Common Bath)',
    amenities: ['Double Bed', 'Ceiling Fan', 'Wall Charging Socket', 'Shared Bathroom with Geyser', 'Purified RO Water'],
    coverImage: '/images/rooms/room-3-1200.webp',
    images: ['/images/rooms/room-3-1200.webp', '/images/rooms/shared-bath-1200.webp'],
    active: true
  },
  {
    _id: 'hall-1',
    slug: 'hall',
    name: 'Devotee Community Hall',
    type: 'HALL',
    description:
      'Airy community hall offering 5 independently bookable floor beds with individual pillows and blankets, wall charging points, ceiling fan, and clean shared bathroom with geyser.',
    capacity: { adults: 5, children: 0 },
    pricePerDay: 300,
    bathroomType: 'Shared',
    amenities: ['5 Individual Beds', 'Wall Charging Points', 'Ceiling Fan', 'Shared Bathroom with Geyser', 'Purified RO Water'],
    coverImage: '/images/rooms/hall-1200.webp',
    images: ['/images/rooms/hall-1200.webp', '/images/rooms/shared-bath-1200.webp'],
    active: true,
    totalBeds: 5,
    availableBeds: 5,
    availableBedIds: ['bed-1', 'bed-2', 'bed-3', 'bed-4', 'bed-5'],
    beds: [
      { _id: 'bed-1', bedNumber: 1, pricePerDay: 300, available: true },
      { _id: 'bed-2', bedNumber: 2, pricePerDay: 300, available: true },
      { _id: 'bed-3', bedNumber: 3, pricePerDay: 300, available: true },
      { _id: 'bed-4', bedNumber: 4, pricePerDay: 300, available: true },
      { _id: 'bed-5', bedNumber: 5, pricePerDay: 300, available: true }
    ]
  }
];
