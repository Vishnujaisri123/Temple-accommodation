import { getKolkataTodayString, getKolkataTimeParts } from './dateTime';
import type { AccommodationItem } from '../data/accommodations';

export type AccommodationPreference = 'ALL' | 'PRIVATE_ROOM' | 'HALL';

export interface BookingSearchFilters {
  checkInDate: string;
  checkInTime: string;
  durationHours: number;
  accommodationType: AccommodationPreference;
}

const FILTER_STORAGE_KEY = 'vadapalli_booking_filters';
const VALID_DURATIONS = [12, 24, 36, 48, 72];

/**
 * Extracts YYYY-MM-DD and HH:mm from a Date/ISO timestamp strictly in Asia/Kolkata.
 */
export const isoToKolkataDateAndTime = (isoStr: string): { date: string; time: string } | null => {
  const dateObj = new Date(isoStr);
  if (isNaN(dateObj.getTime())) return null;

  const date = getKolkataTodayString(dateObj);
  const { hours, minutes } = getKolkataTimeParts(dateObj);
  const snappedMin = minutes < 30 ? '00' : '30';
  const time = `${String(hours === 24 ? 0 : hours).padStart(2, '0')}:${snappedMin}`;
  return { date, time };
};

export const saveNonPersonalFilters = (filters: BookingSearchFilters): void => {
  if (typeof window === 'undefined') return;
  try {
    const clean: BookingSearchFilters = {
      checkInDate: filters.checkInDate || '',
      checkInTime: filters.checkInTime || '',
      durationHours: VALID_DURATIONS.includes(filters.durationHours) ? filters.durationHours : 12,
      accommodationType:
        filters.accommodationType === 'PRIVATE_ROOM' || filters.accommodationType === 'HALL'
          ? filters.accommodationType
          : 'ALL'
    };
    window.sessionStorage.setItem(FILTER_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota or private mode failures
  }
};

export const loadNonPersonalFilters = (): BookingSearchFilters => {
  const defaults: BookingSearchFilters = {
    checkInDate: '',
    checkInTime: '',
    durationHours: 12,
    accommodationType: 'ALL'
  };
  if (typeof window === 'undefined') return defaults;

  try {
    const raw = window.sessionStorage.getItem(FILTER_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      checkInDate: typeof parsed.checkInDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.checkInDate) ? parsed.checkInDate : '',
      checkInTime: typeof parsed.checkInTime === 'string' && /^\d{2}:\d{2}$/.test(parsed.checkInTime) ? parsed.checkInTime : '',
      durationHours: VALID_DURATIONS.includes(Number(parsed.durationHours)) ? Number(parsed.durationHours) : 12,
      accommodationType:
        parsed.accommodationType === 'PRIVATE_ROOM' || parsed.accommodationType === 'HALL'
          ? parsed.accommodationType
          : 'ALL'
    };
  } catch {
    return defaults;
  }
};

export const parseFiltersFromSearchParams = (searchParams: URLSearchParams): BookingSearchFilters => {
  const stored = loadNonPersonalFilters();

  const dateParam = searchParams.get('date');
  const timeParam = searchParams.get('time');
  const durationParam = searchParams.get('duration');
  const typeParam = searchParams.get('type');
  const qIn = searchParams.get('checkIn');
  const qOut = searchParams.get('checkOut');

  let checkInDate = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : '';
  let checkInTime = timeParam && /^\d{2}:\d{2}$/.test(timeParam) ? timeParam : '';
  let durationHours = durationParam && VALID_DURATIONS.includes(Number(durationParam)) ? Number(durationParam) : 0;

  if ((!checkInDate || !checkInTime) && qIn) {
    const parsedKolkata = isoToKolkataDateAndTime(qIn);
    if (parsedKolkata) {
      if (!checkInDate) checkInDate = parsedKolkata.date;
      if (!checkInTime) checkInTime = parsedKolkata.time;
    }
    if (!durationHours && qOut) {
      const inMs = new Date(qIn).getTime();
      const outMs = new Date(qOut).getTime();
      if (!isNaN(inMs) && !isNaN(outMs) && outMs > inMs) {
        const diffH = Math.round((outMs - inMs) / (1000 * 60 * 60));
        if (VALID_DURATIONS.includes(diffH)) {
          durationHours = diffH;
        }
      }
    }
  }

  const accommodationType: AccommodationPreference =
    typeParam === 'PRIVATE_ROOM' || typeParam === 'HALL' || typeParam === 'ALL'
      ? typeParam
      : stored.accommodationType;

  return {
    checkInDate: checkInDate || stored.checkInDate,
    checkInTime: checkInTime || stored.checkInTime,
    durationHours: durationHours || stored.durationHours || 12,
    accommodationType
  };
};

