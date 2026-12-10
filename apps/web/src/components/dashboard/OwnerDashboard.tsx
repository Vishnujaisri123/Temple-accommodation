import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from '../../context/authContextStore';
import OwnerMfaPanel from './OwnerMfaPanel';
import { downloadBookingPdf } from '../../utils/bookingPdf';
import { API_BASE, resolveMediaUrl } from '../../utils/api';
import {
  mergeLiveAccommodations,
  getUnitPhotoSet,
  resolveUnitSlug,
  type AccommodationItem
} from '../../data/accommodations';
import {
  getKolkataTodayString,
  formatKolkataDate,
  formatKolkataTime,
  TIMEZONE
} from '../../utils/dateTime';
import './OwnerDashboard.css';

type DashboardSection =
  | 'overview'
  | 'bookings'
  | 'payments'
  | 'rooms'
  | 'calendar'
  | 'settings';

type PaymentQueueFilter =
  | 'ALL'
  | 'PENDING'
  | 'AWAITING_CONFIRMATION'
  | 'VERIFIED'
  | 'FAILED_REJECTED'
  | 'RECONCILIATION';

interface BookingRecord {
  _id: string;
  bookingId: string;
  customerName: string;
  phone: string;
  address: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  childrenAges?: number[];
  accommodationType: 'PRIVATE_ROOM' | 'HALL';
  accommodationId?:
    | string
    | {
        _id?: string;
        name?: string;
        slug?: string;
        type?: string;
        description?: string;
        pricePerDay?: number;
      };
  bedIds?: Array<string | { _id?: string; bedNumber?: number; pricePerDay?: number }>;
  baseAmount: number;
  gstAmount: number;
  totalAmount: number;
  expectedAmountPaise?: number;
  holdExpiresAt?: string;
  paymentStatus: 'PENDING' | 'SUBMITTED' | 'VERIFIED' | 'REJECTED' | 'FAILED';
  paymentProvider?: string;
  paymentReference?: string;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  paymentSubmittedAt?: string;
  paymentVerifiedAt?: string;
  confirmedAt?: string;
  verificationToken?: string;
  reconciliationStatus?: string;
  reconciliationNotes?: string;
  bookingStatus:
    | 'PENDING_PAYMENT'
    | 'PAYMENT_SUBMITTED'
    | 'CONFIRMATION_PENDING'
    | 'RECONCILIATION_REQUIRED'
    | 'CONFIRMED'
    | 'COMPLETED'
    | 'REJECTED'
    | 'CANCELLED'
    | 'EXPIRED';
  createdAt: string;
  adminNotes?: string;
}

interface DashboardMetrics {
  totalBookings: number;
  checkIns: number;
  checkOuts: number;
  pendingPayments: number;
  pendingConfirmations: number;
  confirmedBookings: number;
  room1Available: boolean;
  room2Available: boolean;
  room3Available?: boolean;
  hallBedsAvailable: number;
  totalHallBeds: number;
}

interface InventoryData {
  accommodations: AccommodationItem[];
  beds: Array<{
    _id: string;
    bedNumber: number;
    pricePerDay: number;
    active: boolean;
  }>;
}

interface PropertySettingsState {
  propertyName?: string;
  phone?: string;
  whatsapp?: string;
  address?: string;
  mapUrl?: string;
  gstEnabled?: boolean;
  gstPercent?: number;
  upiId?: string;
  upiName?: string;
}

interface FetchErrorMap {
  dashboard?: string;
  bookings?: string;
  inventory?: string;
  settings?: string;
}

interface QrVerifyPreviewState {
  loading: boolean;
  valid?: boolean;
  statusLabel?: string;
  message?: string;
}

const SECTION_META: Record<
  DashboardSection,
  { label: string; subtitle: string; icon: string }
> = {
  overview: {
    label: 'Overview',
    subtitle: 'Live VDR arrivals, departures, holds & room occupancy in Asia/Kolkata',
    icon: '◈'
  },
  bookings: {
    label: 'Bookings',
    subtitle: 'Search reservations, filter by date range, room/bed & status',
    icon: '☰'
  },
  payments: {
    label: 'Payments',
    subtitle: 'Captured Razorpay/UTR verification, reconciliation & verified INR ledger',
    icon: '₹'
  },
  rooms: {
    label: 'Rooms & Photos',
    subtitle: 'Manage Room 1, Room 2, Room 3 (Mini), Hall Beds 1–5, amenities & cover photos',
    icon: '⌂'
  },
  calendar: {
    label: 'Stay Calendar',
    subtitle: 'Daily arrivals, departures & occupied spans in Asia/Kolkata (IST)',
    icon: '◫'
  },
  settings: {
    label: 'Settings',
    subtitle: 'Property contact directory, GST/UPI configuration, password & MFA',
    icon: '⚙'
  }
};

const formatInr = (amount: number): string =>
  `₹${Math.round(Number(amount) || 0).toLocaleString('en-IN')}`;

const formatKolkataDateTime = (iso?: string): string => {
  if (!iso) return 'N/A';
  const d = formatKolkataDate(iso);
  const t = formatKolkataTime(iso);
  if (!d) return 'N/A';
  return `${d}, ${t} IST`;
};

const formatShortKolkataDay = (dateStr: string): string => {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d, 6, 30, 0));
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: TIMEZONE,
    day: '2-digit',
    month: 'short'
  }).format(dt);
};

const addDaysToDateStr = (dateStr: string, deltaDays: number): string => {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 6, 30, 0));
  return getKolkataTodayString(dt);
};

const getBookingUnitKey = (b: BookingRecord): 'ROOM_1' | 'ROOM_2' | 'ROOM_3' | 'HALL' => {
  if (b.accommodationType === 'HALL') return 'HALL';
  const acc = b.accommodationId;
  if (acc && typeof acc === 'object') {
    const slug = resolveUnitSlug({
      _id: acc._id || '',
      name: acc.name || '',
      type: (acc.type as 'PRIVATE_ROOM' | 'HALL') || 'PRIVATE_ROOM',
      slug: acc.slug as AccommodationItem['slug']
    });
    if (slug === 'room-1') return 'ROOM_1';
    if (slug === 'room-2') return 'ROOM_2';
    if (slug === 'room-3') return 'ROOM_3';
  }
  return 'ROOM_1';
};

const isRoom1Booking = (b: BookingRecord): boolean =>
  b.accommodationType === 'PRIVATE_ROOM' && getBookingUnitKey(b) === 'ROOM_1';

const isRoom2Booking = (b: BookingRecord): boolean =>
  b.accommodationType === 'PRIVATE_ROOM' && getBookingUnitKey(b) === 'ROOM_2';

const isRoom3Booking = (b: BookingRecord): boolean =>
  b.accommodationType === 'PRIVATE_ROOM' && getBookingUnitKey(b) === 'ROOM_3';

const hasBedNumber = (b: BookingRecord, bedNum: number): boolean => {
  if (b.accommodationType !== 'HALL' || !Array.isArray(b.bedIds)) return false;
  return b.bedIds.some((bed) => {
    if (typeof bed === 'object' && bed !== null && 'bedNumber' in bed) {
      return bed.bedNumber === bedNum;
    }
    if (typeof bed === 'string' && bed.startsWith('bed-')) {
      return bed === `bed-${bedNum}`;
    }
    return false;
  });
};

const getBookingRoomDetails = (
  b: BookingRecord | null | undefined
): { roomLabel: string; isHall: boolean } => {
  if (!b) return { roomLabel: 'N/A', isHall: false };
  const acc = b.accommodationId;
  const accName = acc && typeof acc === 'object' ? acc.name : null;
  const isHall =
    b.accommodationType === 'HALL' ||
    (acc && typeof acc === 'object' && acc.type === 'HALL');

  if (isHall) {
    if (Array.isArray(b.bedIds) && b.bedIds.length > 0) {
      const beds = b.bedIds
        .map((bed) => {
          if (typeof bed === 'object' && bed !== null && 'bedNumber' in bed) {
            return `Bed #${bed.bedNumber}`;
          }
          if (typeof bed === 'string' && bed.startsWith('bed-')) {
            return `Bed #${bed.replace('bed-', '')}`;
          }
          return 'Bed';
        })
        .join(', ');
      return { roomLabel: `Devotee Hall (${beds})`, isHall: true };
    }
    return { roomLabel: 'Devotee Hall (Bed Booking)', isHall: true };
  }

  return {
    roomLabel: accName || 'Private Room',
    isHall: false
  };
};

const getPaymentStateLabel = (b: BookingRecord): { label: string; tone: string } => {
  if (b.bookingStatus === 'RECONCILIATION_REQUIRED') {
    return { label: 'Reconciliation Required (Late Payment)', tone: 'vdr-pill-held' };
  }
  if (b.paymentStatus === 'VERIFIED' && b.bookingStatus === 'CONFIRMATION_PENDING') {
    return { label: 'Paid — Awaiting Owner Confirmation', tone: 'vdr-pill-info' };
  }
  if (b.paymentStatus === 'VERIFIED') {
    return { label: 'Payment Verified', tone: 'vdr-pill-available' };
  }
  if (b.paymentStatus === 'SUBMITTED' || b.bookingStatus === 'PAYMENT_SUBMITTED') {
    return { label: 'Payment Submitted', tone: 'vdr-pill-held' };
  }
  if (b.paymentStatus === 'FAILED' || b.paymentStatus === 'REJECTED') {
    return { label: `Payment ${b.paymentStatus}`, tone: 'vdr-pill-inactive' };
  }
  return { label: 'Payment Pending', tone: 'vdr-pill-held' };
};

const getBookingStatusPill = (status: BookingRecord['bookingStatus']): string => {
  if (status === 'CONFIRMED' || status === 'COMPLETED') return 'vdr-pill-available';
  if (
    status === 'CONFIRMATION_PENDING' ||
    status === 'PAYMENT_SUBMITTED'
  ) {
    return 'vdr-pill-info';
  }
  if (status === 'PENDING_PAYMENT' || status === 'RECONCILIATION_REQUIRED') {
    return 'vdr-pill-held';
  }
  if (status === 'REJECTED' || status === 'CANCELLED') return 'vdr-pill-occupied';
  return 'vdr-pill-inactive';
};

const fileToValidatedImagePayload = async (
  file: File
): Promise<{
  filename: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  dataBase64: string;
}> => {
  const allowedMimes = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const readAsDataUrl = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read selected image file.'));
      reader.readAsDataURL(blob);
    });

  if (allowedMimes.has(file.type) && file.size <= 1.8 * 1024 * 1024) {
    const dataUrl = await readAsDataUrl(file);
    const commaIdx = dataUrl.indexOf(',');
    return {
      filename: file.name || 'room-photo.webp',
      mimeType: file.type as 'image/jpeg' | 'image/png' | 'image/webp',
      dataBase64: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl
    };
  }

  const dataUrl = await readAsDataUrl(file);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Selected file could not be decoded as an image.'));
    el.src = dataUrl;
  });

  const maxW = 1400;
  const scale = img.width > maxW ? maxW / img.width : 1;
  const targetW = Math.max(1, Math.round(img.width * scale));
  const targetH = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable for image compression.');
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const webpDataUrl = canvas.toDataURL('image/webp', 0.86);
  const commaIdx = webpDataUrl.indexOf(',');
  return {
    filename: `${(file.name || 'room').replace(/\.[^.]+$/, '')}.webp`,
    mimeType: 'image/webp',
    dataBase64: commaIdx >= 0 ? webpDataUrl.slice(commaIdx + 1) : webpDataUrl
  };
};

