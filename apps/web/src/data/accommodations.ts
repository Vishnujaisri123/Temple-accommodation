export interface AccommodationItem {
  _id: string;
  name: string;
  type: 'PRIVATE_ROOM' | 'HALL';
  description: string;
  capacity: { adults: number; children: number };
  pricePerDay: number;
  bathroomType: string;
  amenities?: string[];
  images?: string[];
  active: boolean;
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
 * Used as instantaneous fallback data on the client so pages render in 0ms without
 * waiting for backend network requests or cold starts.
 */
export const DEFAULT_ACCOMMODATIONS: AccommodationItem[] = [
  {
    _id: 'room-1',
    name: 'Room 1',
    type: 'PRIVATE_ROOM',
    description: 'Spacious air-conditioned private suite with attached western bathroom and 24/7 hot water geyser. Located 200m from Sri Venkateswara Swamy Temple.',
    capacity: { adults: 2, children: 2 },
    pricePerDay: 1000,
    bathroomType: 'Attached',
    amenities: ['AC Deluxe', 'Attached Western Bath', '24/7 Hot Water', 'Inverter Power Backup', 'RO Water'],
    active: true
  },
  {
    _id: 'room-2',
    name: 'Room 2',
    type: 'PRIVATE_ROOM',
    description: 'Quiet air-conditioned private suite with attached western bathroom and dedicated devotee dressing space. Just a 2-minute walk to the sacred sanctum.',
    capacity: { adults: 2, children: 2 },
    pricePerDay: 1000,
    bathroomType: 'Attached',
    amenities: ['AC Deluxe', 'Attached Western Bath', '24/7 Hot Water', 'Inverter Power Backup', 'RO Water'],
    active: true
  },
  {
    _id: 'hall-1',
    name: 'Devotee Community Hall',
    type: 'HALL',
    description: 'Airy, peaceful community hall with 5 individual single cots, personal charging points, ceiling fans, and clean shared bathing facilities. Ideal for solo devotees and small groups.',
    capacity: { adults: 5, children: 0 },
    pricePerDay: 300,
    bathroomType: 'Shared',
    amenities: ['5 Single Cots', 'Personal Charging', 'Ceiling Fans', 'Clean Shared Bathrooms', 'RO Water'],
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