export const buildFilterQueryString = (filters: Partial<BookingSearchFilters>): string => {
  const params = new URLSearchParams();
  if (filters.checkInDate) params.set('date', filters.checkInDate);
  if (filters.checkInTime) params.set('time', filters.checkInTime);
  if (filters.durationHours && filters.durationHours !== 12) {
    params.set('duration', String(filters.durationHours));
  } else if (filters.checkInDate || filters.checkInTime) {
    params.set('duration', String(filters.durationHours || 12));
  }
  if (filters.accommodationType && filters.accommodationType !== 'ALL') {
    params.set('type', filters.accommodationType);
  }
  const qs = params.toString();
  return qs ? `?${qs}` : '';
};

/**
 * Returns the single canonical booking slug per room or hall.
 * Canonical booking URLs:
 * - Room 1: /book/room-1
 * - Room 2: /book/room-2
 * - Devotee Community Hall: /book/hall
 */
export const getCanonicalAccommodationSlug = (
  accOrSlug: Pick<AccommodationItem, '_id' | 'name' | 'type' | 'slug'> | string
): 'room-1' | 'room-2' | 'room-3' | 'hall' => {
  if (typeof accOrSlug === 'string') {
    const lower = accOrSlug.toLowerCase().trim();
    if (lower.includes('hall')) return 'hall';
    if (lower.includes('room-3') || lower.includes('room3') || lower.includes('room 3') || lower.includes('mini')) {
      return 'room-3';
    }
    if (lower.includes('room-2') || lower.includes('room2') || lower.includes('room 2')) return 'room-2';
    return 'room-1';
  }
  if (accOrSlug.slug === 'hall' || accOrSlug.type === 'HALL') return 'hall';
  if (accOrSlug.slug === 'room-3' || /room\s*3|mini/i.test(accOrSlug.name)) return 'room-3';
  if (accOrSlug.slug === 'room-2' || accOrSlug.name.toLowerCase().includes('room 2')) return 'room-2';
  return 'room-1';
};

export const getCanonicalBookingPath = (
  accOrSlug: Pick<AccommodationItem, '_id' | 'name' | 'type' | 'slug'> | string,
  filters?: Partial<BookingSearchFilters>
): string => {
  const slug = getCanonicalAccommodationSlug(accOrSlug);
  const qs = filters ? buildFilterQueryString(filters) : '';
  return `/book/${slug}${qs}`;
};

/**
 * Resolves a route parameter (/book/:id or /rooms/:id) across canonical slugs
 * ('room-1', 'room-2', 'room-3', 'hall'), legacy aliases ('room1', 'room2', 'room3', 'mini', etc.),
 * and live MongoDB 24-hex ObjectIds.
 */
export const resolveAccommodationByParam = (
  accommodations: AccommodationItem[],
  param?: string
): AccommodationItem | null => {
  if (!accommodations || accommodations.length === 0) return null;
  if (!param) return null;

  const lower = decodeURIComponent(param).toLowerCase().trim();

  // Exact ObjectId or static ID match first
  const exactId = accommodations.find(a => a._id.toLowerCase() === lower || a.slug === lower);
  if (exactId) return exactId;

  if (lower.includes('hall')) {
    return accommodations.find(a => a.type === 'HALL') || null;
  }
  if (
    lower === 'room3' ||
    lower === 'room-3' ||
    lower === 'room-3-mini' ||
    lower === 'room 3' ||
    lower === 'mini' ||
    lower.includes('room-3') ||
    lower.includes('room 3') ||
    lower.includes('mini')
  ) {
    return accommodations.find(a => /room\s*3|mini/i.test(a.name) || a.slug === 'room-3') || null;
  }
  if (lower === 'room1' || lower === 'room-1' || lower === 'room 1' || lower.includes('room-1') || lower.includes('room 1')) {
    return accommodations.find(a => a.name.toLowerCase().includes('room 1') || a.slug === 'room-1') || null;
  }
  if (lower === 'room2' || lower === 'room-2' || lower === 'room 2' || lower.includes('room-2') || lower.includes('room 2')) {
    return accommodations.find(a => a.name.toLowerCase().includes('room 2') || a.slug === 'room-2') || null;
  }

  return null;
};
