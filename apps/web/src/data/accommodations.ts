export interface AccommodationItem {
  _id: string;
  slug?: 'room-1' | 'room-2' | 'hall';
  name: string;
  type: 'PRIVATE_ROOM' | 'HALL';
  description: string;
  capacity: { adults: number; children: number };
  pricePerDay: number;
  bathroomType: string;
  amenities?: string[];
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

/**
 * Authentic baseline accommodations for Vadapalli Sri Venkateswara Swamy Sanctuary.
 * Includes verified property details, pricing, amenities, capacities, and images.
 */
export const DEFAULT_ACCOMMODATIONS: AccommodationItem[] = [
  {
    _id: 'room-1',
    slug: 'room-1',
    name: 'Room 1',
    type: 'PRIVATE_ROOM',
    description:
      'Spacious private suite with attached western bathroom, 24/7 hot water geyser, inverter backup, and quiet private entry. Located 200m from Sri Venkateswara Swamy Temple.',
    capacity: { adults: 2, children: 2 },
    pricePerDay: 1000,
    bathroomType: 'Attached Western',
    amenities: ['Attached Western Bath', '24/7 Hot Water Geyser', 'Inverter Power Backup', 'Purified RO Water', 'Free Vehicle Parking'],
    images: ['/hero-bg.jpg'],
    active: true
  },
  {
    _id: 'room-2',
    slug: 'room-2',
    name: 'Room 2',
    type: 'PRIVATE_ROOM',
    description:
      'Quiet private family suite with attached western bathroom, clean linen, inverter backup, and dedicated dressing space. Only a 2-minute walk to the sacred sanctum.',
    capacity: { adults: 2, children: 2 },
    pricePerDay: 1000,
    bathroomType: 'Attached Western',
    amenities: ['Attached Western Bath', '24/7 Hot Water Geyser', 'Inverter Power Backup', 'Purified RO Water', 'Free Vehicle Parking'],
    images: ['/venkateshwara_bg.png'],
    active: true
  },
  {
    _id: 'hall-1',
    slug: 'hall',
    name: 'Devotee Community Hall',
    type: 'HALL',
    description:
      'Airy, peaceful community hall offering 5 independently bookable single cots with personal charging points, ceiling fans, and clean shared bathrooms. Ideal for solo pilgrims and small groups.',
    capacity: { adults: 5, children: 0 },
    pricePerDay: 300,
    bathroomType: 'Shared',
    amenities: ['5 Individual Single Cots', 'Personal Charging Points', 'Ceiling Fans', 'Clean Shared Bathrooms', 'Purified RO Water'],
    images: ['/hero-bg.jpg'],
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
