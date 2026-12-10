/**
 * Asia/Kolkata DateTime and Slot Utilities for Frontend Vadapalli Accommodation
 * Ensures accurate date/time rendering and dynamic slot calculations.
 */

export const TIMEZONE = 'Asia/Kolkata';

/**
 * Returns today's date string in Asia/Kolkata formatted as YYYY-MM-DD.
 */
export const getKolkataTodayString = (date: Date = new Date()): string => {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
};

/**
 * Returns the current time parts (hours 0-23, minutes 0-59, totalMinutes) in Asia/Kolkata.
 */
export const getKolkataTimeParts = (date: Date = new Date()): { hours: number; minutes: number; totalMinutes: number } => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIMEZONE,
    hour: 'numeric',
    minute: 'numeric',
    hour12: false
  }).formatToParts(date);

  const hours = parseInt(parts.find(p => p.type === 'hour')?.value || '0', 10);
  const minutes = parseInt(parts.find(p => p.type === 'minute')?.value || '0', 10);
  return { hours, minutes, totalMinutes: hours * 60 + minutes };
};

export interface TimeSlot {
  time: string; // "HH:mm"
  label: string; // "hh:mm A" (e.g. "12:00 AM", "01:30 PM")
  totalMinutes: number;
}

/**
 * Generates all 48 30-minute time slots for a day starting from 12:00 AM to 11:30 PM.
 */
export const generateAllTimeSlots = (): TimeSlot[] => {
  const slots: TimeSlot[] = [];
  for (let h = 0; h < 24; h++) {
    for (let m = 0; m < 60; m += 30) {
      const time = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      const period = h < 12 ? 'AM' : 'PM';
      const displayH = h % 12 === 0 ? 12 : h % 12;
      const label = `${String(displayH).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
      slots.push({
        time,
        label,
        totalMinutes: h * 60 + m
      });
    }
  }
  return slots;
};

/**
 * Returns available time slots for a given date in Asia/Kolkata.
 * - For today: begins at 12:00 AM, hiding/disabling slots that have already passed.
 * - For future dates: displays all slots beginning at 12:00 AM through 11:30 PM.
 * - For past dates: empty array.
 */
export const getAvailableTimeSlots = (selectedDate: string, now: Date = new Date()): TimeSlot[] => {
  const today = getKolkataTodayString(now);
  const allSlots = generateAllTimeSlots();

  if (selectedDate < today) {
    return [];
  }

  if (selectedDate > today) {
    return allSlots;
  }

  // Today: show only future time slots
  const { totalMinutes: currentMinutes } = getKolkataTimeParts(now);
  return allSlots.filter(s => s.totalMinutes > currentMinutes);
};

/**
 * Combines date string (YYYY-MM-DD) and time string (HH:mm) into an ISO string with Asia/Kolkata offset (+05:30).
 */
export const toKolkataIsoString = (dateStr: string, timeStr: string): string => {
  return `${dateStr}T${timeStr}:00+05:30`;
};

/**
 * Formats a date into a clean display string, e.g. "20 November 2026"
 */
export const formatKolkataDate = (date: Date | string): string => {
  if (!date) return '';
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: TIMEZONE,
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }).format(d);
};

/**
 * Formats a time into a clean 12-hour display string, e.g. "10:30 AM"
 */
export const formatKolkataTime = (date: Date | string): string => {
  if (!date) return '';
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  }).format(d);
};

/**
 * Converts a 24-hr time string "HH:mm" to 12-hr label "hh:mm A"
 */
export const formatTimeSlotLabel = (timeStr: string): string => {
  if (!timeStr) return '';
  const [hStr, mStr] = timeStr.split(':');
  const h = parseInt(hStr, 10);
  const m = parseInt(mStr, 10);
  if (isNaN(h) || isNaN(m)) return timeStr;
  const period = h < 12 ? 'AM' : 'PM';
  const displayH = h % 12 === 0 ? 12 : h % 12;
  return `${String(displayH).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
};

const CALENDAR_WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday'
] as const;

export const CALENDAR_WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

const CALENDAR_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
] as const;

export const parseIsoDateParts = (
  dateStr: string
): { year: number; month: number; day: number } | null => {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [yStr, mStr, dStr] = dateStr.split('-');
  const year = parseInt(yStr, 10);
  const month = parseInt(mStr, 10) - 1;
  const day = parseInt(dStr, 10);
  if (isNaN(year) || isNaN(month) || isNaN(day) || month < 0 || month > 11 || day < 1) {
    return null;
  }
  const daysInThisMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  if (day > daysInThisMonth) return null;
  return { year, month, day };
};

/**
 * Formats a YYYY-MM-DD date string deterministically as "Saturday, 12 December".
 */
export const formatCalendarDateSummary = (dateStr: string): string => {
  const parts = parseIsoDateParts(dateStr);
  if (!parts) return '';
  const dow = new Date(Date.UTC(parts.year, parts.month, parts.day)).getUTCDay();
  return `${CALENDAR_WEEKDAYS[dow]}, ${parts.day} ${CALENDAR_MONTHS[parts.month]}`;
};

/**
 * Formats a YYYY-MM-DD date string deterministically as "Saturday, 12 December 2026".
 */
export const formatCalendarFullDate = (dateStr: string): string => {
  const parts = parseIsoDateParts(dateStr);
  if (!parts) return '';
  const dow = new Date(Date.UTC(parts.year, parts.month, parts.day)).getUTCDay();
  return `${CALENDAR_WEEKDAYS[dow]}, ${parts.day} ${CALENDAR_MONTHS[parts.month]} ${parts.year}`;
};

export interface CalendarDayCell {
  dateStr: string;
  day: number;
  fullLabel: string;
}

export const getMonthGridData = (
  year: number,
  monthIndex: number
): {
  monthYearLabel: string;
  leadingEmptyCells: number;
  days: CalendarDayCell[];
} => {
  const normalized = new Date(Date.UTC(year, monthIndex, 1));
  const y = normalized.getUTCFullYear();
  const m = normalized.getUTCMonth();
  const leadingEmptyCells = normalized.getUTCDay();
  const totalDays = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

  const days: CalendarDayCell[] = [];
  for (let day = 1; day <= totalDays; day++) {
    const dateStr = `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const dow = new Date(Date.UTC(y, m, day)).getUTCDay();
    days.push({
      dateStr,
      day,
      fullLabel: `${CALENDAR_WEEKDAYS[dow]}, ${day} ${CALENDAR_MONTHS[m]} ${y}`
    });
  }

  return {
    monthYearLabel: `${CALENDAR_MONTHS[m]} ${y}`,
    leadingEmptyCells,
    days
  };
};

export const shiftYearMonth = (
  year: number,
  monthIndex: number,
  deltaMonths: number
): { year: number; month: number } => {
  const shifted = new Date(Date.UTC(year, monthIndex + deltaMonths, 1));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth()
  };
};