const OwnerDashboard: React.FC = () => {
  const { token, owner, logout, setIsDashboardActive, resendVerification } = useAuth();
  const [activeTab, setActiveTab] = useState<DashboardSection>('overview');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  // Core Data & Error States
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [inventory, setInventory] = useState<InventoryData | null>(null);
  const [settings, setSettings] = useState<PropertySettingsState | null>(null);
  const [initialUpiSnapshot, setInitialUpiSnapshot] = useState<{ upiId: string; upiName: string }>({
    upiId: '',
    upiName: ''
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [fetchErrors, setFetchErrors] = useState<FetchErrorMap>({});
  const [resendingVerification, setResendingVerification] = useState(false);
  const [verificationNotice, setVerificationNotice] = useState('');

  // Bookings Filters
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [roomFilter, setRoomFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [bookingFromDate, setBookingFromDate] = useState<string>('');
  const [bookingToDate, setBookingToDate] = useState<string>('');

  // Payments Filters & Date Range
  const [paymentFilter, setPaymentFilter] = useState<PaymentQueueFilter>('ALL');
  const [paymentRangePreset, setPaymentRangePreset] = useState<'7D' | '30D' | 'ALL' | 'CUSTOM'>('30D');
  const [paymentFromDate, setPaymentFromDate] = useState<string>('');
  const [paymentToDate, setPaymentToDate] = useState<string>('');

  // Stay Calendar State (Asia/Kolkata)
  const todayIst = useMemo(() => getKolkataTodayString(), []);
  const [calendarMonth, setCalendarMonth] = useState<{ year: number; month: number }>(() => {
    const [y, m] = getKolkataTodayString().split('-').map(Number);
    return { year: y, month: m - 1 };
  });
  const [selectedCalDate, setSelectedCalDate] = useState<string>(() => getKolkataTodayString());
  const [calendarUnitFilter, setCalendarUnitFilter] = useState<string>('ALL');

  // Booking Details Modal + QR Check + PDF
  const [selectedBooking, setSelectedBooking] = useState<BookingRecord | null>(null);
  const [downloadingBookingPdf, setDownloadingBookingPdf] = useState(false);
  const [qrCheckState, setQrCheckState] = useState<QrVerifyPreviewState | null>(null);

  // Settings & Password State
  const [settingsStepUpPassword, setSettingsStepUpPassword] = useState('');
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsStatusMsg, setSettingsStatusMsg] = useState('');
  const [settingsStatusErr, setSettingsStatusErr] = useState('');
  const [currentPasswordInput, setCurrentPasswordInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmNewPasswordInput, setConfirmNewPasswordInput] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordStatusMsg, setPasswordStatusMsg] = useState('');
  const [passwordStatusErr, setPasswordStatusErr] = useState('');

  // Room & Photo Editor state
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [editDescription, setEditDescription] = useState('');
  const [editAmenities, setEditAmenities] = useState<string[]>([]);
  const [newAmenityInput, setNewAmenityInput] = useState('');
  const [editCoverImage, setEditCoverImage] = useState('');
  const [editImages, setEditImages] = useState<string[]>([]);
  const [roomSaving, setRoomSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [roomEditorMsg, setRoomEditorMsg] = useState('');
  const [roomEditorErr, setRoomEditorErr] = useState('');

  const authHeaders = useCallback(
    (): Record<string, string> => ({
      'Content-Type': 'application/json',
      ...(token && token !== 'cookie-session' ? { Authorization: `Bearer ${token}` } : {})
    }),
    [token]
  );

  const fetchDashboardData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    const nextErrors: FetchErrorMap = {};
    try {
      const headers = authHeaders();
      const [metricsRes, bookingsRes, invRes, settingsRes] = await Promise.all([
        fetch(`${API_BASE}/admin/dashboard`, { headers, credentials: 'include' }).catch(() => null),
        fetch(`${API_BASE}/admin/bookings`, { headers, credentials: 'include' }).catch(() => null),
        fetch(`${API_BASE}/admin/inventory`, { headers, credentials: 'include' }).catch(() => null),
        fetch(`${API_BASE}/admin/settings`, { headers, credentials: 'include' }).catch(() => null)
      ]);

      const safeParse = async (res: Response | null) => {
        if (!res) return null;
        try {
          return await res.json();
        } catch {
          return null;
        }
      };

      const [metricsData, bookingsData, invData, settingsData] = await Promise.all([
        safeParse(metricsRes),
        safeParse(bookingsRes),
        safeParse(invRes),
        safeParse(settingsRes)
      ]);

      if (metricsRes?.ok && metricsData?.success) {
        setMetrics(metricsData.data);
      } else {
        setMetrics(null);
        nextErrors.dashboard = metricsData?.message || 'Unable to load dashboard summary metrics.';
      }

      if (bookingsRes?.ok && bookingsData?.success && Array.isArray(bookingsData.data)) {
        setBookings(bookingsData.data);
      } else {
        nextErrors.bookings = bookingsData?.message || 'Unable to load bookings from server.';
      }

      if (invRes?.ok && invData?.success && invData.data && Array.isArray(invData.data.accommodations)) {
        setInventory({
          accommodations: mergeLiveAccommodations(
            invData.data.accommodations as AccommodationItem[]
          ),
          beds: Array.isArray(invData.data.beds) ? invData.data.beds : []
        });
      } else {
        setInventory(null);
        nextErrors.inventory =
          invData?.message || 'Unable to verify room & bed inventory from backend.';
      }

      if (settingsRes?.ok && settingsData?.success && settingsData.data) {
        const raw = settingsData.data;
        setSettings({
          propertyName: raw.propertyName || '',
          phone: raw.phone || '',
          whatsapp: raw.whatsapp || '',
          address: raw.address || '',
          mapUrl: raw.mapUrl || '',
          gstEnabled: Boolean(raw.gstEnabled),
          gstPercent: Number(raw.gstPercent ?? 12),
          upiId: raw.upiId || '',
          upiName: raw.upiName || ''
        });
        setInitialUpiSnapshot({
          upiId: raw.upiId || '',
          upiName: raw.upiName || ''
        });
      } else {
        nextErrors.settings = settingsData?.message || 'Unable to load property settings.';
      }
    } catch {
      nextErrors.dashboard = 'Network error while connecting to VDR backend.';
      nextErrors.inventory = 'Unable to verify live room & bed inventory.';
      setInventory(null);
    } finally {
      setFetchErrors(nextErrors);
      setLoading(false);
    }
  }, [token, authHeaders]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchDashboardData();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [fetchDashboardData]);

  // Close drawer or modal cleanly on Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedBooking) setSelectedBooking(null);
        else if (mobileDrawerOpen) setMobileDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedBooking, mobileDrawerOpen]);

  // Booking Mutation Actions
  const handleConfirm = async (id: string) => {
    if (!confirm('Confirm this booking? This locks the room or selected beds for the guest.')) return;
    try {
      const res = await fetch(`${API_BASE}/admin/bookings/${id}/confirm`, {
        method: 'PATCH',
        headers: authHeaders(),
        credentials: 'include'
      });
      const data = await res.json();
      if (data.success) {
        alert(data.message);
        await fetchDashboardData();
      } else {
        alert('Confirmation failed: ' + data.message);
      }
    } catch {
      alert('Error confirming booking.');
    }
  };

  const handleVerifyPayment = async (id: string) => {
    const utr = prompt('Enter or verify Payment UTR / Transaction Reference:');
    if (utr === null) return;
    try {
      const res = await fetch(`${API_BASE}/admin/bookings/${id}/verify-payment`, {
        method: 'PATCH',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify({ utrReference: utr.trim() })
      });
      const data = await res.json();
      if (data.success) {
        alert('Payment verified! Booking stays separate as "Paid — Awaiting Owner Confirmation".');
        await fetchDashboardData();
      } else {
        alert('Verification failed: ' + data.message);
      }
    } catch {
      alert('Error verifying payment.');
    }
  };

  const handleReject = async (id: string) => {
    const reason = prompt('Enter reason for rejecting this booking (optional):');
    if (reason === null) return;
    try {
      const res = await fetch(`${API_BASE}/admin/bookings/${id}/reject`, {
        method: 'PATCH',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify({ reason: reason.trim() })
      });
      const data = await res.json();
      if (data.success) {
        alert('Booking marked as rejected.');
        await fetchDashboardData();
      } else {
        alert('Failed to reject: ' + data.message);
      }
    } catch {
      alert('Error rejecting booking.');
    }
  };

  const handleReconcile = async (
    id: string,
    resolution: 'RESOLVED_REASSIGNED' | 'RESOLVED_REFUND_NEEDED'
  ) => {
    const notes = prompt(
      resolution === 'RESOLVED_REASSIGNED'
        ? 'Enter reconciliation note (e.g. Reassigned to available Room/Bed):'
        : 'Enter refund reconciliation note (e.g. Initiated refund via Razorpay Dashboard):'
    );
    if (notes === null) return;
    try {
      const res = await fetch(`${API_BASE}/admin/bookings/${id}/reconcile`, {
        method: 'PATCH',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify({ resolution, notes: notes.trim() })
      });
      const data = await res.json();
      if (data.success) {
        alert(data.message || 'Reconciliation updated.');
        await fetchDashboardData();
      } else {
        alert('Reconciliation failed: ' + data.message);
      }
    } catch {
      alert('Error reconciling booking.');
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Permanently delete this booking record? This cannot be undone.')) return;
    try {
      const res = await fetch(`${API_BASE}/admin/bookings/${id}`, {
        method: 'DELETE',
        headers: authHeaders(),
        credentials: 'include'
      });
      const data = await res.json();
      if (data.success) {
        alert('Booking deleted.');
        if (selectedBooking?._id === id) setSelectedBooking(null);
        await fetchDashboardData();
      } else {
        alert('Delete failed: ' + data.message);
      }
    } catch {
      alert('Error deleting booking.');
    }
  };

  const handleToggleInventory = async (type: 'accommodation' | 'bed', id: string) => {
    try {
      const res = await fetch(`${API_BASE}/admin/inventory/toggle`, {
        method: 'PATCH',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify({ type, id })
      });
      const data = await res.json();
      if (data.success) {
        await fetchDashboardData();
      } else {
        alert('Update failed: ' + data.message);
      }
    } catch {
      alert('Error toggling inventory status.');
    }
  };

  // Room & Photo Editor handlers
  const openRoomEditor = (acc: AccommodationItem) => {
    setEditingRoomId(acc._id);
    setEditDescription(acc.description || '');
    setEditAmenities(Array.isArray(acc.amenities) ? [...acc.amenities] : []);
    setNewAmenityInput('');
    const currentGallery = Array.from(
      new Set([...(acc.coverImage ? [acc.coverImage] : []), ...(acc.images || [])].filter(Boolean))
    );
    setEditImages(currentGallery);
    setEditCoverImage(acc.coverImage || currentGallery[0] || '');
    setRoomEditorMsg('');
    setRoomEditorErr('');
  };

  const uploadSingleRoomPhoto = async (file: File): Promise<string> => {
    const payload = await fileToValidatedImagePayload(file);
    const res = await fetch(`${API_BASE}/admin/uploads/room-image`, {
      method: 'POST',
      headers: authHeaders(),
      credentials: 'include',
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok || !data.success || !data.data?.url) {
      throw new Error(data.message || 'Image upload failed.');
    }
    return String(data.data.url);
  };

  const handleAddRoomPhoto = async (file: File | undefined) => {
    if (!file) return;
    setUploadingPhoto(true);
    setRoomEditorErr('');
    setRoomEditorMsg('');
    try {
      const url = await uploadSingleRoomPhoto(file);
      setEditImages((prev) => Array.from(new Set([...prev, url])));
      if (!editCoverImage) setEditCoverImage(url);
      setRoomEditorMsg('Photo uploaded. Click "Save Room Details & Photos" to publish changes.');
    } catch (err: unknown) {
      setRoomEditorErr(err instanceof Error ? err.message : 'Unable to upload photo.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleReplaceRoomPhoto = async (targetIdx: number, file: File | undefined) => {
    if (!file) return;
    setUploadingPhoto(true);
    setRoomEditorErr('');
    setRoomEditorMsg('');
    try {
      const oldUrl = editImages[targetIdx];
      const newUrl = await uploadSingleRoomPhoto(file);
      setEditImages((prev) => prev.map((item, idx) => (idx === targetIdx ? newUrl : item)));
      if (editCoverImage === oldUrl || !editCoverImage) {
        setEditCoverImage(newUrl);
      }
      setRoomEditorMsg('Photo replaced. Click "Save Room Details & Photos" to publish changes.');
    } catch (err: unknown) {
      setRoomEditorErr(err instanceof Error ? err.message : 'Unable to replace photo.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSaveRoomEditor = async (accId: string) => {
    setRoomSaving(true);
    setRoomEditorErr('');
    setRoomEditorMsg('');
    try {
      const finalCover = editCoverImage || editImages[0] || '';
      const finalImages = Array.from(
        new Set([...(finalCover ? [finalCover] : []), ...editImages].filter(Boolean))
      );

      const res = await fetch(`${API_BASE}/admin/accommodations/${accId}`, {
        method: 'PUT',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          description: editDescription.trim(),
          amenities: editAmenities.map((a) => a.trim()).filter(Boolean),
          coverImage: finalCover,
          images: finalImages
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to save room details and photos.');
      }
      setRoomEditorMsg(data.message || 'Room details and photos updated live.');
      await fetchDashboardData();
    } catch (err: unknown) {
      setRoomEditorErr(err instanceof Error ? err.message : 'Unable to save room details.');
    } finally {
      setRoomSaving(false);
    }
  };

  // Strict Settings Save (only whitelisted SettingsUpdateSchema keys)
  const isUpiModified =
    settings !== null &&
    ((settings.upiId || '') !== initialUpiSnapshot.upiId ||
      (settings.upiName || '') !== initialUpiSnapshot.upiName);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSettingsSaving(true);
    setSettingsStatusErr('');
    setSettingsStatusMsg('');

    try {
      const cleanPayload: Record<string, unknown> = {};
      if (settings.propertyName?.trim()) cleanPayload.propertyName = settings.propertyName.trim();
      if (settings.phone?.trim()) cleanPayload.phone = settings.phone.trim();
      if (settings.whatsapp?.trim()) cleanPayload.whatsapp = settings.whatsapp.trim();
      if (settings.address?.trim()) cleanPayload.address = settings.address.trim();
      if (settings.mapUrl?.trim()) cleanPayload.mapUrl = settings.mapUrl.trim();
      cleanPayload.gstEnabled = Boolean(settings.gstEnabled);
      if (settings.gstPercent !== undefined) cleanPayload.gstPercent = Number(settings.gstPercent);
      if (settings.upiId?.trim()) cleanPayload.upiId = settings.upiId.trim();
      if (settings.upiName?.trim()) cleanPayload.upiName = settings.upiName.trim();
      if (isUpiModified && settingsStepUpPassword) {
        cleanPayload.currentPassword = settingsStepUpPassword;
      }

      const res = await fetch(`${API_BASE}/admin/settings`, {
        method: 'PUT',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify(cleanPayload)
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setSettingsStatusErr(data.message || 'Failed to update property settings.');
        return;
      }
      setSettingsStepUpPassword('');
      setSettingsStatusMsg('Property settings updated successfully.');
      await fetchDashboardData();
    } catch {
      setSettingsStatusErr('Network error while saving settings.');
    } finally {
      setSettingsSaving(false);
    }
  };

  // Real-time Unit Occupancy Resolver (distinguishes OCCUPIED, HELD, AVAILABLE, INACTIVE)
  const getUnitOccupancyState = useCallback(
    (
      unitKey: 'ROOM_1' | 'ROOM_2' | 'ROOM_3' | `BED_${number}`,
      isActive: boolean
    ): {
      state: 'OCCUPIED' | 'HELD' | 'AVAILABLE' | 'INACTIVE';
      booking: BookingRecord | null;
      upcoming: BookingRecord | null;
      holdReason?: string;
    } => {
      if (!isActive) {
        return { state: 'INACTIVE', booking: null, upcoming: null };
      }
      const now = new Date();
      const matchesUnit = (b: BookingRecord) => {
        if (unitKey === 'ROOM_1') return isRoom1Booking(b);
        if (unitKey === 'ROOM_2') return isRoom2Booking(b);
        if (unitKey === 'ROOM_3') return isRoom3Booking(b);
        const num = Number(unitKey.replace('BED_', ''));
        return hasBedNumber(b, num);
      };

      const activeConfirmed = bookings.find(
        (b) =>
          matchesUnit(b) &&
          b.bookingStatus === 'CONFIRMED' &&
          new Date(b.checkIn) <= now &&
          new Date(b.checkOut) >= now
      );
      if (activeConfirmed) {
        return { state: 'OCCUPIED', booking: activeConfirmed, upcoming: null };
      }

      const activeHold = bookings.find((b) => {
        if (!matchesUnit(b)) return false;
        if (new Date(b.checkOut) < now) return false;
        if (['PAYMENT_SUBMITTED', 'CONFIRMATION_PENDING', 'RECONCILIATION_REQUIRED'].includes(b.bookingStatus)) {
          return true;
        }
        if (b.bookingStatus === 'PENDING_PAYMENT') {
          return !b.holdExpiresAt || new Date(b.holdExpiresAt) > now;
        }
        return false;
      });
      if (activeHold) {
        const holdReason =
          activeHold.bookingStatus === 'CONFIRMATION_PENDING'
            ? 'Paid — Awaiting Confirmation'
            : activeHold.bookingStatus === 'RECONCILIATION_REQUIRED'
              ? 'Reconciliation Hold'
              : activeHold.bookingStatus === 'PAYMENT_SUBMITTED'
                ? 'Payment Verification Pending'
                : 'Temporary Checkout Hold';
        return { state: 'HELD', booking: activeHold, upcoming: null, holdReason };
      }

      const nextUpcoming = bookings
        .filter((b) => matchesUnit(b) && b.bookingStatus === 'CONFIRMED' && new Date(b.checkIn) > now)
        .sort((a, b) => new Date(a.checkIn).getTime() - new Date(b.checkIn).getTime())[0] || null;

      return { state: 'AVAILABLE', booking: null, upcoming: nextUpcoming };
    },
    [bookings]
  );

  // Actionable Overview KPI Counts (strictly computed in Asia/Kolkata when bookings are loaded)
  const overviewKpis = useMemo(() => {
    const activeNonRejected = bookings.filter(
      (b) => !['REJECTED', 'CANCELLED', 'EXPIRED'].includes(b.bookingStatus)
    );
    const checkInsTodayCount = activeNonRejected.filter(
      (b) => getKolkataTodayString(new Date(b.checkIn)) === todayIst
    ).length;
    const checkOutsTodayCount = activeNonRejected.filter(
      (b) => getKolkataTodayString(new Date(b.checkOut)) === todayIst
    ).length;
    const pendingPaymentsCount = bookings.filter((b) =>
      ['PENDING_PAYMENT', 'PAYMENT_SUBMITTED', 'RECONCILIATION_REQUIRED'].includes(b.bookingStatus)
    ).length;
    const awaitingConfirmCount = bookings.filter(
      (b) =>
        b.bookingStatus === 'CONFIRMATION_PENDING' ||
        (b.paymentStatus === 'VERIFIED' &&
          !['CONFIRMED', 'COMPLETED', 'REJECTED', 'CANCELLED', 'RECONCILIATION_REQUIRED'].includes(
            b.bookingStatus
          ))
    ).length;

    return {
      checkInsToday: fetchErrors.bookings && metrics ? metrics.checkIns : checkInsTodayCount,
      checkOutsToday: fetchErrors.bookings && metrics ? metrics.checkOuts : checkOutsTodayCount,
      pendingPayments: fetchErrors.bookings && metrics ? metrics.pendingPayments : pendingPaymentsCount,
      awaitingConfirmation:
        fetchErrors.bookings && metrics ? metrics.pendingConfirmations : awaitingConfirmCount
    };
  }, [bookings, todayIst, fetchErrors.bookings, metrics]);

  // Upcoming Arrivals (Today & next 7 days in IST)
  const upcomingArrivals = useMemo(() => {
    const weekEnd = addDaysToDateStr(todayIst, 7);
    return bookings
      .filter((b) => {
        if (!['CONFIRMED', 'CONFIRMATION_PENDING', 'PAYMENT_SUBMITTED'].includes(b.bookingStatus)) {
          return false;
        }
        const inIst = getKolkataTodayString(new Date(b.checkIn));
        return inIst >= todayIst && inIst <= weekEnd;
      })
      .sort((a, b) => new Date(a.checkIn).getTime() - new Date(b.checkIn).getTime())
      .slice(0, 6);
  }, [bookings, todayIst]);

  // Filtered Bookings list (search + unit + status + IST date range)
  const filteredBookings = useMemo(() => {
    return bookings.filter((b) => {
      let matchesStatus = true;
      if (statusFilter === 'TODAY_CHECKINS') {
        matchesStatus =
          !['REJECTED', 'CANCELLED', 'EXPIRED'].includes(b.bookingStatus) &&
          getKolkataTodayString(new Date(b.checkIn)) === todayIst;
      } else if (statusFilter === 'TODAY_CHECKOUTS') {
        matchesStatus =
          !['REJECTED', 'CANCELLED', 'EXPIRED'].includes(b.bookingStatus) &&
          getKolkataTodayString(new Date(b.checkOut)) === todayIst;
      } else if (statusFilter !== 'ALL') {
        matchesStatus = b.bookingStatus === statusFilter;
      }

      let matchesRoom = true;
      if (roomFilter === 'ROOM_1') matchesRoom = isRoom1Booking(b);
      else if (roomFilter === 'ROOM_2') matchesRoom = isRoom2Booking(b);
      else if (roomFilter === 'ROOM_3') matchesRoom = isRoom3Booking(b);
      else if (roomFilter === 'HALL_ALL') matchesRoom = b.accommodationType === 'HALL';
      else if (roomFilter.startsWith('BED_')) {
        matchesRoom = hasBedNumber(b, Number(roomFilter.replace('BED_', '')));
      }

      let matchesDates = true;
      if (bookingFromDate || bookingToDate) {
        const inIst = getKolkataTodayString(new Date(b.checkIn));
        const outIst = getKolkataTodayString(new Date(b.checkOut));
        if (bookingFromDate && outIst < bookingFromDate) matchesDates = false;
        if (bookingToDate && inIst > bookingToDate) matchesDates = false;
      }

      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        b.customerName.toLowerCase().includes(q) ||
        b.phone.includes(q) ||
        b.bookingId.toLowerCase().includes(q) ||
        (b.paymentReference && b.paymentReference.toLowerCase().includes(q)) ||
        (b.razorpayPaymentId && b.razorpayPaymentId.toLowerCase().includes(q));

      return matchesStatus && matchesRoom && matchesDates && matchesSearch;
    });
  }, [bookings, statusFilter, roomFilter, bookingFromDate, bookingToDate, searchQuery, todayIst]);

  // Payments Queue & Verified INR Revenue / Activity Chart Data
  const paymentWindowBounds = useMemo(() => {
    if (paymentRangePreset === 'CUSTOM') {
      return { from: paymentFromDate, to: paymentToDate };
    }
    if (paymentRangePreset === '7D') {
      return { from: addDaysToDateStr(todayIst, -6), to: todayIst };
    }
    if (paymentRangePreset === '30D') {
      return { from: addDaysToDateStr(todayIst, -29), to: todayIst };
    }
    return { from: '', to: '' };
  }, [paymentRangePreset, paymentFromDate, paymentToDate, todayIst]);

  const paymentAnalytics = useMemo(() => {
    const inRange = bookings.filter((b) => {
      const eventIso = b.paymentVerifiedAt || b.confirmedAt || b.createdAt;
      const eventIst = getKolkataTodayString(new Date(eventIso));
      if (paymentWindowBounds.from && eventIst < paymentWindowBounds.from) return false;
      if (paymentWindowBounds.to && eventIst > paymentWindowBounds.to) return false;
      return true;
    });

    const verifiedRecords = inRange.filter(
      (b) =>
        b.paymentStatus === 'VERIFIED' &&
        b.bookingStatus !== 'REJECTED' &&
        b.bookingStatus !== 'CANCELLED' &&
        b.reconciliationStatus !== 'RESOLVED_REFUND_NEEDED' &&
        Number(b.totalAmount) > 0
    );

    const hasVerifiedRevenue = verifiedRecords.length > 0;
    const totalVerifiedInr = verifiedRecords.reduce((sum, b) => sum + Number(b.totalAmount || 0), 0);
    const confirmedInr = verifiedRecords
      .filter((b) => b.bookingStatus === 'CONFIRMED' || b.bookingStatus === 'COMPLETED')
      .reduce((sum, b) => sum + Number(b.totalAmount || 0), 0);
    const awaitingConfirmInr = verifiedRecords
      .filter((b) => b.bookingStatus === 'CONFIRMATION_PENDING')
      .reduce((sum, b) => sum + Number(b.totalAmount || 0), 0);

    // Group either verified INR payments OR fallback booking activity by IST date
    const bucketMap = new Map<string, { value: number; count: number }>();
    const sourceList = hasVerifiedRevenue ? verifiedRecords : inRange;
    for (const b of sourceList) {
      const refIso = hasVerifiedRevenue
        ? b.paymentVerifiedAt || b.confirmedAt || b.createdAt
        : b.createdAt;
      const dateStr = getKolkataTodayString(new Date(refIso));
      const existing = bucketMap.get(dateStr) || { value: 0, count: 0 };
      existing.count += 1;
      existing.value += hasVerifiedRevenue ? Number(b.totalAmount || 0) : 1;
      bucketMap.set(dateStr, existing);
    }

    const bars = Array.from(bucketMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-14)
      .map(([dateStr, entry]) => ({
        dateStr,
        label: formatShortKolkataDay(dateStr),
        value: entry.value,
        count: entry.count
      }));

    const maxVal = Math.max(1, ...bars.map((bar) => bar.value));

    return {
      hasVerifiedRevenue,
      verifiedCount: verifiedRecords.length,
      totalRecordsInRange: inRange.length,
      totalVerifiedInr,
      confirmedInr,
      awaitingConfirmInr,
      bars,
      maxVal
    };
  }, [bookings, paymentWindowBounds]);

  const filteredPaymentsList = useMemo(() => {
    return bookings.filter((b) => {
      if (paymentFilter === 'AWAITING_CONFIRMATION') {
        return (
          b.bookingStatus === 'CONFIRMATION_PENDING' ||
          (b.paymentStatus === 'VERIFIED' &&
            !['CONFIRMED', 'COMPLETED', 'REJECTED', 'CANCELLED', 'RECONCILIATION_REQUIRED'].includes(
              b.bookingStatus
            ))
        );
      }
      if (paymentFilter === 'PENDING') {
        return (
          b.paymentStatus === 'PENDING' ||
          b.paymentStatus === 'SUBMITTED' ||
          b.bookingStatus === 'PENDING_PAYMENT' ||
          b.bookingStatus === 'PAYMENT_SUBMITTED'
        );
      }
      if (paymentFilter === 'VERIFIED') return b.paymentStatus === 'VERIFIED';
      if (paymentFilter === 'FAILED_REJECTED') {
        return (
          b.paymentStatus === 'FAILED' ||
          b.paymentStatus === 'REJECTED' ||
          b.bookingStatus === 'REJECTED'
        );
      }
      if (paymentFilter === 'RECONCILIATION') {
        return b.bookingStatus === 'RECONCILIATION_REQUIRED';
      }
      return true;
    });
  }, [bookings, paymentFilter]);

  // Stay Calendar Calculations (Asia/Kolkata)
  const calendarDays = useMemo(() => {
    const firstOfMonth = new Date(Date.UTC(calendarMonth.year, calendarMonth.month, 1, 6, 30, 0));
    const startWeekday = new Date(
      new Intl.DateTimeFormat('en-US', { timeZone: TIMEZONE }).format(firstOfMonth)
    ).getDay();
    const daysInMonth = new Date(Date.UTC(calendarMonth.year, calendarMonth.month + 1, 0, 6, 30, 0)).getUTCDate();
    const totalCells = Math.ceil((startWeekday + daysInMonth) / 7) * 7;

    const cells: Array<{ dateStr: string; dayNum: number; isCurrentMonth: boolean }> = [];
    for (let i = 0; i < totalCells; i++) {
      const dayOffset = i - startWeekday + 1;
      const cellDate = new Date(Date.UTC(calendarMonth.year, calendarMonth.month, dayOffset, 6, 30, 0));
      cells.push({
        dateStr: getKolkataTodayString(cellDate),
        dayNum: cellDate.getUTCDate(),
        isCurrentMonth: cellDate.getUTCMonth() === calendarMonth.month
      });
    }
    return cells;
  }, [calendarMonth]);

  const calendarScopedBookings = useMemo(() => {
    return bookings.filter((b) => {
      if (!['CONFIRMED', 'CONFIRMATION_PENDING', 'PAYMENT_SUBMITTED'].includes(b.bookingStatus)) {
        return false;
      }
      if (calendarUnitFilter === 'ROOM_1') return isRoom1Booking(b);
      if (calendarUnitFilter === 'ROOM_2') return isRoom2Booking(b);
      if (calendarUnitFilter === 'ROOM_3') return isRoom3Booking(b);
      if (calendarUnitFilter === 'HALL_ALL') return b.accommodationType === 'HALL';
      if (calendarUnitFilter.startsWith('BED_')) {
        return hasBedNumber(b, Number(calendarUnitFilter.replace('BED_', '')));
      }
      return true;
    });
  }, [bookings, calendarUnitFilter]);

  const selectedDayAgenda = useMemo(() => {
    const arrivals = calendarScopedBookings.filter(
      (b) => getKolkataTodayString(new Date(b.checkIn)) === selectedCalDate
    );
    const departures = calendarScopedBookings.filter(
      (b) => getKolkataTodayString(new Date(b.checkOut)) === selectedCalDate
    );
    const staying = calendarScopedBookings.filter((b) => {
      const inIst = getKolkataTodayString(new Date(b.checkIn));
      const outIst = getKolkataTodayString(new Date(b.checkOut));
      return inIst < selectedCalDate && outIst > selectedCalDate;
    });
    return { arrivals, departures, staying };
  }, [calendarScopedBookings, selectedCalDate]);

  // Actionable count for Payments badge
  const paymentsActionCount = useMemo(
    () =>
      bookings.filter((b) =>
        ['PAYMENT_SUBMITTED', 'CONFIRMATION_PENDING', 'RECONCILIATION_REQUIRED'].includes(
          b.bookingStatus
        )
      ).length,
    [bookings]
  );

  const openSection = (section: DashboardSection) => {
    setActiveTab(section);
    setMobileDrawerOpen(false);
  };

  const handleOpenBookingModal = (b: BookingRecord) => {
    setSelectedBooking(b);
    setQrCheckState(null);
  };

  const handleVerifyQrPass = async (verifyToken: string) => {
    setQrCheckState({ loading: true });
    try {
      const res = await fetch(
        `${API_BASE}/bookings/verify/${encodeURIComponent(verifyToken)}`,
        { cache: 'no-store' }
      );
      const data = await res.json();
      setQrCheckState({
        loading: false,
        valid: Boolean(data?.valid),
        statusLabel: data?.statusLabel || data?.status || 'Checked',
        message: data?.message
      });
    } catch {
      setQrCheckState({
        loading: false,
        valid: false,
        statusLabel: 'Verification request failed',
        message: 'Could not reach verification endpoint.'
      });
    }
  };

  const activeInventoryCount = inventory
    ? inventory.accommodations.filter((a) => a.active).length
    : null;

  const navItems: Array<{
    id: DashboardSection;
    label: string;
    icon: string;
    badge?: string | number;
  }> = [
    { id: 'overview', label: 'Overview', icon: '◈' },
    { id: 'bookings', label: 'Bookings', icon: '☰', badge: bookings.length },
    {
      id: 'payments',
      label: 'Payments',
      icon: '₹',
      badge: paymentsActionCount > 0 ? paymentsActionCount : undefined
    },
    {
      id: 'rooms',
      label: 'Rooms & Photos',
      icon: '⌂',
      badge: fetchErrors.inventory
        ? '!'
        : activeInventoryCount !== null && inventory
          ? `${activeInventoryCount}/${inventory.accommodations.length}`
          : undefined
    },
    { id: 'calendar', label: 'Stay Calendar', icon: '◫' },
    { id: 'settings', label: 'Settings', icon: '⚙' }
  ];

  const monthHeading = new Intl.DateTimeFormat('en-IN', {
    timeZone: TIMEZONE,
    month: 'long',
    year: 'numeric'
  }).format(new Date(Date.UTC(calendarMonth.year, calendarMonth.month, 1, 6, 30, 0)));

  return (
    <div className="vdr-portal" data-testid="vdr-owner-portal">
      {/* Mobile Sidebar Drawer Backdrop */}
      <div
        className={`vdr-drawer-backdrop ${mobileDrawerOpen ? 'is-open' : ''}`}
        onClick={() => setMobileDrawerOpen(false)}
        aria-hidden="true"
      />

      {/* Deep Charcoal Sidebar */}
      <aside
        id="vdr-portal-sidebar"
        className={`vdr-sidebar ${mobileDrawerOpen ? 'is-open' : ''}`}
        aria-label="Owner dashboard navigation"
      >
        <div>
          <div className="vdr-sidebar-brand">
            <img
              src="/favicon-192x192.png"
              alt="Venkata Durga Rooms Medallion"
              className="vdr-sidebar-logo"
              width={44}
              height={44}
            />
            <div style={{ minWidth: 0, flex: 1 }}>
              <h2 className="vdr-sidebar-title">VDR</h2>
              <p className="vdr-sidebar-subtitle">Owner Management Portal</p>
            </div>
            <button
              type="button"
              className="vdr-sidebar-close-btn"
              onClick={() => setMobileDrawerOpen(false)}
              aria-label="Close navigation menu"
            >
              ✕
            </button>
          </div>

          <nav className="vdr-nav-list" aria-label="Portal sections">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => openSection(item.id)}
                className={`vdr-nav-item ${activeTab === item.id ? 'is-active' : ''}`}
                aria-current={activeTab === item.id ? 'page' : undefined}
              >
                <span className="vdr-nav-item-main">
                  <span aria-hidden="true">{item.icon}</span>
                  <span>{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span className="vdr-nav-badge">{item.badge}</span>
                )}
              </button>
            ))}
          </nav>
        </div>

        <div className="vdr-sidebar-footer">
          <div className="vdr-owner-card">
            <p className="vdr-owner-name">
              {owner?.username || 'Owner'} ({owner?.role || 'OWNER'})
            </p>
            <p className="vdr-owner-email">{owner?.email || 'No email set'}</p>
            {owner?.isEmailVerified ? (
              <span className="vdr-verified-pill is-verified">✓ Email Verified</span>
            ) : (
              <div>
                <span className="vdr-verified-pill is-unverified">Email Unverified</span>
                <button
                  type="button"
                  disabled={resendingVerification}
                  onClick={async () => {
                    setResendingVerification(true);
                    const res = await resendVerification();
                    setVerificationNotice(res.message);
                    setResendingVerification(false);
                    window.setTimeout(() => setVerificationNotice(''), 6000);
                  }}
                  style={{
                    display: 'block',
                    marginTop: '0.45rem',
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    color: '#E2B857',
                    fontSize: '0.73rem',
                    textDecoration: 'underline',
                    cursor: 'pointer'
                  }}
                >
                  {resendingVerification ? 'Sending link...' : 'Resend Verification Link'}
                </button>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main Warm Ivory Content Area */}
      <div className="vdr-main">
        {/* Compact Header */}
        <header className="vdr-topbar">
          <div className="vdr-topbar-left">
            <button
              type="button"
              className="vdr-menu-toggle"
              aria-expanded={mobileDrawerOpen}
              aria-controls="vdr-portal-sidebar"
              onClick={() => setMobileDrawerOpen(true)}
            >
              ☰ Menu
            </button>
            <div>
              <p className="vdr-eyebrow">
                VDR Owner Portal • {formatShortKolkataDay(todayIst)} IST
              </p>
              <h1 className="vdr-section-title">{SECTION_META[activeTab].label}</h1>
            </div>
          </div>

          <div className="vdr-topbar-actions">
            <button
              type="button"
              onClick={() => void fetchDashboardData()}
              disabled={loading}
              className="vdr-btn vdr-btn-outline"
              title="Refresh live backend data"
            >
              {loading ? 'Refreshing...' : '↻ Refresh'}
            </button>
            <button
              type="button"
              onClick={() => setIsDashboardActive(false)}
              className="vdr-btn vdr-btn-gold"
            >
              View Website
            </button>
            <button
              type="button"
              onClick={logout}
              className="vdr-btn vdr-btn-danger"
            >
              Sign Out
            </button>
          </div>
        </header>

        {/* Mobile Section Switcher */}
        <div className="vdr-mobile-tabs" role="tablist" aria-label="Dashboard sections mobile">
          {navItems.map((item) => (
            <button
              key={`mob-${item.id}`}
              type="button"
              role="tab"
              aria-selected={activeTab === item.id}
              onClick={() => openSection(item.id)}
              className={`vdr-mobile-tab ${activeTab === item.id ? 'is-active' : ''}`}
            >
              {item.label}
              {item.badge !== undefined ? ` (${item.badge})` : ''}
            </button>
          ))}
        </div>

        <div className="vdr-content">
          {verificationNotice && (
            <div className="vdr-banner vdr-banner-success" role="status">
              <span>{verificationNotice}</span>
            </div>
          )}

          {/* Global Partial/Full API Failure Alert with Retry */}
          {(fetchErrors.dashboard || fetchErrors.bookings || fetchErrors.inventory || fetchErrors.settings) && (
            <div className="vdr-banner vdr-banner-error" role="alert">
              <div>
                <strong>Some live backend data could not be loaded:</strong>{' '}
                {[fetchErrors.inventory, fetchErrors.bookings, fetchErrors.dashboard, fetchErrors.settings]
                  .filter(Boolean)
                  .join(' • ')}
              </div>
              <button
                type="button"
                onClick={() => void fetchDashboardData()}
                className="vdr-btn vdr-btn-danger vdr-btn-sm"
              >
                Retry Load
              </button>
            </div>
          )}

          {/* ================================================================
              SECTION 1: OVERVIEW
              ================================================================ */}
          {activeTab === 'overview' && (
            <>
              {/* 4 Actionable Metric Cards */}
              <div className="vdr-kpi-grid" aria-label="Key today metrics">
                <button
                  type="button"
                  className="vdr-kpi-card"
                  onClick={() => {
                    setStatusFilter('TODAY_CHECKINS');
                    setRoomFilter('ALL');
                    setActiveTab('bookings');
                  }}
                >
                  <span className="vdr-kpi-label">Today&apos;s Check-ins (IST)</span>
                  <span className="vdr-kpi-value">
                    {loading && bookings.length === 0 ? '—' : overviewKpis.checkInsToday}
                  </span>
                  <span className="vdr-kpi-cta">Open check-in list →</span>
                </button>

                <button
                  type="button"
                  className="vdr-kpi-card"
                  onClick={() => {
                    setStatusFilter('TODAY_CHECKOUTS');
                    setRoomFilter('ALL');
                    setActiveTab('bookings');
                  }}
                >
                  <span className="vdr-kpi-label">Today&apos;s Check-outs (IST)</span>
                  <span className="vdr-kpi-value">
                    {loading && bookings.length === 0 ? '—' : overviewKpis.checkOutsToday}
                  </span>
                  <span className="vdr-kpi-cta">Open check-out list →</span>
                </button>

                <button
                  type="button"
                  className="vdr-kpi-card"
                  onClick={() => {
                    setPaymentFilter('PENDING');
                    setActiveTab('payments');
                  }}
                >
                  <span className="vdr-kpi-label">Pending Payments</span>
                  <span className="vdr-kpi-value">
                    {loading && bookings.length === 0 ? '—' : overviewKpis.pendingPayments}
                  </span>
                  <span className="vdr-kpi-cta">Review payment queue →</span>
                </button>

                <button
                  type="button"
                  className="vdr-kpi-card"
                  onClick={() => {
                    setPaymentFilter('AWAITING_CONFIRMATION');
                    setActiveTab('payments');
                  }}
                >
                  <span className="vdr-kpi-label">Awaiting Owner Confirmation</span>
                  <span className="vdr-kpi-value">
                    {loading && bookings.length === 0 ? '—' : overviewKpis.awaitingConfirmation}
                  </span>
                  <span className="vdr-kpi-cta">Confirm paid stays →</span>
                </button>
              </div>

              {/* Upcoming Arrivals Panel */}
              <section className="vdr-panel" aria-labelledby="vdr-upcoming-heading">
                <div className="vdr-panel-header">
                  <div>
                    <h2 id="vdr-upcoming-heading" className="vdr-panel-title">
                      Upcoming Arrivals (Next 7 Days IST)
                    </h2>
                    <p className="vdr-panel-subtitle">
                      Confirmed and payment-received stays scheduled to check in soon
                    </p>
                  </div>
                  <button
                    type="button"
                    className="vdr-btn vdr-btn-outline vdr-btn-sm"
                    onClick={() => {
                      setStatusFilter('CONFIRMED');
                      setActiveTab('bookings');
                    }}
                  >
                    View All Arrivals
                  </button>
                </div>

                {loading && bookings.length === 0 ? (
                  <p className="vdr-panel-subtitle">Loading upcoming arrivals...</p>
                ) : fetchErrors.bookings ? (
                  <div className="vdr-banner vdr-banner-error">
                    <span>Unable to load arrivals: {fetchErrors.bookings}</span>
                    <button
                      type="button"
                      className="vdr-btn vdr-btn-danger vdr-btn-sm"
                      onClick={() => void fetchDashboardData()}
                    >
                      Retry
                    </button>
                  </div>
                ) : upcomingArrivals.length === 0 ? (
                  <p className="vdr-panel-subtitle">
                    No arrivals scheduled for the next 7 days in Asia/Kolkata.
                  </p>
                ) : (
                  <div className="vdr-arrivals-list">
                    {upcomingArrivals.map((b) => {
                      const unit = getBookingRoomDetails(b);
                      return (
                        <div key={b._id} className="vdr-arrival-item">
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', alignItems: 'center' }}>
                            <strong style={{ color: '#49382B', fontSize: '0.94rem' }}>{b.customerName}</strong>
                            <span className={`vdr-pill ${getBookingStatusPill(b.bookingStatus)}`}>
                              {b.bookingStatus === 'CONFIRMATION_PENDING'
                                ? 'Paid — Awaiting Owner Confirmation'
                                : b.bookingStatus.replace(/_/g, ' ')}
                            </span>
                          </div>
                          <div style={{ fontSize: '0.82rem', color: '#49382B', fontWeight: 600 }}>
                            {unit.roomLabel} • <span className="vdr-tabular">{formatInr(b.totalAmount)}</span>
                          </div>
                          <div style={{ fontSize: '0.78rem', color: '#68635B' }}>
                            Check-in: {formatKolkataDateTime(b.checkIn)}
                          </div>
                          <div style={{ display: 'flex', gap: '0.45rem', marginTop: '0.25rem', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="vdr-btn vdr-btn-outline vdr-btn-sm"
                              onClick={() => handleOpenBookingModal(b)}
                            >
                              Details
                            </button>
                            <a href={`tel:${b.phone}`} className="vdr-btn vdr-btn-primary vdr-btn-sm">
                              Call Guest
                            </a>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Live Unit Occupancy Board */}
              <section className="vdr-panel" aria-labelledby="vdr-occupancy-heading">
                <div className="vdr-panel-header">
                  <div>
                    <h2 id="vdr-occupancy-heading" className="vdr-panel-title">
                      Live Room &amp; Hall Bed Occupancy Board
                    </h2>
                    <p className="vdr-panel-subtitle">
                      Real-time status across Room 1, Room 2, Room 3 (Mini) &amp; Hall Beds 1–5
                    </p>
                  </div>
                  <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                    <span className="vdr-pill vdr-pill-available">Available</span>
                    <span className="vdr-pill vdr-pill-occupied">Occupied</span>
                    <span className="vdr-pill vdr-pill-held">Held</span>
                    <span className="vdr-pill vdr-pill-inactive">Inactive</span>
                  </div>
                </div>

                {loading && !inventory ? (
                  <p className="vdr-panel-subtitle">Checking live room &amp; bed inventory...</p>
                ) : fetchErrors.inventory || !inventory ? (
                  <div className="vdr-banner vdr-banner-error" role="alert">
                    <div>
                      <strong>Room &amp; bed inventory could not be verified.</strong> Rooms are not marked
                      available until live inventory loads.
                    </div>
                    <button
                      type="button"
                      className="vdr-btn vdr-btn-danger vdr-btn-sm"
                      onClick={() => void fetchDashboardData()}
                    >
                      Retry Inventory
                    </button>
                  </div>
                ) : (
                  <>
                    {/* Private Rooms from Live Backend Inventory */}
                    <div className="vdr-rooms-board" style={{ marginBottom: '1.25rem' }}>
                      {inventory.accommodations
                        .filter((acc) => acc.type !== 'HALL')
                        .map((acc) => {
                          const slug = resolveUnitSlug(acc);
                          const unitKey =
                            slug === 'room-1' ? 'ROOM_1' : slug === 'room-2' ? 'ROOM_2' : 'ROOM_3';
                          const occ = getUnitOccupancyState(unitKey, acc.active);
                          const b = occ.booking;

                          return (
                            <div
                              key={acc._id}
                              className={`vdr-unit-card state-${occ.state.toLowerCase()}`}
                            >
                              <div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                                  <div>
                                    <h3 style={{ margin: 0, fontSize: '1.08rem', color: '#49382B' }}>
                                      {acc.name}
                                    </h3>
                                    <p style={{ margin: '0.15rem 0 0', fontSize: '0.78rem', color: '#68635B' }}>
                                      <span className="vdr-tabular">{formatInr(acc.pricePerDay)}</span> / 12h •{' '}
                                      {acc.bathroomType} Bath
                                    </p>
                                  </div>
                                  <span
                                    className={`vdr-pill ${
                                      occ.state === 'OCCUPIED'
                                        ? 'vdr-pill-occupied'
                                        : occ.state === 'HELD'
                                          ? 'vdr-pill-held'
                                          : occ.state === 'INACTIVE'
                                            ? 'vdr-pill-inactive'
                                            : 'vdr-pill-available'
                                    }`}
                                  >
                                    {occ.state === 'OCCUPIED'
                                      ? 'Occupied'
                                      : occ.state === 'HELD'
                                        ? 'Held'
                                        : occ.state === 'INACTIVE'
                                          ? 'Inactive'
                                          : 'Available'}
                                  </span>
                                </div>
                              </div>

                              {occ.state === 'INACTIVE' ? (
                                <div className="vdr-unit-box">
                                  Closed / disabled in owner inventory. Manage in Rooms &amp; Photos.
                                </div>
                              ) : b ? (
                                <div className="vdr-unit-box">
                                  <div style={{ fontWeight: 700, color: '#262521' }}>{b.customerName}</div>
                                  <div style={{ color: '#68635B', marginTop: '0.15rem' }}>
                                    {b.bookingId} • {occ.holdReason || 'Confirmed Stay'}
                                  </div>
                                  <div style={{ color: '#49382B', marginTop: '0.2rem', fontSize: '0.75rem' }}>
                                    {formatKolkataDateTime(b.checkIn)} → {formatKolkataTime(b.checkOut)}
                                  </div>
                                  <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.45rem' }}>
                                    <button
                                      type="button"
                                      className="vdr-btn vdr-btn-outline vdr-btn-sm"
                                      onClick={() => handleOpenBookingModal(b)}
                                    >
                                      Details
                                    </button>
                                    <button
                                      type="button"
                                      className="vdr-btn vdr-btn-primary vdr-btn-sm"
                                      onClick={() => {
                                        setRoomFilter(unitKey);
                                        setStatusFilter('ALL');
                                        setActiveTab('bookings');
                                      }}
                                    >
                                      Bookings
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="vdr-unit-box">
                                  <div style={{ fontWeight: 600, color: '#166534' }}>
                                    Open for online reservation
                                  </div>
                                  {occ.upcoming && (
                                    <div style={{ fontSize: '0.74rem', color: '#68635B', marginTop: '0.2rem' }}>
                                      Next stay: {occ.upcoming.customerName} ({formatKolkataDateTime(occ.upcoming.checkIn)})
                                    </div>
                                  )}
                                  <button
                                    type="button"
                                    className="vdr-btn vdr-btn-outline vdr-btn-sm"
                                    style={{ marginTop: '0.45rem' }}
                                    onClick={() => {
                                      setRoomFilter(unitKey);
                                      setStatusFilter('ALL');
                                      setActiveTab('bookings');
                                    }}
                                  >
                                    View History
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                    </div>

                    {/* Hall Beds 1–5 from Live Backend Inventory */}
                    <h3
                      style={{
                        margin: '0 0 0.7rem',
                        fontSize: '0.84rem',
                        textTransform: 'uppercase',
                        letterSpacing: '0.07em',
                        color: '#68635B'
                      }}
                    >
                      Devotee Hall Individual Beds (Beds 1–5)
                    </h3>
                    {inventory.beds.length === 0 ? (
                      <div className="vdr-banner vdr-banner-info">
                        No Hall bed records returned by inventory API.
                      </div>
                    ) : (
                      <div className="vdr-beds-board">
                        {inventory.beds.map((bed) => {
                          const bedKey = `BED_${bed.bedNumber}` as const;
                          const occ = getUnitOccupancyState(bedKey, bed.active);
                          const b = occ.booking;

                          return (
                            <div
                              key={bed._id}
                              className={`vdr-unit-card state-${occ.state.toLowerCase()}`}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.35rem' }}>
                                <strong style={{ color: '#49382B', fontSize: '0.96rem' }}>
                                  Bed #{bed.bedNumber}
                                </strong>
                                <span
                                  className={`vdr-pill ${
                                    occ.state === 'OCCUPIED'
                                      ? 'vdr-pill-occupied'
                                      : occ.state === 'HELD'
                                        ? 'vdr-pill-held'
                                        : occ.state === 'INACTIVE'
                                          ? 'vdr-pill-inactive'
                                          : 'vdr-pill-available'
                                  }`}
                                >
                                  {occ.state === 'OCCUPIED'
                                    ? 'Occupied'
                                    : occ.state === 'HELD'
                                      ? 'Held'
                                      : occ.state === 'INACTIVE'
                                        ? 'Inactive'
                                        : 'Available'}
                                </span>
                              </div>

                              <div style={{ fontSize: '0.76rem', color: '#68635B' }}>
                                <span className="vdr-tabular">{formatInr(bed.pricePerDay)}</span> / 12h
                              </div>

                              {occ.state === 'INACTIVE' ? (
                                <div className="vdr-unit-box">Blocked / Maintenance</div>
                              ) : b ? (
                                <div className="vdr-unit-box">
                                  <div style={{ fontWeight: 700 }}>{b.customerName}</div>
                                  <div style={{ fontSize: '0.73rem', color: '#68635B' }}>{b.bookingId}</div>
                                  <div style={{ display: 'flex', gap: '0.35rem', marginTop: '0.4rem' }}>
                                    <button
                                      type="button"
                                      className="vdr-btn vdr-btn-outline vdr-btn-sm"
                                      onClick={() => handleOpenBookingModal(b)}
                                    >
                                      Details
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="vdr-unit-box">
                                  <span style={{ color: '#166534', fontWeight: 600 }}>Open</span>
                                  {occ.upcoming && (
                                    <div style={{ fontSize: '0.7rem', color: '#68635B', marginTop: '0.15rem' }}>
                                      Next: {formatShortKolkataDay(getKolkataTodayString(new Date(occ.upcoming.checkIn)))}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </section>
            </>
          )}

          {/* ================================================================
              SECTION 2: BOOKINGS
              ================================================================ */}
          {activeTab === 'bookings' && (
            <section className="vdr-panel" aria-label="Bookings ledger">
              <div className="vdr-filter-grid">
                <div className="vdr-field">
                  <label htmlFor="vdr-booking-search">Search ID, Guest, Phone, UTR</label>
                  <input
                    id="vdr-booking-search"
                    type="text"
                    className="vdr-input"
                    placeholder="Booking ID, devotee name, phone..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>

                <div className="vdr-field">
                  <label htmlFor="vdr-booking-room-filter">Room or Hall Bed</label>
                  <select
                    id="vdr-booking-room-filter"
                    className="vdr-input"
                    value={roomFilter}
                    onChange={(e) => setRoomFilter(e.target.value)}
                  >
                    <option value="ALL">All Units</option>
                    <option value="ROOM_1">Room 1 (Private • ₹1,000)</option>
                    <option value="ROOM_2">Room 2 (Private • ₹1,000)</option>
                    <option value="ROOM_3">Room 3 (Mini • ₹700)</option>
                    <option value="HALL_ALL">Devotee Hall (All Beds)</option>
                    <option value="BED_1">Hall Bed #1</option>
                    <option value="BED_2">Hall Bed #2</option>
                    <option value="BED_3">Hall Bed #3</option>
                    <option value="BED_4">Hall Bed #4</option>
                    <option value="BED_5">Hall Bed #5</option>
                  </select>
                </div>

                <div className="vdr-field">
                  <label htmlFor="vdr-booking-status-filter">Booking Status</label>
                  <select
                    id="vdr-booking-status-filter"
                    className="vdr-input"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="TODAY_CHECKINS">Today&apos;s Check-ins (IST)</option>
                    <option value="TODAY_CHECKOUTS">Today&apos;s Check-outs (IST)</option>
                    <option value="CONFIRMATION_PENDING">Paid — Awaiting Confirmation</option>
                    <option value="PAYMENT_SUBMITTED">Payment Submitted</option>
                    <option value="PENDING_PAYMENT">Pending Payment</option>
                    <option value="RECONCILIATION_REQUIRED">Reconciliation Required</option>
                    <option value="CONFIRMED">Confirmed</option>
                    <option value="COMPLETED">Completed</option>
                    <option value="REJECTED">Rejected</option>
                  </select>
                </div>

                <div className="vdr-field">
                  <label htmlFor="vdr-booking-from">Stay From (IST)</label>
                  <input
                    id="vdr-booking-from"
                    type="date"
                    className="vdr-input"
                    value={bookingFromDate}
                    onChange={(e) => setBookingFromDate(e.target.value)}
                  />
                </div>

                <div className="vdr-field">
                  <label htmlFor="vdr-booking-to">Stay To (IST)</label>
                  <input
                    id="vdr-booking-to"
                    type="date"
                    className="vdr-input"
                    value={bookingToDate}
                    onChange={(e) => setBookingToDate(e.target.value)}
                  />
                </div>
              </div>

              <div className="vdr-chip-row">
                {[
                  { key: 'ALL', label: `All (${bookings.length})` },
                  { key: 'ROOM_1', label: `Room 1 (${bookings.filter(isRoom1Booking).length})` },
                  { key: 'ROOM_2', label: `Room 2 (${bookings.filter(isRoom2Booking).length})` },
                  { key: 'ROOM_3', label: `Room 3 Mini (${bookings.filter(isRoom3Booking).length})` },
                  {
                    key: 'HALL_ALL',
                    label: `Hall (${bookings.filter((b) => b.accommodationType === 'HALL').length})`
                  },
                  ...[1, 2, 3, 4, 5].map((n) => ({
                    key: `BED_${n}`,
                    label: `Bed #${n} (${bookings.filter((b) => hasBedNumber(b, n)).length})`
                  }))
                ].map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    className={`vdr-chip ${roomFilter === chip.key ? 'is-active' : ''}`}
                    onClick={() => setRoomFilter(chip.key)}
                  >
                    {chip.label}
                  </button>
                ))}

                {(searchQuery || roomFilter !== 'ALL' || statusFilter !== 'ALL' || bookingFromDate || bookingToDate) && (
                  <button
                    type="button"
                    className="vdr-chip"
                    onClick={() => {
                      setSearchQuery('');
                      setRoomFilter('ALL');
                      setStatusFilter('ALL');
                      setBookingFromDate('');
                      setBookingToDate('');
                    }}
                  >
                    Clear Filters ✕
                  </button>
                )}
              </div>

              {loading && bookings.length === 0 ? (
                <p className="vdr-panel-subtitle">Loading reservations...</p>
              ) : filteredBookings.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '2.5rem 1rem' }}>
                  <p style={{ margin: 0, color: '#68635B' }}>
                    No reservations match the current filters.
                  </p>
                </div>
              ) : (
                <div className="vdr-booking-list">
                  {filteredBookings.map((b) => {
                    const roomDetails = getBookingRoomDetails(b);
                    const payBadge = getPaymentStateLabel(b);
                    const canDownloadPdf =
                      b.bookingStatus === 'CONFIRMED' && b.paymentStatus === 'VERIFIED';

                    return (
                      <article key={b._id} className="vdr-booking-row">
                        <div style={{ flex: '1 1 320px', minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.35rem' }}>
                            <h3 style={{ margin: 0, fontSize: '1.08rem', color: '#49382B' }}>
                              {b.customerName}
                            </h3>
                            <span className={`vdr-pill ${getBookingStatusPill(b.bookingStatus)}`}>
                              {b.bookingStatus.replace(/_/g, ' ')}
                            </span>
                            <span className={`vdr-pill ${payBadge.tone}`}>{payBadge.label}</span>
                          </div>

                          <div style={{ fontSize: '0.84rem', fontWeight: 600, color: '#262521', marginBottom: '0.25rem' }}>
                            {roomDetails.roomLabel} •{' '}
                            <span className="vdr-tabular">{formatInr(b.totalAmount)}</span> • {b.adults}{' '}
                            Adults{b.children > 0 ? `, ${b.children} Children` : ''}
                          </div>

                          <div style={{ fontSize: '0.81rem', color: '#68635B' }}>
                            ID: <strong>{b.bookingId}</strong> • Phone:{' '}
                            <a href={`tel:${b.phone}`} style={{ color: '#49382B', fontWeight: 600 }}>
                              {b.phone}
                            </a>
                          </div>

                          <div style={{ fontSize: '0.81rem', color: '#475569', marginTop: '0.2rem' }}>
                            Stay (IST): {formatKolkataDateTime(b.checkIn)} →{' '}
                            {formatKolkataDateTime(b.checkOut)}
                          </div>

                          {(b.razorpayPaymentId || b.paymentReference) && (
                            <div style={{ fontSize: '0.78rem', color: '#1E40AF', marginTop: '0.22rem', fontWeight: 600 }}>
                              Ref: {b.razorpayPaymentId || b.paymentReference}
                            </div>
                          )}
                        </div>

                        <div className="vdr-booking-actions">
                          <a href={`tel:${b.phone}`} className="vdr-btn vdr-btn-outline vdr-btn-sm">
                            Call
                          </a>
                          <button
                            type="button"
                            onClick={() => handleOpenBookingModal(b)}
                            className="vdr-btn vdr-btn-outline vdr-btn-sm"
                          >
                            Details
                          </button>
                          {canDownloadPdf && (
                            <button
                              type="button"
                              onClick={() =>
                                void downloadBookingPdf({
                                  bookingId: b.bookingId,
                                  authHeaders: authHeaders()
                                })
                              }
                              className="vdr-btn vdr-btn-gold vdr-btn-sm"
                            >
                              PDF
                            </button>
                          )}
                          {b.bookingStatus === 'RECONCILIATION_REQUIRED' ? (
                            <button
                              type="button"
                              onClick={() => void handleReconcile(b._id, 'RESOLVED_REASSIGNED')}
                              className="vdr-btn vdr-btn-success vdr-btn-sm"
                            >
                              Reconcile
                            </button>
                          ) : (
                            b.bookingStatus !== 'CONFIRMED' &&
                            b.bookingStatus !== 'REJECTED' && (
                              <button
                                type="button"
                                onClick={() => void handleConfirm(b._id)}
                                className="vdr-btn vdr-btn-success vdr-btn-sm"
                              >
                                Confirm
                              </button>
                            )
                          )}
                          {b.bookingStatus === 'PENDING_PAYMENT' && (
                            <button
                              type="button"
                              onClick={() => void handleVerifyPayment(b._id)}
                              className="vdr-btn vdr-btn-primary vdr-btn-sm"
                            >
                              Verify Payment
                            </button>
                          )}
                          {b.bookingStatus !== 'REJECTED' && (
                            <button
                              type="button"
                              onClick={() => void handleReject(b._id)}
                              className="vdr-btn vdr-btn-outline vdr-btn-sm"
                            >
                              Reject
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDelete(b._id)}
                            className="vdr-btn vdr-btn-danger vdr-btn-sm"
                          >
                            Delete
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* ================================================================
              SECTION 3: PAYMENTS & VERIFIED REVENUE
              ================================================================ */}
          {activeTab === 'payments' && (
            <>
              <div className="vdr-banner vdr-banner-info">
                <span>
                  <strong>Verification vs Confirmation Rule:</strong> Captured payments move to{' '}
                  <em>Paid — Awaiting Owner Confirmation</em> until you explicitly confirm the room or bed.
                </span>
              </div>

              {/* Revenue or Booking Activity Chart Panel */}
              <section className="vdr-panel" aria-labelledby="vdr-revenue-heading">
                <div className="vdr-panel-header">
                  <div>
                    <h2 id="vdr-revenue-heading" className="vdr-panel-title">
                      {paymentAnalytics.hasVerifiedRevenue
                        ? 'Verified INR Revenue Ledger'
                        : 'Booking Activity (No Verified Captures in Range)'}
                    </h2>
                    <p className="vdr-panel-subtitle">
                      {paymentAnalytics.hasVerifiedRevenue
                        ? `Calculated strictly from ${paymentAnalytics.verifiedCount} verified, non-refunded payment record(s)`
                        : 'Zero verified captured payments in this date range — displaying booking count instead of estimated revenue.'}
                    </p>
                  </div>

                  <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
                    {(['7D', '30D', 'ALL', 'CUSTOM'] as const).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className={`vdr-chip ${paymentRangePreset === preset ? 'is-active' : ''}`}
                        onClick={() => setPaymentRangePreset(preset)}
                      >
                        {preset === '7D'
                          ? 'Last 7 Days'
                          : preset === '30D'
                            ? 'Last 30 Days'
                            : preset === 'ALL'
                              ? 'All Dates'
                              : 'Custom Dates'}
                      </button>
                    ))}
                  </div>
                </div>

                {paymentRangePreset === 'CUSTOM' && (
                  <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
                    <div className="vdr-field">
                      <label htmlFor="vdr-pay-from">From (IST)</label>
                      <input
                        id="vdr-pay-from"
                        type="date"
                        className="vdr-input"
                        value={paymentFromDate}
                        onChange={(e) => setPaymentFromDate(e.target.value)}
                      />
                    </div>
                    <div className="vdr-field">
                      <label htmlFor="vdr-pay-to">To (IST)</label>
                      <input
                        id="vdr-pay-to"
                        type="date"
                        className="vdr-input"
                        value={paymentToDate}
                        onChange={(e) => setPaymentToDate(e.target.value)}
                      />
                    </div>
                  </div>
                )}

                <div className="vdr-kpi-grid" style={{ marginBottom: '1rem' }}>
                  <div className="vdr-kpi-card" style={{ cursor: 'default' }}>
                    <span className="vdr-kpi-label">Verified Captured Total</span>
                    <span className="vdr-kpi-value">{formatInr(paymentAnalytics.totalVerifiedInr)}</span>
                    <span className="vdr-kpi-cta">{paymentAnalytics.verifiedCount} verified payment(s)</span>
                  </div>
                  <div className="vdr-kpi-card" style={{ cursor: 'default' }}>
                    <span className="vdr-kpi-label">Confirmed Revenue</span>
                    <span className="vdr-kpi-value">{formatInr(paymentAnalytics.confirmedInr)}</span>
                    <span className="vdr-kpi-cta">Owner-confirmed stays</span>
                  </div>
                  <div className="vdr-kpi-card" style={{ cursor: 'default' }}>
                    <span className="vdr-kpi-label">Paid — Awaiting Confirm</span>
                    <span className="vdr-kpi-value">{formatInr(paymentAnalytics.awaitingConfirmInr)}</span>
                    <span className="vdr-kpi-cta">Requires owner approval</span>
                  </div>
                  <div className="vdr-kpi-card" style={{ cursor: 'default' }}>
                    <span className="vdr-kpi-label">Records in Window</span>
                    <span className="vdr-kpi-value">{paymentAnalytics.totalRecordsInRange}</span>
                    <span className="vdr-kpi-cta">Across all payment states</span>
                  </div>
                </div>

                <div className="vdr-chart-wrap">
                  {paymentAnalytics.bars.length === 0 ? (
                    <p className="vdr-panel-subtitle" style={{ textAlign: 'center', padding: '1.5rem 0' }}>
                      No payment or booking records in the selected IST date window.
                    </p>
                  ) : (
                    <>
                      <div className="vdr-chart-bars" role="img" aria-label="Date-filtered payment chart">
                        {paymentAnalytics.bars.map((bar) => {
                          const heightPct = Math.max(8, Math.round((bar.value / paymentAnalytics.maxVal) * 100));
                          return (
                            <div key={bar.dateStr} className="vdr-chart-col" title={`${bar.label}: ${paymentAnalytics.hasVerifiedRevenue ? formatInr(bar.value) : `${bar.count} bookings`}`}>
                              <span className="vdr-chart-val">
                                {paymentAnalytics.hasVerifiedRevenue ? formatInr(bar.value) : `${bar.count}`}
                              </span>
                              <div
                                className={`vdr-chart-bar ${paymentAnalytics.hasVerifiedRevenue ? '' : 'is-activity'}`}
                                style={{ height: `${heightPct}%` }}
                              />
                              <span className="vdr-chart-label">{bar.label}</span>
                            </div>
                          );
                        })}
                      </div>
                      <p style={{ margin: '0.5rem 0 0', fontSize: '0.75rem', color: '#68635B' }}>
                        {paymentAnalytics.hasVerifiedRevenue
                          ? 'Bar height represents verified INR captured per Asia/Kolkata date.'
                          : 'Bar height represents total reservations per Asia/Kolkata date (revenue excluded until payments are verified).'}
                      </p>
                    </>
                  )}
                </div>

                {/* Payment State Queue Filters */}
                <div className="vdr-chip-row">
                  {[
                    { key: 'ALL' as const, label: `All (${bookings.length})` },
                    { key: 'AWAITING_CONFIRMATION' as const, label: 'Paid — Awaiting Confirmation' },
                    { key: 'PENDING' as const, label: 'Pending / Submitted' },
                    { key: 'RECONCILIATION' as const, label: 'Reconciliation Required' },
                    { key: 'VERIFIED' as const, label: 'Verified' },
                    { key: 'FAILED_REJECTED' as const, label: 'Failed / Rejected' }
                  ].map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      className={`vdr-chip ${paymentFilter === tab.key ? 'is-active' : ''}`}
                      onClick={() => setPaymentFilter(tab.key)}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {filteredPaymentsList.length === 0 ? (
                  <p className="vdr-panel-subtitle" style={{ textAlign: 'center', padding: '1.5rem 0' }}>
                    No records match this payment filter.
                  </p>
                ) : (
                  <div className="vdr-booking-list">
                    {filteredPaymentsList.map((b) => {
                      const roomDetails = getBookingRoomDetails(b);
                      const payBadge = getPaymentStateLabel(b);
                      const isReconcile = b.bookingStatus === 'RECONCILIATION_REQUIRED';

                      return (
                        <article key={b._id} className="vdr-booking-row">
                          <div style={{ flex: '1 1 300px' }}>
                            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap', marginBottom: '0.3rem' }}>
                              <strong style={{ color: '#49382B', fontSize: '1.02rem' }}>{b.customerName}</strong>
                              <span className={`vdr-pill ${payBadge.tone}`}>{payBadge.label}</span>
                              <span className={`vdr-pill ${getBookingStatusPill(b.bookingStatus)}`}>
                                Booking: {b.bookingStatus.replace(/_/g, ' ')}
                              </span>
                            </div>

                            <div style={{ fontSize: '0.83rem', color: '#262521', fontWeight: 600 }}>
                              {roomDetails.roomLabel} • <span className="vdr-tabular">{formatInr(b.totalAmount)}</span>{' '}
                              ({b.paymentProvider || 'RAZORPAY'})
                            </div>

                            <div style={{ fontSize: '0.79rem', color: '#68635B', marginTop: '0.2rem' }}>
                              Booking ID: <strong>{b.bookingId}</strong> • Payment Ref:{' '}
                              <strong>{b.razorpayPaymentId || b.paymentReference || 'None'}</strong>
                              {b.razorpayOrderId ? ` • Order: ${b.razorpayOrderId}` : ''}
                            </div>
                          </div>

                          <div className="vdr-booking-actions">
                            <a href={`tel:${b.phone}`} className="vdr-btn vdr-btn-outline vdr-btn-sm">
                              Call
                            </a>
                            <button
                              type="button"
                              className="vdr-btn vdr-btn-outline vdr-btn-sm"
                              onClick={() => handleOpenBookingModal(b)}
                            >
                              Details
                            </button>
                            {isReconcile ? (
                              <>
                                <button
                                  type="button"
                                  className="vdr-btn vdr-btn-success vdr-btn-sm"
                                  onClick={() => void handleReconcile(b._id, 'RESOLVED_REASSIGNED')}
                                >
                                  Resolve &amp; Reassign
                                </button>
                                <button
                                  type="button"
                                  className="vdr-btn vdr-btn-danger vdr-btn-sm"
                                  onClick={() => void handleReconcile(b._id, 'RESOLVED_REFUND_NEEDED')}
                                >
                                  Mark Refund Needed
                                </button>
                              </>
                            ) : (
                              <>
                                {b.bookingStatus === 'PENDING_PAYMENT' && (
                                  <button
                                    type="button"
                                    className="vdr-btn vdr-btn-primary vdr-btn-sm"
                                    onClick={() => void handleVerifyPayment(b._id)}
                                  >
                                    Verify Payment
                                  </button>
                                )}
                                {b.bookingStatus !== 'CONFIRMED' && b.bookingStatus !== 'REJECTED' && (
                                  <button
                                    type="button"
                                    className="vdr-btn vdr-btn-success vdr-btn-sm"
                                    onClick={() => void handleConfirm(b._id)}
                                  >
                                    Confirm Stay
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}

          {/* ================================================================
              SECTION 4: ROOMS & PHOTOS
              ================================================================ */}
          {activeTab === 'rooms' && (
            <section className="vdr-panel" aria-labelledby="vdr-rooms-heading">
              <div className="vdr-panel-header">
                <div>
                  <h2 id="vdr-rooms-heading" className="vdr-panel-title">
                    Room &amp; Hall Inventory, Rates &amp; Cover Photos
                  </h2>
                  <p className="vdr-panel-subtitle">
                    Room 1, Room 2, Room 3 (Mini) &amp; Devotee Hall (Beds 1–5). Edits publish directly to the homepage &amp; /rooms.
                  </p>
                </div>
              </div>

              {loading && !inventory ? (
                <p className="vdr-panel-subtitle">Loading room inventory &amp; cover photos...</p>
              ) : fetchErrors.inventory || !inventory ? (
                <div className="vdr-banner vdr-banner-error" role="alert">
                  <div>
                    <strong>Failed to load rooms &amp; beds from backend:</strong>{' '}
                    {fetchErrors.inventory || 'Inventory API returned no data.'}
                  </div>
                  <button
                    type="button"
                    className="vdr-btn vdr-btn-danger vdr-btn-sm"
                    onClick={() => void fetchDashboardData()}
                  >
                    Retry
                  </button>
                </div>
              ) : (
                <>
                  <div className="vdr-rooms-catalog">
                    {inventory.accommodations.map((acc) => {
                      const slug = resolveUnitSlug(acc);
                      const photoSet = getUnitPhotoSet(acc);
                      const isHall = acc.type === 'HALL';
                      const unitKey =
                        slug === 'room-1' ? 'ROOM_1' : slug === 'room-2' ? 'ROOM_2' : 'ROOM_3';
                      const occ = isHall ? null : getUnitOccupancyState(unitKey, acc.active);

                      return (
                        <article key={acc._id} className="vdr-room-card">
                          <div className="vdr-room-cover">
                            <img
                              src={resolveMediaUrl(photoSet.primary.src1200)}
                              alt={photoSet.primary.alt}
                              loading="lazy"
                            />
                            <div className="vdr-room-cover-meta">
                              <span className="vdr-room-cover-tag vdr-tabular">
                                {formatInr(acc.pricePerDay)} / {isHall ? 'bed / 12h' : '12 hours'}
                              </span>
                              <span className="vdr-room-cover-tag">
                                {1 + photoSet.gallery.length} photo{photoSet.gallery.length > 0 ? 's' : ''}
                              </span>
                            </div>
                          </div>

                          <div className="vdr-room-body">
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                              <div>
                                <h3 style={{ margin: 0, fontSize: '1.18rem', color: '#49382B' }}>{acc.name}</h3>
                                <p style={{ margin: '0.2rem 0 0', fontSize: '0.8rem', color: '#68635B' }}>
                                  {acc.bathroomType} Bathroom •{' '}
                                  {isHall
                                    ? `${inventory.beds.length || 5} individually bookable beds`
                                    : `${acc.capacity.adults} Adults${acc.capacity.children ? ` + ${acc.capacity.children} Kids (<15)` : ''}`}
                                </p>
                              </div>
                              <span className={`vdr-pill ${acc.active ? 'vdr-pill-available' : 'vdr-pill-inactive'}`}>
                                {acc.active ? 'Active' : 'Maintenance'}
                              </span>
                            </div>

                            {occ && (
                              <div className="vdr-unit-box" style={{ fontSize: '0.78rem' }}>
                                Live status: <strong>{occ.state}</strong>
                                {occ.booking ? ` — ${occ.booking.customerName} (${occ.booking.bookingId})` : ''}
                              </div>
                            )}

                            <p style={{ margin: 0, fontSize: '0.83rem', color: '#262521', lineHeight: 1.5 }}>
                              {acc.description}
                            </p>

                            {Array.isArray(acc.amenities) && acc.amenities.length > 0 && (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                                {acc.amenities.map((item) => (
                                  <span
                                    key={item}
                                    style={{
                                      fontSize: '0.73rem',
                                      padding: '0.15rem 0.45rem',
                                      borderRadius: '3px',
                                      backgroundColor: '#F2ECE0',
                                      border: '1px solid #E8DFD0',
                                      color: '#49382B'
                                    }}
                                  >
                                    {item}
                                  </span>
                                ))}
                              </div>
                            )}

                            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: 'auto' }}>
                              <button
                                type="button"
                                data-testid={`edit-room-btn-${acc.slug || acc._id}`}
                                onClick={() =>
                                  editingRoomId === acc._id ? setEditingRoomId(null) : openRoomEditor(acc)
                                }
                                className="vdr-btn vdr-btn-gold"
                                style={{ flex: 1 }}
                              >
                                {editingRoomId === acc._id
                                  ? 'Close Editor'
                                  : 'Edit Details & Photos'}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleToggleInventory('accommodation', acc._id)}
                                className={`vdr-btn ${acc.active ? 'vdr-btn-danger' : 'vdr-btn-success'}`}
                              >
                                {acc.active ? 'Disable' : 'Enable'}
                              </button>
                            </div>

                            {editingRoomId === acc._id && (
                              <div
                                data-testid={`room-editor-${acc.slug || acc._id}`}
                                style={{
                                  marginTop: '0.5rem',
                                  padding: '0.9rem',
                                  backgroundColor: '#FAF8F5',
                                  border: '1px solid #D5C7B0',
                                  borderRadius: '4px',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: '0.8rem'
                                }}
                              >
                                {roomEditorErr && (
                                  <div className="vdr-banner vdr-banner-error" role="alert">
                                    {roomEditorErr}
                                  </div>
                                )}
                                {roomEditorMsg && (
                                  <div className="vdr-banner vdr-banner-success" role="status">
                                    {roomEditorMsg}
                                  </div>
                                )}

                                <div className="vdr-field">
                                  <label htmlFor={`edit-desc-${acc._id}`}>Room Description</label>
                                  <textarea
                                    id={`edit-desc-${acc._id}`}
                                    rows={3}
                                    className="vdr-input"
                                    value={editDescription}
                                    onChange={(e) => setEditDescription(e.target.value)}
                                  />
                                </div>

                                <div className="vdr-field">
                                  <label htmlFor={`edit-amenity-${acc._id}`}>Amenities</label>
                                  <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginBottom: '0.45rem' }}>
                                    {editAmenities.map((item, idx) => (
                                      <span
                                        key={`${item}-${idx}`}
                                        style={{
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '0.35rem',
                                          padding: '0.2rem 0.5rem',
                                          backgroundColor: '#FFFFFF',
                                          border: '1px solid #D5C7B0',
                                          borderRadius: '3px',
                                          fontSize: '0.75rem'
                                        }}
                                      >
                                        {item}
                                        <button
                                          type="button"
                                          aria-label={`Remove ${item}`}
                                          onClick={() =>
                                            setEditAmenities((prev) => prev.filter((_, i) => i !== idx))
                                          }
                                          style={{
                                            background: 'none',
                                            border: 'none',
                                            cursor: 'pointer',
                                            color: '#991B1B',
                                            padding: 0,
                                            fontWeight: 700
                                          }}
                                        >
                                          ×
                                        </button>
                                      </span>
                                    ))}
                                  </div>
                                  <div style={{ display: 'flex', gap: '0.45rem' }}>
                                    <input
                                      id={`edit-amenity-${acc._id}`}
                                      type="text"
                                      className="vdr-input"
                                      placeholder="Add amenity (e.g. Hot Water Geyser)"
                                      value={newAmenityInput}
                                      onChange={(e) => setNewAmenityInput(e.target.value)}
                                    />
                                    <button
                                      type="button"
                                      className="vdr-btn vdr-btn-outline vdr-btn-sm"
                                      onClick={() => {
                                        const clean = newAmenityInput.trim();
                                        if (clean && !editAmenities.includes(clean)) {
                                          setEditAmenities((prev) => [...prev, clean]);
                                          setNewAmenityInput('');
                                        }
                                      }}
                                    >
                                      Add
                                    </button>
                                  </div>
                                </div>

                                <div>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                                    <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#49382B' }}>
                                      Cover &amp; Gallery Photos ({editImages.length})
                                    </span>
                                    <label
                                      style={{
                                        padding: '0.32rem 0.7rem',
                                        fontSize: '0.74rem',
                                        fontWeight: 700,
                                        backgroundColor: '#161310',
                                        color: '#E2B857',
                                        borderRadius: '4px',
                                        cursor: uploadingPhoto ? 'wait' : 'pointer'
                                      }}
                                    >
                                      {uploadingPhoto ? 'Uploading...' : '+ Upload Photo'}
                                      <input
                                        type="file"
                                        accept="image/jpeg,image/png,image/webp"
                                        disabled={uploadingPhoto}
                                        onChange={(e) => {
                                          const file = e.target.files?.[0];
                                          e.target.value = '';
                                          void handleAddRoomPhoto(file);
                                        }}
                                        style={{ display: 'none' }}
                                      />
                                    </label>
                                  </div>

                                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(115px, 1fr))', gap: '0.55rem' }}>
                                    {editImages.map((imgUrl, idx) => {
                                      const isCover = (editCoverImage || editImages[0]) === imgUrl;
                                      return (
                                        <div
                                          key={`${imgUrl}-${idx}`}
                                          style={{
                                            border: isCover ? '2px solid #C59B43' : '1px solid #D5C7B0',
                                            borderRadius: '4px',
                                            backgroundColor: '#FFFFFF',
                                            padding: '0.3rem',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '0.3rem'
                                          }}
                                        >
                                          <img
                                            src={resolveMediaUrl(imgUrl)}
                                            alt={`${acc.name} photo ${idx + 1}`}
                                            style={{ width: '100%', aspectRatio: '16 / 10', objectFit: 'cover', borderRadius: '3px', display: 'block' }}
                                          />
                                          <div style={{ display: 'flex', gap: '0.25rem', flexWrap: 'wrap' }}>
                                            <button
                                              type="button"
                                              onClick={() => setEditCoverImage(imgUrl)}
                                              style={{
                                                flex: 1,
                                                padding: '0.2rem 0.35rem',
                                                fontSize: '0.67rem',
                                                fontWeight: 700,
                                                borderRadius: '3px',
                                                border: 'none',
                                                cursor: 'pointer',
                                                backgroundColor: isCover ? '#161310' : '#E8DFD0',
                                                color: isCover ? '#E2B857' : '#262521'
                                              }}
                                            >
                                              {isCover ? '★ Cover' : 'Set Cover'}
                                            </button>
                                            <label
                                              style={{
                                                padding: '0.2rem 0.35rem',
                                                fontSize: '0.67rem',
                                                fontWeight: 600,
                                                borderRadius: '3px',
                                                backgroundColor: '#F2ECE0',
                                                color: '#49382B',
                                                cursor: 'pointer'
                                              }}
                                            >
                                              Replace
                                              <input
                                                type="file"
                                                accept="image/jpeg,image/png,image/webp"
                                                disabled={uploadingPhoto}
                                                onChange={(e) => {
                                                  const file = e.target.files?.[0];
                                                  e.target.value = '';
                                                  void handleReplaceRoomPhoto(idx, file);
                                                }}
                                                style={{ display: 'none' }}
                                              />
                                            </label>
                                            {editImages.length > 1 && (
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  const remaining = editImages.filter((_, i) => i !== idx);
                                                  setEditImages(remaining);
                                                  if (isCover) setEditCoverImage(remaining[0] || '');
                                                }}
                                                style={{
                                                  padding: '0.2rem 0.35rem',
                                                  fontSize: '0.67rem',
                                                  fontWeight: 600,
                                                  borderRadius: '3px',
                                                  border: 'none',
                                                  backgroundColor: '#FEE2E2',
                                                  color: '#991B1B',
                                                  cursor: 'pointer'
                                                }}
                                              >
                                                Remove
                                              </button>
                                            )}
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  disabled={roomSaving || uploadingPhoto}
                                  onClick={() => void handleSaveRoomEditor(acc._id)}
                                  className="vdr-btn vdr-btn-primary"
                                >
                                  {roomSaving ? 'Saving Room Details & Photos...' : 'Save Room Details & Photos'}
                                </button>
                              </div>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>

                  {/* Individual Hall Beds Management */}
                  <h3 style={{ margin: '0 0 0.75rem', fontSize: '0.9rem', textTransform: 'uppercase', letterSpacing: '0.07em', color: '#49382B' }}>
                    Devotee Hall Single Beds (Individually Bookable • Beds 1–5)
                  </h3>
                  <div className="vdr-beds-board">
                    {inventory.beds.map((bed) => {
                      const occ = getUnitOccupancyState(`BED_${bed.bedNumber}`, bed.active);
                      return (
                        <div key={bed._id} className={`vdr-unit-card state-${occ.state.toLowerCase()}`}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <strong style={{ color: '#49382B' }}>Bed #{bed.bedNumber}</strong>
                            <span className={`vdr-pill ${bed.active ? 'vdr-pill-available' : 'vdr-pill-inactive'}`}>
                              {bed.active ? 'Active' : 'Locked'}
                            </span>
                          </div>
                          <div style={{ fontSize: '0.78rem', color: '#68635B' }}>
                            <span className="vdr-tabular">{formatInr(bed.pricePerDay)}</span> / 12h • Shared Bath
                          </div>
                          <div className="vdr-unit-box">
                            Status: <strong>{occ.state}</strong>
                            {occ.booking ? ` (${occ.booking.customerName})` : ''}
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleToggleInventory('bed', bed._id)}
                            className={`vdr-btn vdr-btn-sm ${bed.active ? 'vdr-btn-danger' : 'vdr-btn-success'}`}
                          >
                            {bed.active ? 'Block Bed' : 'Unblock Bed'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </section>
          )}

          {/* ================================================================
              SECTION 5: STAY CALENDAR (Asia/Kolkata)
              ================================================================ */}
          {activeTab === 'calendar' && (
            <section className="vdr-panel" aria-labelledby="vdr-cal-heading">
              <div className="vdr-panel-header">
                <div>
                  <h2 id="vdr-cal-heading" className="vdr-panel-title">
                    Stay Calendar ({monthHeading} — IST)
                  </h2>
                  <p className="vdr-panel-subtitle">
                    All arrivals, departures &amp; active stays calculated in Asia/Kolkata
                  </p>
                </div>

                <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  <select
                    aria-label="Filter calendar by room or bed"
                    className="vdr-input"
                    style={{ width: 'auto', minWidth: '170px' }}
                    value={calendarUnitFilter}
                    onChange={(e) => setCalendarUnitFilter(e.target.value)}
                  >
                    <option value="ALL">All Rooms &amp; Beds</option>
                    <option value="ROOM_1">Room 1</option>
                    <option value="ROOM_2">Room 2</option>
                    <option value="ROOM_3">Room 3 (Mini)</option>
                    <option value="HALL_ALL">Devotee Hall</option>
                    <option value="BED_1">Bed #1</option>
                    <option value="BED_2">Bed #2</option>
                    <option value="BED_3">Bed #3</option>
                    <option value="BED_4">Bed #4</option>
                    <option value="BED_5">Bed #5</option>
                  </select>
                  <button
                    type="button"
                    className="vdr-btn vdr-btn-outline vdr-btn-sm"
                    onClick={() =>
                      setCalendarMonth((prev) =>
                        prev.month === 0
                          ? { year: prev.year - 1, month: 11 }
                          : { year: prev.year, month: prev.month - 1 }
                      )
                    }
                  >
                    ← Prev
                  </button>
                  <button
                    type="button"
                    className="vdr-btn vdr-btn-outline vdr-btn-sm"
                    onClick={() => {
                      const [y, m] = todayIst.split('-').map(Number);
                      setCalendarMonth({ year: y, month: m - 1 });
                      setSelectedCalDate(todayIst);
                    }}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    className="vdr-btn vdr-btn-outline vdr-btn-sm"
                    onClick={() =>
                      setCalendarMonth((prev) =>
                        prev.month === 11
                          ? { year: prev.year + 1, month: 0 }
                          : { year: prev.year, month: prev.month + 1 }
                      )
                    }
                  >
                    Next →
                  </button>
                </div>
              </div>

              <div className="vdr-cal-layout">
                <div>
                  <div className="vdr-cal-grid" role="grid" aria-label={`Stay calendar ${monthHeading}`}>
                    {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                      <div key={d} className="vdr-cal-weekday">
                        {d}
                      </div>
                    ))}
                    {calendarDays.map((cell) => {
                      const inCount = calendarScopedBookings.filter(
                        (b) => getKolkataTodayString(new Date(b.checkIn)) === cell.dateStr
                      ).length;
                      const outCount = calendarScopedBookings.filter(
                        (b) => getKolkataTodayString(new Date(b.checkOut)) === cell.dateStr
                      ).length;
                      const stayCount = calendarScopedBookings.filter((b) => {
                        const inIst = getKolkataTodayString(new Date(b.checkIn));
                        const outIst = getKolkataTodayString(new Date(b.checkOut));
                        return inIst < cell.dateStr && outIst > cell.dateStr;
                      }).length;

                      return (
                        <button
                          key={cell.dateStr}
                          type="button"
                          onClick={() => setSelectedCalDate(cell.dateStr)}
                          className={`vdr-cal-day ${cell.isCurrentMonth ? '' : 'is-outside'} ${
                            cell.dateStr === todayIst ? 'is-today' : ''
                          } ${cell.dateStr === selectedCalDate ? 'is-selected' : ''}`}
                          aria-pressed={cell.dateStr === selectedCalDate}
                          aria-label={`${cell.dateStr}: ${inCount} arrivals, ${stayCount} occupied, ${outCount} departures`}
                        >
                          <span className="vdr-cal-num">{cell.dayNum}</span>
                          <span className="vdr-cal-markers">
                            {inCount > 0 && <span className="vdr-cal-dot in">In:{inCount}</span>}
                            {stayCount > 0 && <span className="vdr-cal-dot stay">Occ:{stayCount}</span>}
                            {outCount > 0 && <span className="vdr-cal-dot out">Out:{outCount}</span>}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Selected Day Agenda */}
                <div className="vdr-panel" style={{ backgroundColor: '#FFFFFF' }}>
                  <h3 style={{ margin: '0 0 0.25rem', fontSize: '1.08rem', color: '#49382B' }}>
                    {formatShortKolkataDay(selectedCalDate)} Schedule (IST)
                  </h3>
                  <p style={{ margin: '0 0 1rem', fontSize: '0.78rem', color: '#68635B' }}>
                    {selectedCalDate} • {selectedDayAgenda.arrivals.length} arrivals •{' '}
                    {selectedDayAgenda.staying.length} continuing stays • {selectedDayAgenda.departures.length} departures
                  </p>

                  {selectedDayAgenda.arrivals.length === 0 &&
                  selectedDayAgenda.staying.length === 0 &&
                  selectedDayAgenda.departures.length === 0 ? (
                    <p style={{ margin: 0, fontSize: '0.84rem', color: '#68635B' }}>
                      No arrivals, departures, or occupied stays on this date.
                    </p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                      {[
                        ...selectedDayAgenda.arrivals.map((b) => ({ type: 'Arrival', b, tone: 'vdr-pill-info' })),
                        ...selectedDayAgenda.staying.map((b) => ({ type: 'Occupied', b, tone: 'vdr-pill-available' })),
                        ...selectedDayAgenda.departures.map((b) => ({ type: 'Departure', b, tone: 'vdr-pill-held' }))
                      ].map(({ type, b, tone }) => {
                        const unit = getBookingRoomDetails(b);
                        return (
                          <div key={`${type}-${b._id}`} className="vdr-unit-box">
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
                              <span className={`vdr-pill ${tone}`}>{type}</span>
                              <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#49382B' }}>
                                {b.bookingId}
                              </span>
                            </div>
                            <div style={{ fontWeight: 700, color: '#262521', marginTop: '0.3rem' }}>
                              {b.customerName} — {unit.roomLabel}
                            </div>
                            <div style={{ fontSize: '0.75rem', color: '#68635B', marginTop: '0.15rem' }}>
                              {formatKolkataDateTime(b.checkIn)} → {formatKolkataDateTime(b.checkOut)}
                            </div>
                            <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.4rem' }}>
                              <button
                                type="button"
                                className="vdr-btn vdr-btn-outline vdr-btn-sm"
                                onClick={() => handleOpenBookingModal(b)}
                              >
                                Details
                              </button>
                              <a href={`tel:${b.phone}`} className="vdr-btn vdr-btn-primary vdr-btn-sm">
                                Call
                              </a>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* ================================================================
              SECTION 6: SETTINGS & SECURITY
              ================================================================ */}
          {activeTab === 'settings' && (
            <>
              <section className="vdr-panel" aria-labelledby="vdr-settings-heading">
                <div className="vdr-panel-header">
                  <div>
                    <h2 id="vdr-settings-heading" className="vdr-panel-title">
                      Property Contacts, GST &amp; Payment Configuration
                    </h2>
                    <p className="vdr-panel-subtitle">
                      Manage guest contact directory, GST rate, and UPI merchant display settings
                    </p>
                  </div>
                </div>

                {settingsStatusErr && (
                  <div className="vdr-banner vdr-banner-error" role="alert" style={{ marginBottom: '1rem' }}>
                    {settingsStatusErr}
                  </div>
                )}
                {settingsStatusMsg && (
                  <div className="vdr-banner vdr-banner-success" role="status" style={{ marginBottom: '1rem' }}>
                    {settingsStatusMsg}
                  </div>
                )}

                {!settings ? (
                  <p className="vdr-panel-subtitle">
                    {fetchErrors.settings || 'Loading property settings...'}
                  </p>
                ) : (
                  <form onSubmit={handleSaveSettings}>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                        gap: '1rem',
                        marginBottom: '1.1rem'
                      }}
                    >
                      <div className="vdr-field">
                        <label htmlFor="vdr-set-name">Property Title</label>
                        <input
                          id="vdr-set-name"
                          type="text"
                          className="vdr-input"
                          value={settings.propertyName || ''}
                          onChange={(e) => setSettings({ ...settings, propertyName: e.target.value })}
                        />
                      </div>
                      <div className="vdr-field">
                        <label htmlFor="vdr-set-phone">Desk Phone Numbers</label>
                        <input
                          id="vdr-set-phone"
                          type="text"
                          className="vdr-input"
                          value={settings.phone || ''}
                          onChange={(e) => setSettings({ ...settings, phone: e.target.value })}
                        />
                      </div>
                      <div className="vdr-field">
                        <label htmlFor="vdr-set-wa">WhatsApp Support Number</label>
                        <input
                          id="vdr-set-wa"
                          type="text"
                          className="vdr-input"
                          value={settings.whatsapp || ''}
                          onChange={(e) => setSettings({ ...settings, whatsapp: e.target.value })}
                        />
                      </div>
                      <div className="vdr-field">
                        <label htmlFor="vdr-set-map">Google Maps Pin URL</label>
                        <input
                          id="vdr-set-map"
                          type="url"
                          className="vdr-input"
                          value={settings.mapUrl || ''}
                          onChange={(e) => setSettings({ ...settings, mapUrl: e.target.value })}
                        />
                      </div>
                      <div className="vdr-field">
                        <label htmlFor="vdr-set-upi">UPI ID (Requires Step-Up Password if Edited)</label>
                        <input
                          id="vdr-set-upi"
                          type="text"
                          className="vdr-input"
                          value={settings.upiId || ''}
                          onChange={(e) => setSettings({ ...settings, upiId: e.target.value })}
                        />
                      </div>
                      <div className="vdr-field">
                        <label htmlFor="vdr-set-upiname">UPI Payee Name</label>
                        <input
                          id="vdr-set-upiname"
                          type="text"
                          className="vdr-input"
                          value={settings.upiName || ''}
                          onChange={(e) => setSettings({ ...settings, upiName: e.target.value })}
                        />
                      </div>
                    </div>

                    <div className="vdr-field" style={{ marginBottom: '1rem' }}>
                      <label htmlFor="vdr-set-address">Property Physical Address</label>
                      <textarea
                        id="vdr-set-address"
                        rows={2}
                        className="vdr-input"
                        value={settings.address || ''}
                        onChange={(e) => setSettings({ ...settings, address: e.target.value })}
                      />
                    </div>

                    <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap', marginBottom: '1.1rem' }}>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.88rem', fontWeight: 600 }}>
                        <input
                          type="checkbox"
                          checked={Boolean(settings.gstEnabled)}
                          onChange={(e) => setSettings({ ...settings, gstEnabled: e.target.checked })}
                        />
                        Enable GST on Bookings
                      </label>
                      {settings.gstEnabled && (
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                          <input
                            aria-label="GST percentage"
                            type="number"
                            className="vdr-input"
                            style={{ width: '84px' }}
                            value={settings.gstPercent ?? 12}
                            onChange={(e) => setSettings({ ...settings, gstPercent: Number(e.target.value) })}
                          />
                          <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>% GST</span>
                        </div>
                      )}
                    </div>

                    {isUpiModified && (
                      <div className="vdr-field" style={{ maxWidth: '340px', marginBottom: '1rem' }}>
                        <label htmlFor="vdr-stepup-pass">Owner Password (Required for UPI Change)</label>
                        <input
                          id="vdr-stepup-pass"
                          type="password"
                          className="vdr-input"
                          value={settingsStepUpPassword}
                          onChange={(e) => setSettingsStepUpPassword(e.target.value)}
                          required
                          autoComplete="current-password"
                        />
                      </div>
                    )}

                    <button type="submit" disabled={settingsSaving} className="vdr-btn vdr-btn-primary">
                      {settingsSaving ? 'Saving Settings...' : 'Save Property Settings'}
                    </button>
                  </form>
                )}
              </section>

              {/* Owner Password & Security */}
              <section className="vdr-panel" aria-labelledby="vdr-security-heading">
                <div className="vdr-panel-header">
                  <div>
                    <h2 id="vdr-security-heading" className="vdr-panel-title">
                      Owner Account &amp; Password Management
                    </h2>
                    <p className="vdr-panel-subtitle">
                      Account: <strong>{owner?.email || 'Not set'}</strong> • Role:{' '}
                      <strong>{owner?.role || 'OWNER'}</strong>{' '}
                      {owner?.isEmailVerified ? '(Email Verified)' : '(Email Unverified)'}
                    </p>
                  </div>
                  {owner && !owner.isEmailVerified && (
                    <button
                      type="button"
                      className="vdr-btn vdr-btn-outline vdr-btn-sm"
                      disabled={resendingVerification}
                      onClick={async () => {
                        setResendingVerification(true);
                        const res = await resendVerification();
                        setVerificationNotice(res.message);
                        setResendingVerification(false);
                      }}
                    >
                      {resendingVerification ? 'Sending...' : 'Send Email Verification'}
                    </button>
                  )}
                </div>

                {passwordStatusErr && (
                  <div className="vdr-banner vdr-banner-error" role="alert" style={{ marginBottom: '0.85rem' }}>
                    {passwordStatusErr}
                  </div>
                )}
                {passwordStatusMsg && (
                  <div className="vdr-banner vdr-banner-success" role="status" style={{ marginBottom: '0.85rem' }}>
                    {passwordStatusMsg}
                  </div>
                )}

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setPasswordStatusErr('');
                    setPasswordStatusMsg('');
                    if (newPasswordInput !== confirmNewPasswordInput) {
                      setPasswordStatusErr('New password and confirmation do not match.');
                      return;
                    }
                    setPasswordSaving(true);
                    try {
                      const res = await fetch(`${API_BASE}/admin/change-password`, {
                        method: 'POST',
                        headers: authHeaders(),
                        credentials: 'include',
                        body: JSON.stringify({
                          currentPassword: currentPasswordInput,
                          newPassword: newPasswordInput
                        })
                      });
                      const json = await res.json();
                      if (!res.ok || !json.success) {
                        setPasswordStatusErr(json.message || 'Unable to update owner password.');
                        return;
                      }
                      setPasswordStatusMsg(json.message || 'Password updated cleanly.');
                      setCurrentPasswordInput('');
                      setNewPasswordInput('');
                      setConfirmNewPasswordInput('');
                    } catch {
                      setPasswordStatusErr('Network error while updating password.');
                    } finally {
                      setPasswordSaving(false);
                    }
                  }}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                    gap: '0.85rem',
                    alignItems: 'end'
                  }}
                >
                  <div className="vdr-field">
                    <label htmlFor="vdr-cur-pw">Current Password</label>
                    <input
                      id="vdr-cur-pw"
                      type="password"
                      className="vdr-input"
                      value={currentPasswordInput}
                      onChange={(e) => setCurrentPasswordInput(e.target.value)}
                      required
                      autoComplete="current-password"
                    />
                  </div>
                  <div className="vdr-field">
                    <label htmlFor="vdr-new-pw">New Password (8+ chars, mixed, digit, symbol)</label>
                    <input
                      id="vdr-new-pw"
                      type="password"
                      className="vdr-input"
                      value={newPasswordInput}
                      onChange={(e) => setNewPasswordInput(e.target.value)}
                      required
                      minLength={8}
                      autoComplete="new-password"
                    />
                  </div>
                  <div className="vdr-field">
                    <label htmlFor="vdr-conf-pw">Confirm New Password</label>
                    <input
                      id="vdr-conf-pw"
                      type="password"
                      className="vdr-input"
                      value={confirmNewPasswordInput}
                      onChange={(e) => setConfirmNewPasswordInput(e.target.value)}
                      required
                      minLength={8}
                      autoComplete="new-password"
                    />
                  </div>
                  <button type="submit" className="vdr-btn vdr-btn-primary" disabled={passwordSaving}>
                    {passwordSaving ? 'Updating...' : 'Change Password'}
                  </button>
                </form>
              </section>

              <OwnerMfaPanel authHeaders={authHeaders} />
            </>
          )}
        </div>
      </div>

      {/* ====================================================================
          ACCESSIBLE BOOKING DETAILS MODAL (with PDF & QR Verification Flow)
          ==================================================================== */}
      {selectedBooking && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="vdr-modal-booking-title"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(22, 19, 16, 0.65)',
            zIndex: 1000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem'
          }}
          onClick={() => setSelectedBooking(null)}
        >
          <div
            className="vdr-panel"
            style={{
              maxWidth: '580px',
              width: '100%',
              backgroundColor: '#FFFDF9',
              maxHeight: '90vh',
              overflowY: 'auto',
              position: 'relative'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="vdr-panel-header">
              <div>
                <p className="vdr-eyebrow">Reservation Dossier</p>
                <h2 id="vdr-modal-booking-title" className="vdr-panel-title">
                  Booking {selectedBooking.bookingId}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close booking details"
                onClick={() => setSelectedBooking(null)}
                className="vdr-btn vdr-btn-outline vdr-btn-sm"
              >
                ✕ Close
              </button>
            </div>

            <div style={{ display: 'grid', gap: '0.55rem', fontSize: '0.88rem' }}>
              <div><strong>Guest Name:</strong> {selectedBooking.customerName}</div>
              <div>
                <strong>Phone:</strong>{' '}
                <a href={`tel:${selectedBooking.phone}`} style={{ color: '#49382B', fontWeight: 600 }}>
                  {selectedBooking.phone}
                </a>
              </div>
              <div><strong>Address:</strong> {selectedBooking.address}</div>
              <div><strong>Unit:</strong> {getBookingRoomDetails(selectedBooking).roomLabel}</div>
              <div><strong>Check-in (IST):</strong> {formatKolkataDateTime(selectedBooking.checkIn)}</div>
              <div><strong>Check-out (IST):</strong> {formatKolkataDateTime(selectedBooking.checkOut)}</div>
              <div>
                <strong>Guests:</strong> {selectedBooking.adults} Adults, {selectedBooking.children} Children
              </div>
              <div className="vdr-tabular">
                <strong>Fare Breakdown:</strong> Base {formatInr(selectedBooking.baseAmount)} + GST{' '}
                {formatInr(selectedBooking.gstAmount)} = <strong>{formatInr(selectedBooking.totalAmount)}</strong>
              </div>
              <div>
                <strong>Payment State:</strong> {getPaymentStateLabel(selectedBooking).label} (
                {selectedBooking.paymentStatus})
              </div>
              <div>
                <strong>Payment Ref:</strong>{' '}
                {selectedBooking.razorpayPaymentId || selectedBooking.paymentReference || 'None'}
              </div>
              <div><strong>Booking Status:</strong> {selectedBooking.bookingStatus}</div>
              <div><strong>Submitted (IST):</strong> {formatKolkataDateTime(selectedBooking.createdAt)}</div>
            </div>

            {selectedBooking.verificationToken && (
              <div className="vdr-unit-box" style={{ marginTop: '1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <strong style={{ color: '#49382B' }}>QR Verification Pass Available</strong>
                  <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="vdr-btn vdr-btn-outline vdr-btn-sm"
                      onClick={() => void handleVerifyQrPass(selectedBooking.verificationToken!)}
                    >
                      {qrCheckState?.loading ? 'Checking...' : 'Check Live QR Status'}
                    </button>
                    <a
                      href={`/verify/${encodeURIComponent(selectedBooking.verificationToken)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="vdr-btn vdr-btn-gold vdr-btn-sm"
                    >
                      Open QR Pass ↗
                    </a>
                  </div>
                </div>
                {qrCheckState && !qrCheckState.loading && (
                  <div style={{ marginTop: '0.45rem', fontSize: '0.8rem', color: qrCheckState.valid ? '#166534' : '#991B1B' }}>
                    <strong>{qrCheckState.statusLabel}</strong>
                    {qrCheckState.message ? ` — ${qrCheckState.message}` : ''}
                  </div>
                )}
              </div>
            )}

            <div style={{ marginTop: '1.25rem', display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              {selectedBooking.bookingStatus === 'CONFIRMED' &&
                selectedBooking.paymentStatus === 'VERIFIED' && (
                  <button
                    type="button"
                    disabled={downloadingBookingPdf}
                    onClick={async () => {
                      setDownloadingBookingPdf(true);
                      try {
                        await downloadBookingPdf({
                          bookingId: selectedBooking.bookingId,
                          authHeaders: authHeaders()
                        });
                      } finally {
                        setDownloadingBookingPdf(false);
                      }
                    }}
                    className="vdr-btn vdr-btn-gold"
                  >
                    {downloadingBookingPdf ? 'Preparing PDF...' : 'Download Booking PDF'}
                  </button>
                )}
              <a href={`tel:${selectedBooking.phone}`} className="vdr-btn vdr-btn-primary">
                Call Customer
              </a>
              <button
                type="button"
                onClick={() => setSelectedBooking(null)}
                className="vdr-btn vdr-btn-outline"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default OwnerDashboard;
