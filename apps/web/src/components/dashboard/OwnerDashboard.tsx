import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../../context/authContextStore';
import OwnerMfaPanel from './OwnerMfaPanel';
import { downloadBookingPdf } from '../../utils/bookingPdf';
import { API_BASE, resolveMediaUrl } from '../../utils/api';
import { mergeLiveAccommodations, type AccommodationItem } from '../../data/accommodations';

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
  accommodationId?: string | { _id?: string; name?: string; type?: string; description?: string; pricePerDay?: number };
  bedIds?: Array<string | { _id?: string; bedNumber?: number; pricePerDay?: number }>;
  baseAmount: number;
  gstAmount: number;
  totalAmount: number;
  paymentStatus: 'PENDING' | 'SUBMITTED' | 'VERIFIED' | 'REJECTED' | 'FAILED';
  paymentProvider?: string;
  paymentReference?: string;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  reconciliationStatus?: string;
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
  room1CurrentBooking?: {
    bookingId: string;
    customerName: string;
    phone: string;
    status: string;
    checkIn: string;
    checkOut: string;
  } | null;
  room2CurrentBooking?: {
    bookingId: string;
    customerName: string;
    phone: string;
    status: string;
    checkIn: string;
    checkOut: string;
  } | null;
  room3CurrentBooking?: {
    bookingId: string;
    customerName: string;
    phone: string;
    status: string;
    checkIn: string;
    checkOut: string;
  } | null;
  bedOccupancies?: Array<{
    _id: string;
    bedNumber: number;
    pricePerDay: number;
    active: boolean;
    isOccupied: boolean;
    currentBooking?: {
      bookingId: string;
      customerName: string;
      phone: string;
      status: string;
      checkIn: string;
      checkOut: string;
    } | null;
  }>;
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

const getBookingRoomDetails = (b: BookingRecord | null | undefined): { roomLabel: string; badgeColor: string; bgColor: string; borderColor: string; isHall: boolean } => {
  if (!b) return { roomLabel: 'N/A', badgeColor: '#6B7280', bgColor: '#F3F4F6', borderColor: '#E5E7EB', isHall: false };

  const acc = b.accommodationId;
  const accName = acc && typeof acc === 'object' ? acc.name : null;
  const isHall = b.accommodationType === 'HALL' || (acc && typeof acc === 'object' && acc.type === 'HALL');

  if (isHall) {
    if (Array.isArray(b.bedIds) && b.bedIds.length > 0) {
      const beds = b.bedIds
        .map((bed: string | { _id?: string; bedNumber?: number }) => {
          if (typeof bed === 'object' && bed !== null && 'bedNumber' in bed) {
            return `Bed #${bed.bedNumber}`;
          }
          if (typeof bed === 'string' && bed.startsWith('bed-')) {
            return `Bed #${bed.replace('bed-', '')}`;
          }
          return 'Bed';
        })
        .join(', ');
      return {
        roomLabel: `Shared Hall (${beds})`,
        badgeColor: '#0369A1',
        bgColor: '#E0F2FE',
        borderColor: '#BAE6FD',
        isHall: true
      };
    }
    return {
      roomLabel: 'Shared Hall (Bed Booking)',
      badgeColor: '#0369A1',
      bgColor: '#E0F2FE',
      borderColor: '#BAE6FD',
      isHall: true
    };
  }

  // Private room
  if (accName) {
    return {
      roomLabel: `Private Room (${accName})`,
      badgeColor: '#701A1E',
      bgColor: '#FDF2F2',
      borderColor: '#FECACA',
      isHall: false
    };
  }

  return {
    roomLabel: 'Private AC Room',
    badgeColor: '#701A1E',
    bgColor: '#FDF2F2',
    borderColor: '#FECACA',
    isHall: false
  };
};

const fileToValidatedImagePayload = async (
  file: File
): Promise<{ filename: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; dataBase64: string }> => {
  const allowedMimes = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const readAsDataUrl = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read selected image file.'));
      reader.readAsDataURL(blob);
    });

  // If image is small enough and already an approved MIME, upload raw bytes directly
  if (allowedMimes.has(file.type) && file.size <= 1.8 * 1024 * 1024) {
    const dataUrl = await readAsDataUrl(file);
    const commaIdx = dataUrl.indexOf(',');
    return {
      filename: file.name || 'room-photo.webp',
      mimeType: file.type as 'image/jpeg' | 'image/png' | 'image/webp',
      dataBase64: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl
    };
  }

  // Otherwise resize smoothly on canvas to fit persistent storage limits crisp at 1400px max width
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
  const [activeTab, setActiveTab] = useState<'bookings' | 'verification' | 'rooms' | 'calendar' | 'settings'>('bookings');
  
  // State
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [inventory, setInventory] = useState<InventoryData | null>(null);
  const [settings, setSettings] = useState<{
    propertyName?: string;
    phone?: string;
    whatsapp?: string;
    address?: string;
    checkInTime?: string;
    checkOutTime?: string;
    contactPhone?: string;
    whatsappNumber?: string;
    gstEnabled?: boolean;
    gstPercent?: number;
    saturdayMultiplier?: number;
    sundayMultiplier?: number;
    termsAndConditions?: string;
    upiId?: string;
    upiName?: string;
    mapUrl?: string;
  } | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [roomFilter, setRoomFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [resendingVerification, setResendingVerification] = useState(false);
  const [verificationNotice, setVerificationNotice] = useState('');
  
  // Detail Modal & Owner Security Password Form
  const [selectedBooking, setSelectedBooking] = useState<BookingRecord | null>(null);
  const [downloadingBookingPdf, setDownloadingBookingPdf] = useState(false);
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
    try {
      const headers = authHeaders();
      const [metricsRes, bookingsRes, invRes, settingsRes] = await Promise.all([
        fetch(`${API_BASE}/admin/dashboard`, { headers, credentials: 'include' }),
        fetch(`${API_BASE}/admin/bookings`, { headers, credentials: 'include' }),
        fetch(`${API_BASE}/admin/inventory`, { headers, credentials: 'include' }),
        fetch(`${API_BASE}/admin/settings`, { headers, credentials: 'include' })
      ]);

      const [metricsData, bookingsData, invData, settingsData] = await Promise.all([
        metricsRes.json(),
        bookingsRes.json(),
        invRes.json(),
        settingsRes.json()
      ]);

      if (metricsData.success) setMetrics(metricsData.data);
      if (bookingsData.success) setBookings(bookingsData.data);
      if (invData.success && invData.data) {
        setInventory({
          ...invData.data,
          accommodations: mergeLiveAccommodations(
            (invData.data.accommodations || []) as AccommodationItem[]
          )
        });
      }
      if (settingsData.success) setSettings(settingsData.data);
    } catch (err) {
      console.error('Failed to load dashboard data:', err);
    } finally {
      setLoading(false);
    }
  }, [token, authHeaders]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchDashboardData();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [fetchDashboardData]);

  // Actions
  const handleConfirm = async (id: string) => {
    if (!confirm('Confirm this booking? This will lock the room/beds for the guest.')) return;
    try {
      const res = await fetch(`${API_BASE}/admin/bookings/${id}/confirm`, {
        method: 'PATCH',
        headers: authHeaders(),
        credentials: 'include'
      });
      const data = await res.json();
      if (data.success) {
        alert(data.message);
        fetchDashboardData();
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
        alert('Payment verified! Booking moved to pending confirmation.');
        fetchDashboardData();
      } else {
        alert('Verification failed: ' + data.message);
      }
    } catch {
      alert('Error verifying payment.');
    }
  };

  const handleReject = async (id: string) => {
    const reason = prompt('Please enter the reason for rejecting this booking (optional):');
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
        alert('Booking rejected.');
        fetchDashboardData();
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
        ? 'Enter reconciliation note (e.g. Assigned to available Room/Bed):'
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
        alert(data.message || 'Booking reconciled.');
        fetchDashboardData();
      } else {
        alert('Reconciliation failed: ' + data.message);
      }
    } catch {
      alert('Error reconciling booking.');
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to permanently delete this booking record? This action cannot be undone.')) return;
    try {
      const res = await fetch(`${API_BASE}/admin/bookings/${id}`, {
        method: 'DELETE',
        headers: authHeaders(),
        credentials: 'include'
      });
      const data = await res.json();
      if (data.success) {
        alert('Booking deleted.');
        fetchDashboardData();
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
        fetchDashboardData();
      } else {
        alert('Update failed: ' + data.message);
      }
    } catch {
      alert('Error toggling inventory status.');
    }
  };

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

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch(`${API_BASE}/admin/settings`, {
        method: 'PUT',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify(settings)
      });
      const data = await res.json();
      if (data.success) {
        alert('Property settings updated successfully!');
        fetchDashboardData();
      } else {
        alert('Failed to update settings: ' + data.message);
      }
    } catch {
      alert('Error saving settings.');
    }
  };

  // Unit matching helper functions
  const isRoom1Booking = (b: BookingRecord) => {
    if (b.accommodationType !== 'PRIVATE_ROOM') return false;
    const accName = (b.accommodationId && typeof b.accommodationId === 'object' ? b.accommodationId.name : '') || '';
    return accName.toLowerCase().includes('room 1');
  };

  const isRoom2Booking = (b: BookingRecord) => {
    if (b.accommodationType !== 'PRIVATE_ROOM') return false;
    const accName = (b.accommodationId && typeof b.accommodationId === 'object' ? b.accommodationId.name : '') || '';
    return accName.toLowerCase().includes('room 2');
  };

  const isRoom3Booking = (b: BookingRecord) => {
    if (b.accommodationType !== 'PRIVATE_ROOM') return false;
    const accName = (b.accommodationId && typeof b.accommodationId === 'object' ? b.accommodationId.name : '') || '';
    return /room\s*3|mini/i.test(accName);
  };

  const hasBedNumber = (b: BookingRecord, bedNum: number) => {
    if (b.accommodationType !== 'HALL') return false;
    if (!Array.isArray(b.bedIds) || b.bedIds.length === 0) return false;
    return b.bedIds.some((bed: string | { _id?: string; bedNumber?: number }) => {
      if (typeof bed === 'object' && bed !== null && 'bedNumber' in bed) {
        return bed.bedNumber === bedNum;
      }
      if (typeof bed === 'string' && bed.startsWith('bed-')) {
        return bed === `bed-${bedNum}`;
      }
      return false;
    });
  };

  // Helper to get active occupant or upcoming booking for each of the 7 bookable units
  const getActiveUnitBooking = (unitKey: string) => {
    const now = new Date();
    // 1. Current confirmed occupant staying right now
    const currentOccupant = bookings.find((b) => {
      if (b.bookingStatus !== 'CONFIRMED') return false;
      const inDate = new Date(b.checkIn);
      const outDate = new Date(b.checkOut);
      if (inDate > now || outDate < now) return false;

      if (unitKey === 'ROOM_1') return isRoom1Booking(b);
      if (unitKey === 'ROOM_2') return isRoom2Booking(b);
      if (unitKey === 'ROOM_3') return isRoom3Booking(b);
      if (unitKey === 'BED_1') return hasBedNumber(b, 1);
      if (unitKey === 'BED_2') return hasBedNumber(b, 2);
      if (unitKey === 'BED_3') return hasBedNumber(b, 3);
      if (unitKey === 'BED_4') return hasBedNumber(b, 4);
      if (unitKey === 'BED_5') return hasBedNumber(b, 5);
      return false;
    });
    if (currentOccupant) return { booking: currentOccupant, state: 'OCCUPIED_NOW' as const };

    // 2. Awaiting confirmation / payment submitted
    const pendingPayment = bookings.find((b) => {
      if (!['PAYMENT_SUBMITTED', 'CONFIRMATION_PENDING'].includes(b.bookingStatus)) return false;
      const outDate = new Date(b.checkOut);
      if (outDate < now) return false;

      if (unitKey === 'ROOM_1') return isRoom1Booking(b);
      if (unitKey === 'ROOM_2') return isRoom2Booking(b);
      if (unitKey === 'ROOM_3') return isRoom3Booking(b);
      if (unitKey === 'BED_1') return hasBedNumber(b, 1);
      if (unitKey === 'BED_2') return hasBedNumber(b, 2);
      if (unitKey === 'BED_3') return hasBedNumber(b, 3);
      if (unitKey === 'BED_4') return hasBedNumber(b, 4);
      if (unitKey === 'BED_5') return hasBedNumber(b, 5);
      return false;
    });
    if (pendingPayment) return { booking: pendingPayment, state: 'PAYMENT_PENDING' as const };

    // 3. Next upcoming confirmed stay
    const upcomingStay = bookings.find((b) => {
      if (b.bookingStatus !== 'CONFIRMED') return false;
      const inDate = new Date(b.checkIn);
      if (inDate <= now) return false;

      if (unitKey === 'ROOM_1') return isRoom1Booking(b);
      if (unitKey === 'ROOM_2') return isRoom2Booking(b);
      if (unitKey === 'ROOM_3') return isRoom3Booking(b);
      if (unitKey === 'BED_1') return hasBedNumber(b, 1);
      if (unitKey === 'BED_2') return hasBedNumber(b, 2);
      if (unitKey === 'BED_3') return hasBedNumber(b, 3);
      if (unitKey === 'BED_4') return hasBedNumber(b, 4);
      if (unitKey === 'BED_5') return hasBedNumber(b, 5);
      return false;
    });
    if (upcomingStay) return { booking: upcomingStay, state: 'UPCOMING_CONFIRMED' as const };

    return null;
  };

  // Filter Bookings by status, room/bed unit, and search term
  const filteredBookings = bookings.filter((b) => {
    const matchesStatus = statusFilter === 'ALL' || b.bookingStatus === statusFilter;
    
    let matchesRoom = true;
    if (roomFilter === 'ROOM_1') matchesRoom = isRoom1Booking(b);
    else if (roomFilter === 'ROOM_2') matchesRoom = isRoom2Booking(b);
    else if (roomFilter === 'ROOM_3') matchesRoom = isRoom3Booking(b);
    else if (roomFilter === 'HALL_ALL') matchesRoom = b.accommodationType === 'HALL';
    else if (roomFilter === 'BED_1') matchesRoom = hasBedNumber(b, 1);
    else if (roomFilter === 'BED_2') matchesRoom = hasBedNumber(b, 2);
    else if (roomFilter === 'BED_3') matchesRoom = hasBedNumber(b, 3);
    else if (roomFilter === 'BED_4') matchesRoom = hasBedNumber(b, 4);
    else if (roomFilter === 'BED_5') matchesRoom = hasBedNumber(b, 5);

    const query = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !query ||
      b.customerName.toLowerCase().includes(query) ||
      b.phone.includes(query) ||
      b.bookingId.toLowerCase().includes(query) ||
      (b.paymentReference && b.paymentReference.toLowerCase().includes(query));
    return matchesStatus && matchesRoom && matchesSearch;
  });

  return (
    <div className="animate-fade-in" style={{ backgroundColor: '#FAF6F0', minHeight: '90vh', padding: '1.5rem 1rem' }}>
      <div style={{ maxWidth: '1240px', margin: '0 auto' }}>
        
        {/* Top Control Bar */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            backgroundColor: '#FFFDF9',
            padding: '1rem 1.5rem',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-color)',
            marginBottom: '1.5rem',
            flexWrap: 'wrap',
            gap: '1rem'
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <span style={{ fontSize: '1.25rem' }}>🛕</span>
              <h1 style={{ fontSize: '1.35rem', margin: 0, color: 'var(--color-primary)' }}>
                Owner Management Portal
              </h1>
            </div>
            <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
              Logged in as <strong>{owner?.username}</strong> ({owner?.email})
              {owner?.isEmailVerified ? (
                <span style={{ color: '#16A34A', fontSize: '0.75rem', fontWeight: 700, marginLeft: '0.5rem', backgroundColor: '#DCFCE7', padding: '0.15rem 0.5rem', borderRadius: '4px' }}>
                  ✓ Email Verified
                </span>
              ) : (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', marginLeft: '0.5rem' }}>
                  <span style={{ color: '#D97706', fontSize: '0.75rem', fontWeight: 700, backgroundColor: '#FEF3C7', padding: '0.15rem 0.5rem', borderRadius: '4px' }}>
                    ⚠️ Email Unverified
                  </span>
                  <button
                    type="button"
                    disabled={resendingVerification}
                    onClick={async () => {
                      setResendingVerification(true);
                      const res = await resendVerification();
                      setVerificationNotice(res.message);
                      setResendingVerification(false);
                      setTimeout(() => setVerificationNotice(''), 6000);
                    }}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--color-primary)',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      textDecoration: 'underline'
                    }}
                  >
                    {resendingVerification ? 'Sending...' : 'Resend Verification Link'}
                  </button>
                </span>
              )}
            </p>
            {verificationNotice && (
              <div style={{ marginTop: '0.4rem', fontSize: '0.8rem', color: '#166534', backgroundColor: '#F0FDF4', padding: '0.25rem 0.6rem', borderRadius: '4px', border: '1px solid #BBF7D0' }}>
                ℹ️ {verificationNotice}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
            <button
              onClick={() => setIsDashboardActive(false)}
              className="btn btn-secondary"
              style={{ fontSize: '0.85rem', padding: '0.5rem 1rem' }}
            >
              👁️ View Public Website
            </button>
            <button
              onClick={fetchDashboardData}
              className="btn"
              style={{ fontSize: '0.85rem', padding: '0.5rem 1rem', backgroundColor: '#E2E8F0', color: '#2D3748' }}
              title="Refresh records"
            >
              🔄 Refresh
            </button>
            <button
              onClick={logout}
              className="btn"
              style={{ fontSize: '0.85rem', padding: '0.5rem 1rem', backgroundColor: '#FEE2E2', color: '#991B1B' }}
            >
              Logout
            </button>
          </div>
        </div>

        {/* 9 Key Operational Metrics Widgets */}
        {metrics && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: '1rem',
              marginBottom: '1.5rem'
            }}
          >
            <div className="card" style={{ padding: '1rem', borderLeft: '4px solid var(--color-primary)' }}>
              <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 600 }}>Total Bookings</span>
              <p style={{ fontSize: '1.75rem', fontWeight: 700, color: 'var(--color-primary)', marginTop: '0.25rem' }}>{metrics.totalBookings}</p>
            </div>
            <div className="card" style={{ padding: '1rem', borderLeft: '4px solid #2563EB' }}>
              <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 600 }}>Today's Check-ins</span>
              <p style={{ fontSize: '1.75rem', fontWeight: 700, color: '#2563EB', marginTop: '0.25rem' }}>{metrics.checkIns}</p>
            </div>
            <div className="card" style={{ padding: '1rem', borderLeft: '4px solid #64748B' }}>
              <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 600 }}>Today's Check-outs</span>
              <p style={{ fontSize: '1.75rem', fontWeight: 700, color: '#64748B', marginTop: '0.25rem' }}>{metrics.checkOuts}</p>
            </div>
            <div className="card" style={{ padding: '1rem', borderLeft: '4px solid #D97706' }}>
              <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 600 }}>Pending Payments</span>
              <p style={{ fontSize: '1.75rem', fontWeight: 700, color: '#D97706', marginTop: '0.25rem' }}>{metrics.pendingPayments}</p>
            </div>
            <div className="card" style={{ padding: '1rem', borderLeft: '4px solid #7C3AED' }}>
              <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 600 }}>Awaiting Confirmation</span>
              <p style={{ fontSize: '1.75rem', fontWeight: 700, color: '#7C3AED', marginTop: '0.25rem' }}>{metrics.pendingConfirmations}</p>
            </div>
            <div className="card" style={{ padding: '1rem', borderLeft: '4px solid #15803D' }}>
              <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 600 }}>Confirmed Bookings</span>
              <p style={{ fontSize: '1.75rem', fontWeight: 700, color: '#15803D', marginTop: '0.25rem' }}>{metrics.confirmedBookings}</p>
            </div>
            <div className="card" style={{ padding: '1rem', borderLeft: `4px solid ${metrics.room1Available ? '#15803D' : '#B91C1C'}` }}>
              <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 600 }}>Room 1 Status</span>
              <p style={{ fontSize: '1.1rem', fontWeight: 700, color: metrics.room1Available ? '#15803D' : '#B91C1C', marginTop: '0.5rem' }}>
                {metrics.room1Available ? '🟢 Available' : '🔴 Occupied/Held'}
              </p>
            </div>
            <div className="card" style={{ padding: '1rem', borderLeft: `4px solid ${metrics.room2Available ? '#15803D' : '#B91C1C'}` }}>
              <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 600 }}>Room 2 Status</span>
              <p style={{ fontSize: '1.1rem', fontWeight: 700, color: metrics.room2Available ? '#15803D' : '#B91C1C', marginTop: '0.5rem' }}>
                {metrics.room2Available ? '🟢 Available' : '🔴 Occupied/Held'}
              </p>
            </div>
            <div className="card" style={{ padding: '1rem', borderLeft: `4px solid ${metrics.room3Available ? '#15803D' : '#B91C1C'}` }}>
              <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 600 }}>Room 3 (Mini)</span>
              <p style={{ fontSize: '1.1rem', fontWeight: 700, color: metrics.room3Available ? '#15803D' : '#B91C1C', marginTop: '0.5rem' }}>
                {metrics.room3Available ? '🟢 Available' : '🔴 Occupied/Held'}
              </p>
            </div>
            <div className="card" style={{ padding: '1rem', borderLeft: '4px solid var(--color-secondary)' }}>
              <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 600 }}>Hall Beds Free</span>
              <p style={{ fontSize: '1.75rem', fontWeight: 700, color: 'var(--color-secondary)', marginTop: '0.25rem' }}>
                {metrics.hallBedsAvailable} / {metrics.totalHallBeds}
              </p>
            </div>
          </div>
        )}

        {/* ==================================================== */}
        {/* LIVE ROOM & BED OCCUPANCY BOARD (What Customers Can Book & What They Booked) */}
        {/* ==================================================== */}
        <div style={{ backgroundColor: '#FFFDF9', borderRadius: '14px', border: '1.5px solid var(--border-color)', padding: '1.5rem', marginBottom: '1.75rem', boxShadow: '0 4px 16px rgba(0,0,0,0.03)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1.25rem', borderBottom: '1px solid #F1F5F9', paddingBottom: '0.85rem' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: '1.25rem', color: 'var(--color-primary)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <span>🛕</span> Live Room & Bed Booking Board
              </h2>
              <p style={{ margin: '0.25rem 0 0 0', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                Overview of what units customers can book (Room 1, Room 2, Room 3 Mini &amp; Hall Beds 1–5) and real-time live customer occupancy.
              </p>
            </div>
            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', fontSize: '0.78rem', fontWeight: 700 }}>
              <span style={{ backgroundColor: '#DCFCE7', color: '#166534', padding: '0.2rem 0.55rem', borderRadius: '4px', border: '1px solid #BBF7D0' }}>
                🟢 Open to Book
              </span>
              <span style={{ backgroundColor: '#FEE2E2', color: '#991B1B', padding: '0.2rem 0.55rem', borderRadius: '4px', border: '1px solid #FECACA' }}>
                🔴 Occupied Now
              </span>
              <span style={{ backgroundColor: '#FEF3C7', color: '#92400E', padding: '0.2rem 0.55rem', borderRadius: '4px', border: '1px solid #FDE68A' }}>
                🟡 Payment Pending
              </span>
              <span style={{ backgroundColor: '#DBEAFE', color: '#1E40AF', padding: '0.2rem 0.55rem', borderRadius: '4px', border: '1px solid #BFDBFE' }}>
                🔵 Upcoming Stay
              </span>
            </div>
          </div>

          {/* Section A: Private Rooms (Room 1, Room 2 & Room 3 Mini) */}
          <div style={{ marginBottom: '1.25rem' }}>
            <h3 style={{ fontSize: '0.9rem', color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em', margin: '0 0 0.75rem 0', fontWeight: 700 }}>
              Private Rooms (3 Units • ₹700 – ₹1,000 / 12h)
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '1rem' }}>
              {[
                { key: 'ROOM_1' as const, name: 'Room 1', price: 1000, desc: 'Private Suite • Attached Bath • Max 2 Adults + 2 Kids' },
                { key: 'ROOM_2' as const, name: 'Room 2', price: 1000, desc: 'Private Suite • Attached Bath • Max 2 Adults + 2 Kids' },
                { key: 'ROOM_3' as const, name: 'Room 3 (Mini)', price: 700, desc: 'Compact Room • Shared Bath • Max 2 Adults' }
              ].map(room => {
                const activeData = getActiveUnitBooking(room.key);
                const b = activeData?.booking;
                const state = activeData?.state;

                return (
                  <div
                    key={room.key}
                    style={{
                      padding: '1.25rem',
                      borderRadius: '10px',
                      backgroundColor: '#FFFFFF',
                      border: `1.5px solid ${
                        state === 'OCCUPIED_NOW' ? '#F87171' : state === 'PAYMENT_PENDING' ? '#FBBF24' : state === 'UPCOMING_CONFIRMED' ? '#60A5FA' : '#86EFAC'
                      }`,
                      boxShadow: '0 2px 8px rgba(0,0,0,0.02)'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.5rem' }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                          <span style={{ fontSize: '1.25rem' }}>🛏️</span>
                          <h4 style={{ margin: 0, fontSize: '1.1rem', color: 'var(--color-primary)' }}>{room.name}</h4>
                        </div>
                        <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{room.desc}</span>
                      </div>
                      <span style={{
                        fontSize: '0.75rem',
                        fontWeight: 700,
                        padding: '0.2rem 0.55rem',
                        borderRadius: '6px',
                        backgroundColor: state === 'OCCUPIED_NOW' ? '#FEE2E2' : state === 'PAYMENT_PENDING' ? '#FEF3C7' : state === 'UPCOMING_CONFIRMED' ? '#EFF6FF' : '#DCFCE7',
                        color: state === 'OCCUPIED_NOW' ? '#991B1B' : state === 'PAYMENT_PENDING' ? '#92400E' : state === 'UPCOMING_CONFIRMED' ? '#1E40AF' : '#166534'
                      }}>
                        {state === 'OCCUPIED_NOW' ? '🔴 OCCUPIED NOW' : state === 'PAYMENT_PENDING' ? '🟡 PAYMENT PENDING' : state === 'UPCOMING_CONFIRMED' ? '🔵 UPCOMING CONFIRMED' : '🟢 OPEN TO BOOK'}
                      </span>
                    </div>

                    {/* What customer booked info */}
                    {b ? (
                      <div style={{ marginTop: '0.75rem', padding: '0.75rem', backgroundColor: '#F8FAFC', borderRadius: '8px', border: '1px solid #E2E8F0', fontSize: '0.85rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                          <strong style={{ fontSize: '0.92rem', color: 'var(--text-main)' }}>{b.customerName}</strong>
                          <a href={`tel:${b.phone}`} style={{ fontSize: '0.8rem', color: 'var(--color-primary)', textDecoration: 'none', fontWeight: 600 }}>
                            📞 {b.phone}
                          </a>
                        </div>
                        <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem', marginBottom: '0.25rem' }}>
                          ID: <strong>{b.bookingId}</strong> • Amount: <strong>₹{b.totalAmount}</strong>
                        </div>
                        <div style={{ color: '#475569', fontSize: '0.8rem', marginBottom: '0.5rem' }}>
                          Stay: {new Date(b.checkIn).toLocaleString()} → {new Date(b.checkOut).toLocaleString()}
                        </div>
                        <div style={{ display: 'flex', gap: '0.5rem' }}>
                          <button
                            type="button"
                            onClick={() => setSelectedBooking(b)}
                            className="btn"
                            style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem', backgroundColor: '#F1F5F9', color: '#334155' }}
                          >
                            🔍 Details
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTab('bookings');
                              setRoomFilter(room.key);
                            }}
                            className="btn btn-secondary"
                            style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem' }}
                          >
                            📋 View Bookings
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div style={{ marginTop: '0.75rem', padding: '0.75rem', backgroundColor: '#F0FDF4', borderRadius: '8px', border: '1px solid #DCFCE7', fontSize: '0.82rem', color: '#166534' }}>
                        <p style={{ margin: 0, fontWeight: 600 }}>✅ Available for Online Devotee Booking</p>
                        <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.78rem', color: '#15803D' }}>Rent: ₹{room.price} per 12-hour block</p>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveTab('bookings');
                            setRoomFilter(room.key);
                          }}
                          style={{
                            marginTop: '0.5rem',
                            background: 'none',
                            border: '1px solid #86EFAC',
                            padding: '0.2rem 0.5rem',
                            borderRadius: '4px',
                            fontSize: '0.75rem',
                            fontWeight: 600,
                            color: '#166534',
                            cursor: 'pointer'
                          }}
                        >
                          View Past Bookings
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section B: Shared Hall Beds (Beds 1 to 5) */}
          <div>
            <h3 style={{ fontSize: '0.9rem', color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em', margin: '0 0 0.75rem 0', fontWeight: 700 }}>
              Shared Hall Single Beds (5 Units • ₹300 / bed / 12h)
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.75rem' }}>
              {[1, 2, 3, 4, 5].map(bedNum => {
                const bedKey = `BED_${bedNum}` as const;
                const activeData = getActiveUnitBooking(bedKey);
                const b = activeData?.booking;
                const state = activeData?.state;

                return (
                  <div
                    key={bedNum}
                    style={{
                      padding: '1rem',
                      borderRadius: '10px',
                      backgroundColor: '#FFFFFF',
                      border: `1.5px solid ${
                        state === 'OCCUPIED_NOW' ? '#F87171' : state === 'PAYMENT_PENDING' ? '#FBBF24' : state === 'UPCOMING_CONFIRMED' ? '#60A5FA' : '#86EFAC'
                      }`,
                      boxShadow: '0 2px 6px rgba(0,0,0,0.02)'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                        <span style={{ fontSize: '1.15rem' }}>🛌</span>
                        <h4 style={{ margin: 0, fontSize: '0.98rem', color: '#0369A1' }}>Bed #{bedNum}</h4>
                      </div>
                      <span style={{
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        padding: '0.15rem 0.45rem',
                        borderRadius: '4px',
                        backgroundColor: state === 'OCCUPIED_NOW' ? '#FEE2E2' : state === 'PAYMENT_PENDING' ? '#FEF3C7' : state === 'UPCOMING_CONFIRMED' ? '#EFF6FF' : '#DCFCE7',
                        color: state === 'OCCUPIED_NOW' ? '#991B1B' : state === 'PAYMENT_PENDING' ? '#92400E' : state === 'UPCOMING_CONFIRMED' ? '#1E40AF' : '#166534'
                      }}>
                        {state === 'OCCUPIED_NOW' ? '🔴 OCCUPIED' : state === 'PAYMENT_PENDING' ? '🟡 PENDING' : state === 'UPCOMING_CONFIRMED' ? '🔵 RESERVED' : '🟢 OPEN'}
                      </span>
                    </div>

                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
                      ₹300/12h • Shared Bathroom
                    </div>

                    {b ? (
                      <div style={{ padding: '0.55rem', backgroundColor: '#F8FAFC', borderRadius: '6px', border: '1px solid #E2E8F0', fontSize: '0.8rem' }}>
                        <div style={{ fontWeight: 700, color: 'var(--text-main)', marginBottom: '0.15rem' }}>{b.customerName}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.15rem' }}>
                          ID: {b.bookingId}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: '#475569', marginBottom: '0.35rem' }}>
                          {new Date(b.checkIn).toLocaleDateString()}
                        </div>
                        <div style={{ display: 'flex', gap: '0.35rem' }}>
                          <button
                            type="button"
                            onClick={() => setSelectedBooking(b)}
                            style={{
                              padding: '0.2rem 0.45rem',
                              fontSize: '0.72rem',
                              backgroundColor: '#E2E8F0',
                              border: 'none',
                              borderRadius: '4px',
                              cursor: 'pointer',
                              fontWeight: 600
                            }}
                          >
                            Details
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTab('bookings');
                              setRoomFilter(bedKey);
                            }}
                            style={{
                              padding: '0.2rem 0.45rem',
                              fontSize: '0.72rem',
                              backgroundColor: '#E0F2FE',
                              color: '#0369A1',
                              border: '1px solid #BAE6FD',
                              borderRadius: '4px',
                              cursor: 'pointer',
                              fontWeight: 600
                            }}
                          >
                            Filter
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div style={{ padding: '0.55rem', backgroundColor: '#F0FDF4', borderRadius: '6px', border: '1px solid #DCFCE7', fontSize: '0.78rem', color: '#166534' }}>
                        <span style={{ fontWeight: 600 }}>Available to book</span>
                        <div style={{ marginTop: '0.35rem' }}>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTab('bookings');
                              setRoomFilter(bedKey);
                            }}
                            style={{
                              background: 'none',
                              border: '1px solid #86EFAC',
                              padding: '0.15rem 0.4rem',
                              borderRadius: '4px',
                              fontSize: '0.7rem',
                              fontWeight: 600,
                              color: '#166534',
                              cursor: 'pointer'
                            }}
                          >
                            Past History
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div
          style={{
            display: 'flex',
            gap: '0.5rem',
            borderBottom: '2px solid var(--border-color)',
            marginBottom: '1.5rem',
            overflowX: 'auto',
            paddingBottom: '0.25rem'
          }}
        >
          <button
            onClick={() => setActiveTab('bookings')}
            style={{
              padding: '0.65rem 1.25rem',
              fontWeight: 600,
              fontSize: '0.9rem',
              borderRadius: 'var(--radius-sm) var(--radius-sm) 0 0',
              border: 'none',
              cursor: 'pointer',
              backgroundColor: activeTab === 'bookings' ? 'var(--color-primary)' : 'transparent',
              color: activeTab === 'bookings' ? '#FFFFFF' : 'var(--text-muted)'
            }}
          >
            📋 All Bookings ({bookings.length})
          </button>
          <button
            onClick={() => setActiveTab('verification')}
            style={{
              padding: '0.65rem 1.25rem',
              fontWeight: 600,
              fontSize: '0.9rem',
              borderRadius: 'var(--radius-sm) var(--radius-sm) 0 0',
              border: 'none',
              cursor: 'pointer',
              backgroundColor: activeTab === 'verification' ? 'var(--color-primary)' : 'transparent',
              color: activeTab === 'verification' ? '#FFFFFF' : 'var(--text-muted)'
            }}
          >
            💳 Payment Verification ({bookings.filter(b => b.bookingStatus === 'PAYMENT_SUBMITTED' || b.bookingStatus === 'CONFIRMATION_PENDING' || b.bookingStatus === 'RECONCILIATION_REQUIRED').length})
          </button>
          <button
            onClick={() => setActiveTab('rooms')}
            style={{
              padding: '0.65rem 1.25rem',
              fontWeight: 600,
              fontSize: '0.9rem',
              borderRadius: 'var(--radius-sm) var(--radius-sm) 0 0',
              border: 'none',
              cursor: 'pointer',
              backgroundColor: activeTab === 'rooms' ? 'var(--color-primary)' : 'transparent',
              color: activeTab === 'rooms' ? '#FFFFFF' : 'var(--text-muted)'
            }}
          >
            🛏️ Room & Bed Inventory
          </button>
          <button
            onClick={() => setActiveTab('calendar')}
            style={{
              padding: '0.65rem 1.25rem',
              fontWeight: 600,
              fontSize: '0.9rem',
              borderRadius: 'var(--radius-sm) var(--radius-sm) 0 0',
              border: 'none',
              cursor: 'pointer',
              backgroundColor: activeTab === 'calendar' ? 'var(--color-primary)' : 'transparent',
              color: activeTab === 'calendar' ? '#FFFFFF' : 'var(--text-muted)'
            }}
          >
            📅 Stay Calendar
          </button>
          <button
            onClick={() => setActiveTab('settings')}
            style={{
              padding: '0.65rem 1.25rem',
              fontWeight: 600,
              fontSize: '0.9rem',
              borderRadius: 'var(--radius-sm) var(--radius-sm) 0 0',
              border: 'none',
              cursor: 'pointer',
              backgroundColor: activeTab === 'settings' ? 'var(--color-primary)' : 'transparent',
              color: activeTab === 'settings' ? '#FFFFFF' : 'var(--text-muted)'
            }}
          >
            ⚙️ Property Settings
          </button>
        </div>

        {/* Tab 1: Bookings Management */}
        {activeTab === 'bookings' && (
          <div className="card" style={{ padding: '1.5rem', backgroundColor: '#FFFDF9' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem' }}>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <input
                  type="text"
                  placeholder="Search devotee name, phone, UTR, ID..."
                  className="input-field"
                  style={{ width: '250px' }}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                <select
                  className="input-field"
                  style={{ width: '220px', fontWeight: 600, color: 'var(--text-main)' }}
                  value={roomFilter}
                  onChange={(e) => setRoomFilter(e.target.value)}
                >
                  <option value="ALL">All Rooms &amp; Beds (8 Units)</option>
                  <option value="ROOM_1">🛏️ Room 1 (Private • ₹1,000)</option>
                  <option value="ROOM_2">🛏️ Room 2 (Private • ₹1,000)</option>
                  <option value="ROOM_3">🛏️ Room 3 (Mini • ₹700)</option>
                  <option value="HALL_ALL">🛌 Shared Hall (All Beds)</option>
                  <option value="BED_1">🛌 Hall Bed #1</option>
                  <option value="BED_2">🛌 Hall Bed #2</option>
                  <option value="BED_3">🛌 Hall Bed #3</option>
                  <option value="BED_4">🛌 Hall Bed #4</option>
                  <option value="BED_5">🛌 Hall Bed #5</option>
                </select>
                <select
                  className="input-field"
                  style={{ width: '170px' }}
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="ALL">All Statuses</option>
                  <option value="PAYMENT_SUBMITTED">Payment Submitted</option>
                  <option value="CONFIRMATION_PENDING">Confirmation Pending (Paid)</option>
                  <option value="RECONCILIATION_REQUIRED">Reconciliation Required</option>
                  <option value="CONFIRMED">Confirmed</option>
                  <option value="PENDING_PAYMENT">Pending Payment</option>
                  <option value="REJECTED">Rejected</option>
                </select>
              </div>
              <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                Showing <strong>{filteredBookings.length}</strong> of <strong>{bookings.length}</strong> bookings
              </div>
            </div>

            {/* Quick Unit Filter Pills */}
            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '1.25rem', borderBottom: '1px solid #F1F5F9', paddingBottom: '0.85rem' }}>
              <button
                type="button"
                onClick={() => setRoomFilter('ALL')}
                style={{
                  padding: '0.25rem 0.65rem',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  borderRadius: '16px',
                  border: `1.5px solid ${roomFilter === 'ALL' ? 'var(--color-primary)' : '#CBD5E0'}`,
                  backgroundColor: roomFilter === 'ALL' ? 'var(--color-primary)' : '#FFFFFF',
                  color: roomFilter === 'ALL' ? '#FFFFFF' : '#4A5568',
                  cursor: 'pointer'
                }}
              >
                All Accommodations ({bookings.length})
              </button>
              <button
                type="button"
                onClick={() => setRoomFilter('ROOM_1')}
                style={{
                  padding: '0.25rem 0.65rem',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  borderRadius: '16px',
                  border: `1.5px solid ${roomFilter === 'ROOM_1' ? '#701A1E' : '#CBD5E0'}`,
                  backgroundColor: roomFilter === 'ROOM_1' ? '#701A1E' : '#FFFFFF',
                  color: roomFilter === 'ROOM_1' ? '#FFFFFF' : '#4A5568',
                  cursor: 'pointer'
                }}
              >
                🛏️ Room 1 ({bookings.filter(isRoom1Booking).length})
              </button>
              <button
                type="button"
                onClick={() => setRoomFilter('ROOM_2')}
                style={{
                  padding: '0.25rem 0.65rem',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  borderRadius: '16px',
                  border: `1.5px solid ${roomFilter === 'ROOM_2' ? '#701A1E' : '#CBD5E0'}`,
                  backgroundColor: roomFilter === 'ROOM_2' ? '#701A1E' : '#FFFFFF',
                  color: roomFilter === 'ROOM_2' ? '#FFFFFF' : '#4A5568',
                  cursor: 'pointer'
                }}
              >
                🛏️ Room 2 ({bookings.filter(isRoom2Booking).length})
              </button>
              <button
                type="button"
                onClick={() => setRoomFilter('ROOM_3')}
                style={{
                  padding: '0.25rem 0.65rem',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  borderRadius: '16px',
                  border: `1.5px solid ${roomFilter === 'ROOM_3' ? '#701A1E' : '#CBD5E0'}`,
                  backgroundColor: roomFilter === 'ROOM_3' ? '#701A1E' : '#FFFFFF',
                  color: roomFilter === 'ROOM_3' ? '#FFFFFF' : '#4A5568',
                  cursor: 'pointer'
                }}
              >
                🛏️ Room 3 (Mini) ({bookings.filter(isRoom3Booking).length})
              </button>
              <button
                type="button"
                onClick={() => setRoomFilter('HALL_ALL')}
                style={{
                  padding: '0.25rem 0.65rem',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  borderRadius: '16px',
                  border: `1.5px solid ${roomFilter === 'HALL_ALL' ? '#0284C7' : '#CBD5E0'}`,
                  backgroundColor: roomFilter === 'HALL_ALL' ? '#0284C7' : '#FFFFFF',
                  color: roomFilter === 'HALL_ALL' ? '#FFFFFF' : '#4A5568',
                  cursor: 'pointer'
                }}
              >
                🛌 Shared Hall ({bookings.filter(b => b.accommodationType === 'HALL').length})
              </button>
              {[1, 2, 3, 4, 5].map(n => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setRoomFilter(`BED_${n}`)}
                  style={{
                    padding: '0.25rem 0.55rem',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    borderRadius: '16px',
                    border: `1.5px solid ${roomFilter === `BED_${n}` ? '#0284C7' : '#CBD5E0'}`,
                    backgroundColor: roomFilter === `BED_${n}` ? '#0284C7' : '#FFFFFF',
                    color: roomFilter === `BED_${n}` ? '#FFFFFF' : '#4A5568',
                    cursor: 'pointer'
                  }}
                >
                  Bed #{n} ({bookings.filter(b => hasBedNumber(b, n)).length})
                </button>
              ))}
            </div>

            {loading ? (
              <p style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>Loading bookings...</p>
            ) : filteredBookings.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-muted)' }}>
                <p style={{ fontSize: '1.1rem' }}>No bookings found matching current filters.</p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {filteredBookings.map((b) => {
                  const roomDetails = getBookingRoomDetails(b);
                  return (
                    <div
                      key={b._id}
                      className="card"
                      style={{
                        padding: '1.25rem',
                        borderLeft: `5px solid ${
                          b.bookingStatus === 'CONFIRMED'
                            ? 'var(--status-confirmed)'
                            : b.bookingStatus === 'PAYMENT_SUBMITTED'
                            ? 'var(--status-submitted)'
                            : b.bookingStatus === 'REJECTED'
                            ? 'var(--status-rejected)'
                            : 'var(--status-pending)'
                        }`
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
                        <div style={{ flex: '1 1 300px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.25rem' }}>
                            <h3 style={{ margin: 0, fontSize: '1.15rem' }}>{b.customerName}</h3>
                            <span
                              className={`badge ${
                                b.bookingStatus === 'CONFIRMED'
                                  ? 'badge-confirmed'
                                  : b.bookingStatus === 'PAYMENT_SUBMITTED'
                                  ? 'badge-submitted'
                                  : b.bookingStatus === 'REJECTED'
                                  ? 'badge-rejected'
                                  : 'badge-pending'
                              }`}
                            >
                              {b.bookingStatus.replace(/_/g, ' ')}
                            </span>
                          </div>

                          {/* Room Booked Highlight Badge */}
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', margin: '0.35rem 0' }}>
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.35rem',
                              padding: '0.25rem 0.65rem',
                              borderRadius: '6px',
                              backgroundColor: roomDetails.bgColor,
                              color: roomDetails.badgeColor,
                              fontWeight: 700,
                              fontSize: '0.86rem',
                              border: `1.5px solid ${roomDetails.borderColor}`
                            }}>
                              {roomDetails.isHall ? '🛌' : '🛏️'} {roomDetails.roomLabel}
                            </span>
                            <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                              • 👥 {b.adults} Adults{b.children > 0 ? `, ${b.children} Child` : ''} • 💰 ₹{b.totalAmount}
                            </span>
                          </div>

                          <p style={{ margin: '0.2rem 0', fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                            <strong>ID:</strong> {b.bookingId} | <strong>Phone:</strong> {b.phone}
                          </p>
                          <p style={{ margin: '0.2rem 0', fontSize: '0.84rem', color: '#475569' }}>
                            <strong>Stay:</strong> {new Date(b.checkIn).toLocaleString()} → {new Date(b.checkOut).toLocaleString()}
                          </p>
                          {b.paymentReference && (
                            <p style={{ margin: '0.25rem 0', fontSize: '0.85rem', color: '#1E40AF', fontWeight: 600 }}>
                              UTR / Ref: {b.paymentReference} ({b.paymentStatus})
                            </p>
                          )}
                          {b.adminNotes && (
                            <p style={{ margin: '0.25rem 0', fontSize: '0.8rem', color: '#B91C1C' }}>
                              Notes: {b.adminNotes}
                            </p>
                          )}
                        </div>

                      {/* Action Buttons */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', minWidth: '180px' }}>
                        <a
                          href={`tel:${b.phone}`}
                          className="btn btn-primary"
                          style={{ padding: '0.45rem 0.75rem', fontSize: '0.85rem' }}
                        >
                          📞 Call Customer
                        </a>
                        <button
                          onClick={() => setSelectedBooking(b)}
                          className="btn"
                          style={{ padding: '0.45rem 0.75rem', fontSize: '0.85rem', backgroundColor: '#F1F5F9', color: '#334155' }}
                        >
                          🔍 View Details
                        </button>
                        {b.bookingStatus !== 'CONFIRMED' && (
                          <button
                            onClick={() => handleConfirm(b._id)}
                            className="btn"
                            style={{ padding: '0.45rem 0.75rem', fontSize: '0.85rem', backgroundColor: '#15803D', color: '#FFFFFF' }}
                          >
                            ✅ Confirm Booking
                          </button>
                        )}
                        {b.bookingStatus === 'PENDING_PAYMENT' && (
                          <button
                            onClick={() => handleVerifyPayment(b._id)}
                            className="btn"
                            style={{ padding: '0.45rem 0.75rem', fontSize: '0.85rem', backgroundColor: '#2563EB', color: '#FFFFFF' }}
                          >
                            💳 Verify Payment
                          </button>
                        )}
                        {b.bookingStatus !== 'REJECTED' && (
                          <button
                            onClick={() => handleReject(b._id)}
                            className="btn"
                            style={{ padding: '0.45rem 0.75rem', fontSize: '0.85rem', backgroundColor: '#F97316', color: '#FFFFFF' }}
                          >
                            ⛔ Reject
                          </button>
                        )}
                        <button
                          onClick={() => handleDelete(b._id)}
                          className="btn"
                          style={{ padding: '0.45rem 0.75rem', fontSize: '0.85rem', backgroundColor: '#FEE2E2', color: '#991B1B' }}
                        >
                          🗑️ Delete
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Payment Verification Queue */}
        {activeTab === 'verification' && (
          <div className="card" style={{ padding: '1.5rem', backgroundColor: '#FFFDF9' }}>
            <h2 style={{ fontSize: '1.25rem', marginBottom: '0.5rem', color: 'var(--color-primary)' }}>
              Payment Verification Stream
            </h2>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginBottom: '1.5rem' }}>
              Review Razorpay verified payments awaiting owner confirmation, late-payment reconciliation items, and submitted UTR references before final room approval.
            </p>

            {bookings.filter(
              (b) =>
                b.bookingStatus === 'PAYMENT_SUBMITTED' ||
                b.bookingStatus === 'CONFIRMATION_PENDING' ||
                b.bookingStatus === 'RECONCILIATION_REQUIRED' ||
                b.paymentStatus === 'SUBMITTED'
            ).length === 0 ? (
              <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-muted)' }}>
                <p style={{ fontSize: '1.1rem' }}>🎉 No pending payment confirmations or reconciliations right now.</p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {bookings
                  .filter(
                    (b) =>
                      b.bookingStatus === 'PAYMENT_SUBMITTED' ||
                      b.bookingStatus === 'CONFIRMATION_PENDING' ||
                      b.bookingStatus === 'RECONCILIATION_REQUIRED' ||
                      b.paymentStatus === 'SUBMITTED'
                  )
                  .map((b) => {
                    const roomDetails = getBookingRoomDetails(b);
                    const isReconcile = b.bookingStatus === 'RECONCILIATION_REQUIRED';
                    return (
                      <div
                        key={b._id}
                        className="card"
                        style={{
                          padding: '1.25rem',
                          borderLeft: isReconcile ? '4px solid #D97706' : '4px solid #2563EB'
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                              <h3 style={{ margin: 0, fontSize: '1.15rem' }}>{b.customerName}</h3>
                              <span style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.35rem',
                                padding: '0.2rem 0.6rem',
                                borderRadius: '6px',
                                backgroundColor: roomDetails.bgColor,
                                color: roomDetails.badgeColor,
                                fontWeight: 700,
                                fontSize: '0.82rem',
                                border: `1.5px solid ${roomDetails.borderColor}`
                              }}>
                                {roomDetails.isHall ? '🛌' : '🛏️'} {roomDetails.roomLabel}
                              </span>
                              <span style={{
                                padding: '0.2rem 0.55rem',
                                borderRadius: '4px',
                                fontSize: '0.75rem',
                                fontWeight: 700,
                                backgroundColor: isReconcile ? '#FEF3C7' : '#DBEAFE',
                                color: isReconcile ? '#92400E' : '#1E40AF'
                              }}>
                                {isReconcile
                                  ? 'Reconciliation Required (Late Payment)'
                                  : b.paymentStatus === 'VERIFIED'
                                    ? 'Paid — Awaiting Owner Confirmation'
                                    : b.bookingStatus}
                              </span>
                            </div>
                            <p style={{ margin: '0.2rem 0', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                              Booking ID: <strong>{b.bookingId}</strong> | Phone: <strong>{b.phone}</strong> | Stay: {new Date(b.checkIn).toLocaleDateString()}
                            </p>
                            <div style={{ backgroundColor: isReconcile ? '#FFFBEB' : '#EFF6FF', padding: '0.5rem 0.75rem', borderRadius: '6px', margin: '0.5rem 0' }}>
                              <span style={{ fontSize: '0.85rem', color: isReconcile ? '#92400E' : '#1E40AF' }}>
                                Payment Ref / Razorpay ID: <strong>{b.razorpayPaymentId || b.paymentReference || 'Not provided'}</strong>
                              </span>
                              <div style={{ fontSize: '0.85rem', color: isReconcile ? '#92400E' : '#1E40AF', marginTop: '0.2rem' }}>
                                Amount: <strong>₹{b.totalAmount}</strong> ({b.paymentProvider || 'Gateway'})
                              </div>
                            </div>
                          </div>

                        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                          <a href={`tel:${b.phone}`} className="btn btn-secondary" style={{ padding: '0.45rem 0.85rem', fontSize: '0.85rem' }}>
                            📞 Call
                          </a>
                          {isReconcile ? (
                            <>
                              <button
                                onClick={() => handleReconcile(b._id, 'RESOLVED_REASSIGNED')}
                                className="btn btn-primary"
                                style={{ padding: '0.45rem 0.85rem', fontSize: '0.85rem', backgroundColor: '#15803D' }}
                              >
                                ✅ Resolve &amp; Confirm Stay
                              </button>
                              <button
                                onClick={() => handleReconcile(b._id, 'RESOLVED_REFUND_NEEDED')}
                                className="btn"
                                style={{ padding: '0.45rem 0.85rem', fontSize: '0.85rem', backgroundColor: '#FEF3C7', color: '#92400E' }}
                              >
                                Mark Refund Needed
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                onClick={() => handleConfirm(b._id)}
                                className="btn btn-primary"
                                style={{ padding: '0.45rem 0.85rem', fontSize: '0.85rem', backgroundColor: '#15803D' }}
                              >
                                ✅ Approve &amp; Confirm
                              </button>
                              <button
                                onClick={() => handleReject(b._id)}
                                className="btn"
                                style={{ padding: '0.45rem 0.85rem', fontSize: '0.85rem', backgroundColor: '#FEE2E2', color: '#991B1B' }}
                              >
                                Reject
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Room & Bed Management */}
        {activeTab === 'rooms' && (
          <div className="card" style={{ padding: '1.5rem', backgroundColor: '#FFFDF9' }}>
            <div style={{ marginBottom: '1.5rem', borderBottom: '1px solid #F1F5F9', paddingBottom: '1rem' }}>
              <h2 style={{ fontSize: '1.35rem', marginBottom: '0.35rem', color: 'var(--color-primary)' }}>
                🛏️ Room & Bed Inventory Controls & Live Occupancy
              </h2>
              <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', margin: 0 }}>
                Manage what rooms customers can book (Room 1, Room 2, Room 3 Mini, and Hall Beds 1–5), toggle maintenance availability, and inspect who currently booked each unit.
              </p>
            </div>

            {/* Section 1: Private Rooms */}
            <h3 style={{ fontSize: '1rem', color: 'var(--color-primary)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '0.85rem', fontWeight: 800 }}>
              Private Rooms &amp; Devotee Hall Units
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.25rem', marginBottom: '2.25rem' }}>
              {inventory?.accommodations.map((acc) => {
                const lowerAcc = acc.name.toLowerCase();
                const isR1 = lowerAcc.includes('room 1');
                const isR3 = /room\s*3|mini/i.test(lowerAcc);
                const unitKey = isR1 ? ('ROOM_1' as const) : isR3 ? ('ROOM_3' as const) : ('ROOM_2' as const);
                const activeData = getActiveUnitBooking(unitKey);
                const b = activeData?.booking;
                const state = activeData?.state;

                return (
                  <div key={acc._id} className="card" style={{ padding: '1.35rem', border: '1.5px solid var(--border-color)', borderRadius: '12px', backgroundColor: '#FFFFFF' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.75rem' }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <span style={{ fontSize: '1.35rem' }}>🛏️</span>
                          <h4 style={{ margin: 0, fontSize: '1.2rem', color: 'var(--color-primary)' }}>{acc.name}</h4>
                        </div>
                        <p style={{ margin: '0.25rem 0', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                          ₹{acc.pricePerDay} / 12h block • {acc.type === 'HALL' ? 'Shared Hall Bathroom' : isR3 ? 'Shared Bathroom • Compact' : 'Attached Bathroom'}
                        </p>
                        <p style={{ margin: '0.15rem 0', color: '#64748B', fontSize: '0.8rem' }}>
                          👥 Allowed: {acc.type === 'HALL' ? '5 Individual Beds' : isR3 ? 'Max 2 Adults' : 'Max 2 Adults + up to 2 Children under 15'}
                        </p>
                      </div>

                      <span className={`badge ${acc.active ? 'badge-confirmed' : 'badge-rejected'}`}>
                        {acc.active ? 'Open for Booking' : 'Closed / Maintenance'}
                      </span>
                    </div>

                    {/* What Devotee Booked Status Box */}
                    <div style={{ backgroundColor: '#F8FAFC', padding: '0.85rem', borderRadius: '8px', border: '1px solid #E2E8F0', marginBottom: '1rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                        <span style={{ fontSize: '0.78rem', textTransform: 'uppercase', fontWeight: 700, color: '#64748B' }}>
                          Live Occupancy Status
                        </span>
                        <span style={{
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          padding: '0.15rem 0.5rem',
                          borderRadius: '4px',
                          backgroundColor: state === 'OCCUPIED_NOW' ? '#FEE2E2' : state === 'PAYMENT_PENDING' ? '#FEF3C7' : state === 'UPCOMING_CONFIRMED' ? '#EFF6FF' : '#DCFCE7',
                          color: state === 'OCCUPIED_NOW' ? '#991B1B' : state === 'PAYMENT_PENDING' ? '#92400E' : state === 'UPCOMING_CONFIRMED' ? '#1E40AF' : '#166534'
                        }}>
                          {state === 'OCCUPIED_NOW' ? '🔴 OCCUPIED NOW' : state === 'PAYMENT_PENDING' ? '🟡 PAYMENT SUBMITTED' : state === 'UPCOMING_CONFIRMED' ? '🔵 UPCOMING STAY' : '🟢 VACANT / AVAILABLE'}
                        </span>
                      </div>

                      {b ? (
                        <div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <strong style={{ fontSize: '0.92rem', color: 'var(--text-main)' }}>{b.customerName}</strong>
                            <a href={`tel:${b.phone}`} style={{ fontSize: '0.82rem', color: 'var(--color-primary)', textDecoration: 'none', fontWeight: 600 }}>
                              📞 {b.phone}
                            </a>
                          </div>
                          <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                            Booking ID: <strong>{b.bookingId}</strong> • Amount: <strong>₹{b.totalAmount}</strong>
                          </div>
                          <div style={{ fontSize: '0.8rem', color: '#475569', marginTop: '0.2rem' }}>
                            Stay: {new Date(b.checkIn).toLocaleString()} → {new Date(b.checkOut).toLocaleString()}
                          </div>
                          <div style={{ marginTop: '0.5rem' }}>
                            <button
                              type="button"
                              onClick={() => setSelectedBooking(b)}
                              className="btn"
                              style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem', backgroundColor: '#E2E8F0', color: '#334155' }}
                            >
                              🔍 View Full Booking
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p style={{ margin: 0, fontSize: '0.82rem', color: '#166534' }}>
                          No active occupant right now. Room is free and bookable by devotees.
                        </p>
                      )}
                    </div>

                    {/* Owner Room Description, Amenities & Photo Editor */}
                    <div style={{ marginBottom: '0.85rem' }}>
                      <button
                        type="button"
                        data-testid={`edit-room-btn-${acc.slug || acc._id}`}
                        onClick={() =>
                          editingRoomId === acc._id ? setEditingRoomId(null) : openRoomEditor(acc)
                        }
                        className="btn"
                        style={{
                          width: '100%',
                          padding: '0.5rem 0.85rem',
                          fontSize: '0.84rem',
                          fontWeight: 600,
                          backgroundColor: '#F7F4ED',
                          color: 'var(--color-primary)',
                          border: '1px solid var(--border-color)'
                        }}
                      >
                        {editingRoomId === acc._id
                          ? '▲ Close Details & Photo Editor'
                          : '✏️ Edit Details, Amenities & Photos'}
                      </button>

                      {editingRoomId === acc._id && (
                        <div
                          data-testid={`room-editor-${acc.slug || acc._id}`}
                          style={{
                            marginTop: '0.75rem',
                            padding: '1rem',
                            backgroundColor: '#FAF8F5',
                            border: '1px solid var(--border-color)',
                            borderRadius: '8px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '0.85rem'
                          }}
                        >
                          {roomEditorErr && (
                            <div
                              role="alert"
                              style={{
                                padding: '0.55rem 0.75rem',
                                backgroundColor: '#FEF2F2',
                                border: '1px solid #FECACA',
                                color: '#991B1B',
                                borderRadius: '4px',
                                fontSize: '0.8rem'
                              }}
                            >
                              {roomEditorErr}
                            </div>
                          )}
                          {roomEditorMsg && (
                            <div
                              role="status"
                              style={{
                                padding: '0.55rem 0.75rem',
                                backgroundColor: '#F0FDF4',
                                border: '1px solid #BBF7D0',
                                color: '#166534',
                                borderRadius: '4px',
                                fontSize: '0.8rem'
                              }}
                            >
                              {roomEditorMsg}
                            </div>
                          )}

                          <div>
                            <label
                              htmlFor={`edit-desc-${acc._id}`}
                              style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, marginBottom: '0.3rem', color: 'var(--color-primary)' }}
                            >
                              Room Description
                            </label>
                            <textarea
                              id={`edit-desc-${acc._id}`}
                              rows={3}
                              className="input-field"
                              value={editDescription}
                              onChange={(e) => setEditDescription(e.target.value)}
                              style={{ width: '100%', fontSize: '0.84rem', padding: '0.5rem' }}
                            />
                          </div>

                          <div>
                            <label
                              htmlFor={`edit-amenity-${acc._id}`}
                              style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, marginBottom: '0.3rem', color: 'var(--color-primary)' }}
                            >
                              Amenities
                            </label>
                            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '0.45rem' }}>
                              {editAmenities.map((item, idx) => (
                                <span
                                  key={`${item}-${idx}`}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.35rem',
                                    padding: '0.2rem 0.55rem',
                                    backgroundColor: '#FFFFFF',
                                    border: '1px solid var(--border-color)',
                                    borderRadius: '4px',
                                    fontSize: '0.76rem'
                                  }}
                                >
                                  {item}
                                  <button
                                    type="button"
                                    aria-label={`Remove ${item}`}
                                    onClick={() =>
                                      setEditAmenities((prev) => prev.filter((_, i) => i !== idx))
                                    }
                                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#991B1B', padding: 0, fontWeight: 700 }}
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
                                className="input-field"
                                placeholder="Add amenity (e.g. Hot Water Geyser)"
                                value={newAmenityInput}
                                onChange={(e) => setNewAmenityInput(e.target.value)}
                                style={{ flex: 1, fontSize: '0.82rem', padding: '0.42rem 0.6rem' }}
                              />
                              <button
                                type="button"
                                className="btn btn-secondary"
                                onClick={() => {
                                  const clean = newAmenityInput.trim();
                                  if (clean && !editAmenities.includes(clean)) {
                                    setEditAmenities((prev) => [...prev, clean]);
                                    setNewAmenityInput('');
                                  }
                                }}
                                style={{ padding: '0.42rem 0.75rem', fontSize: '0.78rem' }}
                              >
                                Add
                              </button>
                            </div>
                          </div>

                          <div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                              <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--color-primary)' }}>
                                Cover &amp; Gallery Photos ({editImages.length})
                              </span>
                              <label
                                style={{
                                  padding: '0.3rem 0.65rem',
                                  fontSize: '0.75rem',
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

                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '0.6rem' }}>
                              {editImages.map((imgUrl, idx) => {
                                const isCover = (editCoverImage || editImages[0]) === imgUrl;
                                return (
                                  <div
                                    key={`${imgUrl}-${idx}`}
                                    style={{
                                      border: isCover ? '2px solid #C59B43' : '1px solid #CBD5E1',
                                      borderRadius: '6px',
                                      overflow: 'hidden',
                                      backgroundColor: '#FFFFFF',
                                      padding: '0.35rem',
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: '0.35rem'
                                    }}
                                  >
                                    <img
                                      src={resolveMediaUrl(imgUrl)}
                                      alt={`${acc.name} photo ${idx + 1}`}
                                      style={{ width: '100%', aspectRatio: '16 / 10', objectFit: 'cover', borderRadius: '4px', display: 'block' }}
                                    />
                                    <div style={{ display: 'flex', gap: '0.25rem', flexWrap: 'wrap' }}>
                                      <button
                                        type="button"
                                        onClick={() => setEditCoverImage(imgUrl)}
                                        style={{
                                          flex: 1,
                                          padding: '0.2rem 0.35rem',
                                          fontSize: '0.68rem',
                                          fontWeight: 700,
                                          borderRadius: '4px',
                                          border: 'none',
                                          cursor: 'pointer',
                                          backgroundColor: isCover ? '#161310' : '#E2E8F0',
                                          color: isCover ? '#E2B857' : '#334155'
                                        }}
                                      >
                                        {isCover ? '★ Cover' : 'Set Cover'}
                                      </button>
                                      <label
                                        style={{
                                          padding: '0.2rem 0.35rem',
                                          fontSize: '0.68rem',
                                          fontWeight: 600,
                                          borderRadius: '4px',
                                          backgroundColor: '#F1F5F9',
                                          color: '#334155',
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
                                            fontSize: '0.68rem',
                                            fontWeight: 600,
                                            borderRadius: '4px',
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
                            className="btn btn-primary"
                            style={{ width: '100%', padding: '0.6rem', fontSize: '0.84rem' }}
                          >
                            {roomSaving ? 'Saving Room Details & Photos...' : 'Save Room Details & Photos'}
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Maintenance Toggle */}
                    <button
                      onClick={() => handleToggleInventory('accommodation', acc._id)}
                      className="btn"
                      style={{
                        width: '100%',
                        padding: '0.5rem 0.85rem',
                        fontSize: '0.85rem',
                        fontWeight: 600,
                        backgroundColor: acc.active ? '#FEE2E2' : '#DCFCE7',
                        color: acc.active ? '#991B1B' : '#166534'
                      }}
                    >
                      {acc.active ? '🔒 Disable Room for Maintenance' : '🔓 Enable Room for Booking'}
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Section 2: Shared Hall Beds */}
            <h3 style={{ fontSize: '1rem', color: '#0369A1', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '0.85rem', fontWeight: 800 }}>
              Shared Hall Single Beds (5 Beds: Bed #1 to Bed #5 • ₹300 / 12h)
            </h3>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', margin: '0 0 1rem 0' }}>
              Clean shared hall with normal/shared bathroom. Devotees can book individual single beds from Bed #1 to Bed #5.
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '1rem' }}>
              {inventory?.beds.map((bed) => {
                const bedKey = `BED_${bed.bedNumber}` as const;
                const activeData = getActiveUnitBooking(bedKey);
                const b = activeData?.booking;
                const state = activeData?.state;

                return (
                  <div key={bed._id} className="card" style={{ padding: '1.15rem', border: '1.5px solid var(--border-color)', borderRadius: '10px', backgroundColor: '#FFFFFF' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                        <span style={{ fontSize: '1.3rem' }}>🛌</span>
                        <h4 style={{ margin: 0, fontSize: '1.05rem', color: '#0369A1' }}>Bed #{bed.bedNumber}</h4>
                      </div>
                      <span className={`badge ${bed.active ? 'badge-confirmed' : 'badge-rejected'}`} style={{ fontSize: '0.72rem' }}>
                        {bed.active ? 'Active' : 'Locked'}
                      </span>
                    </div>

                    <p style={{ margin: '0 0 0.5rem 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                      ₹{bed.pricePerDay} / 12h • Shared Bath
                    </p>

                    {/* What Devotee Booked Status Box */}
                    <div style={{ backgroundColor: '#F8FAFC', padding: '0.65rem', borderRadius: '6px', border: '1px solid #E2E8F0', marginBottom: '0.75rem', fontSize: '0.8rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.25rem' }}>
                        <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748B' }}>STATUS</span>
                        <span style={{
                          fontSize: '0.7rem',
                          fontWeight: 700,
                          padding: '0.1rem 0.4rem',
                          borderRadius: '4px',
                          backgroundColor: state === 'OCCUPIED_NOW' ? '#FEE2E2' : state === 'PAYMENT_PENDING' ? '#FEF3C7' : state === 'UPCOMING_CONFIRMED' ? '#EFF6FF' : '#DCFCE7',
                          color: state === 'OCCUPIED_NOW' ? '#991B1B' : state === 'PAYMENT_PENDING' ? '#92400E' : state === 'UPCOMING_CONFIRMED' ? '#1E40AF' : '#166534'
                        }}>
                          {state === 'OCCUPIED_NOW' ? '🔴 OCCUPIED' : state === 'PAYMENT_PENDING' ? '🟡 PENDING' : state === 'UPCOMING_CONFIRMED' ? '🔵 RESERVED' : '🟢 OPEN'}
                        </span>
                      </div>

                      {b ? (
                        <div>
                          <div style={{ fontWeight: 700, color: 'var(--text-main)' }}>{b.customerName}</div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>ID: {b.bookingId}</div>
                          <div style={{ fontSize: '0.75rem', color: '#475569' }}>{new Date(b.checkIn).toLocaleDateString()}</div>
                          <button
                            type="button"
                            onClick={() => setSelectedBooking(b)}
                            style={{
                              marginTop: '0.35rem',
                              padding: '0.2rem 0.5rem',
                              fontSize: '0.72rem',
                              backgroundColor: '#E2E8F0',
                              border: 'none',
                              borderRadius: '4px',
                              cursor: 'pointer',
                              fontWeight: 600
                            }}
                          >
                            Details
                          </button>
                        </div>
                      ) : (
                        <span style={{ color: '#166534', fontWeight: 600, fontSize: '0.78rem' }}>
                          Available for booking
                        </span>
                      )}
                    </div>

                    <button
                      onClick={() => handleToggleInventory('bed', bed._id)}
                      className="btn"
                      style={{
                        width: '100%',
                        padding: '0.35rem 0.5rem',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                        backgroundColor: bed.active ? '#FEE2E2' : '#DCFCE7',
                        color: bed.active ? '#991B1B' : '#166534'
                      }}
                    >
                      {bed.active ? '🔒 Block Bed' : '🔓 Unblock Bed'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Tab 4: Booking Calendar */}
        {activeTab === 'calendar' && (
          <div className="card" style={{ padding: '1.5rem', backgroundColor: '#FFFDF9' }}>
            <h2 style={{ fontSize: '1.25rem', marginBottom: '0.5rem', color: 'var(--color-primary)' }}>
              Stay Schedule & Reservations
            </h2>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginBottom: '1.5rem' }}>
              Chronological log of confirmed customer bookings and stay dates.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {bookings
                .filter(b => b.bookingStatus === 'CONFIRMED')
                .map((b) => {
                  const roomDetails = getBookingRoomDetails(b);
                  return (
                    <div
                      key={b._id}
                      style={{
                        padding: '1rem',
                        backgroundColor: '#FFFFFF',
                        borderRadius: '8px',
                        border: '1px solid var(--border-color)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '0.5rem'
                      }}
                    >
                      <div>
                        <strong>{new Date(b.checkIn).toLocaleDateString()} → {new Date(b.checkOut).toLocaleDateString()}</strong>
                        <span style={{
                          marginLeft: '0.75rem',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.3rem',
                          padding: '0.15rem 0.5rem',
                          borderRadius: '6px',
                          backgroundColor: roomDetails.bgColor,
                          color: roomDetails.badgeColor,
                          fontWeight: 700,
                          fontSize: '0.82rem',
                          border: `1px solid ${roomDetails.borderColor}`
                        }}>
                          {roomDetails.isHall ? '🛌' : '🛏️'} {roomDetails.roomLabel}
                        </span>
                        <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                          Guest: {b.customerName} ({b.phone}) • {b.adults} Adults
                        </div>
                      </div>
                      <a href={`tel:${b.phone}`} className="btn btn-secondary" style={{ padding: '0.35rem 0.75rem', fontSize: '0.8rem' }}>
                        📞 Call
                      </a>
                    </div>
                  );
                })}
            </div>
          </div>
        )}

        {/* Tab 5: Property Settings */}
        {activeTab === 'settings' && settings && (
          <div className="card" style={{ padding: '1.5rem', backgroundColor: '#FFFDF9' }}>
            <h2 style={{ fontSize: '1.25rem', marginBottom: '0.5rem', color: 'var(--color-primary)' }}>
              Property Details & Configuration
            </h2>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginBottom: '1.5rem' }}>
              Update contact numbers, WhatsApp helpline, pricing, and GST settings for the public website.
            </p>

            <form onSubmit={handleSaveSettings}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1.25rem', marginBottom: '1.5rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                    Property Title
                  </label>
                  <input
                    type="text"
                    className="input-field"
                    value={settings.propertyName || ''}
                    onChange={(e) => setSettings({ ...settings, propertyName: e.target.value })}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                    Contact Phone Number
                  </label>
                  <input
                    type="text"
                    className="input-field"
                    value={settings.phone || ''}
                    onChange={(e) => setSettings({ ...settings, phone: e.target.value })}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                    WhatsApp Support Number
                  </label>
                  <input
                    type="text"
                    className="input-field"
                    value={settings.whatsapp || ''}
                    onChange={(e) => setSettings({ ...settings, whatsapp: e.target.value })}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                    Google Maps Link
                  </label>
                  <input
                    type="text"
                    className="input-field"
                    value={settings.mapUrl || ''}
                    onChange={(e) => setSettings({ ...settings, mapUrl: e.target.value })}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                    UPI ID for Customer Payments
                  </label>
                  <input
                    type="text"
                    className="input-field"
                    value={settings.upiId || ''}
                    onChange={(e) => setSettings({ ...settings, upiId: e.target.value })}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                    UPI Payee Name
                  </label>
                  <input
                    type="text"
                    className="input-field"
                    value={settings.upiName || ''}
                    onChange={(e) => setSettings({ ...settings, upiName: e.target.value })}
                  />
                </div>
              </div>

              <div style={{ marginBottom: '1.5rem' }}>
                <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                  Property Physical Address
                </label>
                <textarea
                  rows={2}
                  className="input-field"
                  value={settings.address || ''}
                  onChange={(e) => setSettings({ ...settings, address: e.target.value })}
                />
              </div>

              <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', marginBottom: '1.5rem' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.9rem', fontWeight: 600 }}>
                  <input
                    type="checkbox"
                    checked={settings.gstEnabled || false}
                    onChange={(e) => setSettings({ ...settings, gstEnabled: e.target.checked })}
                  />
                  Enable GST on Bookings
                </label>
                {settings.gstEnabled && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <input
                      type="number"
                      className="input-field"
                      style={{ width: '80px' }}
                      value={settings.gstPercent || 0}
                      onChange={(e) => setSettings({ ...settings, gstPercent: Number(e.target.value) })}
                    />
                    <span>% GST</span>
                  </div>
                )}
              </div>

              <button type="submit" className="btn btn-primary">
                💾 Save Property Settings
              </button>
            </form>

            {/* Owner Account Credentials & Password Change */}
            <div
              style={{
                marginTop: '2.25rem',
                padding: '1.5rem',
                borderRadius: '8px',
                border: '1px solid var(--border-color)',
                backgroundColor: '#FFFFFF'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.08rem', color: 'var(--color-primary)' }}>
                    Owner Account &amp; Password Management
                  </h3>
                  <p style={{ margin: '0.25rem 0 0', fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                    Email: <strong>{owner?.email || 'Not set'}</strong> • Role: <strong>{owner?.role || 'OWNER'}</strong>{' '}
                    {owner?.isEmailVerified ? '(Verified)' : '(Unverified)'}
                  </p>
                </div>
                {owner && !owner.isEmailVerified && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={resendingVerification}
                    onClick={async () => {
                      setResendingVerification(true);
                      const res = await resendVerification();
                      setVerificationNotice(res.message);
                      setResendingVerification(false);
                    }}
                    style={{ fontSize: '0.78rem', padding: '0.45rem 0.9rem' }}
                  >
                    {resendingVerification ? 'Sending...' : 'Send Email Verification'}
                  </button>
                )}
              </div>

              {passwordStatusErr && (
                <div role="alert" style={{ marginBottom: '0.85rem', padding: '0.65rem 0.85rem', backgroundColor: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', borderRadius: '4px', fontSize: '0.84rem' }}>
                  {passwordStatusErr}
                </div>
              )}
              {passwordStatusMsg && (
                <div role="status" style={{ marginBottom: '0.85rem', padding: '0.65rem 0.85rem', backgroundColor: '#F0FDF4', border: '1px solid #BBF7D0', color: '#15803D', borderRadius: '4px', fontSize: '0.84rem' }}>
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
                style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.85rem', alignItems: 'end' }}
              >
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                    Current Password
                  </label>
                  <input
                    type="password"
                    className="input-field"
                    value={currentPasswordInput}
                    onChange={(e) => setCurrentPasswordInput(e.target.value)}
                    required
                    autoComplete="current-password"
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                    New Password (8+ chars, mixed case, digit, symbol)
                  </label>
                  <input
                    type="password"
                    className="input-field"
                    value={newPasswordInput}
                    onChange={(e) => setNewPasswordInput(e.target.value)}
                    required
                    minLength={8}
                    autoComplete="new-password"
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                    Confirm New Password
                  </label>
                  <input
                    type="password"
                    className="input-field"
                    value={confirmNewPasswordInput}
                    onChange={(e) => setConfirmNewPasswordInput(e.target.value)}
                    required
                    minLength={8}
                    autoComplete="new-password"
                  />
                </div>
                <button type="submit" className="btn btn-secondary" disabled={passwordSaving} style={{ height: '42px' }}>
                  {passwordSaving ? 'Updating...' : 'Change Password'}
                </button>
              </form>
            </div>

            <OwnerMfaPanel authHeaders={authHeaders} />
          </div>
        )}

        {/* Booking Details Modal */}
        {selectedBooking && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(0,0,0,0.6)',
              zIndex: 1000,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '1rem'
            }}
            onClick={() => setSelectedBooking(null)}
          >
            <div
              className="card"
              style={{
                maxWidth: '540px',
                width: '100%',
                backgroundColor: '#FFFDF9',
                padding: '2rem',
                position: 'relative',
                maxHeight: '90vh',
                overflowY: 'auto'
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => setSelectedBooking(null)}
                style={{ position: 'absolute', top: '1rem', right: '1rem', background: 'none', border: 'none', cursor: 'pointer', fontSize: '1.25rem' }}
              >
                ✕
              </button>
              <h2 style={{ fontSize: '1.35rem', marginBottom: '1rem', color: 'var(--color-primary)' }}>
                Booking Details: {selectedBooking.bookingId}
              </h2>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', fontSize: '0.9rem' }}>
                <div><strong>Customer Name:</strong> {selectedBooking.customerName}</div>
                <div><strong>Phone Number:</strong> <a href={`tel:${selectedBooking.phone}`}>{selectedBooking.phone}</a></div>
                <div><strong>Address:</strong> {selectedBooking.address}</div>
                <div><strong>Check-in:</strong> {new Date(selectedBooking.checkIn).toLocaleString()}</div>
                <div><strong>Check-out:</strong> {new Date(selectedBooking.checkOut).toLocaleString()}</div>
                <div><strong>Guests:</strong> {selectedBooking.adults} Adults, {selectedBooking.children} Children</div>
                {(() => {
                  const modalRoom = getBookingRoomDetails(selectedBooking);
                  return (
                    <div>
                      <strong>Room Booked:</strong>{' '}
                      <span style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.35rem',
                        padding: '0.2rem 0.6rem',
                        borderRadius: '6px',
                        backgroundColor: modalRoom.bgColor,
                        color: modalRoom.badgeColor,
                        fontWeight: 700,
                        fontSize: '0.88rem',
                        border: `1.5px solid ${modalRoom.borderColor}`
                      }}>
                        {modalRoom.isHall ? '🛌' : '🛏️'} {modalRoom.roomLabel}
                      </span>
                      {selectedBooking.accommodationId && typeof selectedBooking.accommodationId === 'object' && selectedBooking.accommodationId.description && (
                        <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                          {selectedBooking.accommodationId.description}
                        </div>
                      )}
                    </div>
                  );
                })()}
                <div><strong>Base Fare:</strong> ₹{selectedBooking.baseAmount}</div>
                <div><strong>GST Amount:</strong> ₹{selectedBooking.gstAmount}</div>
                <div><strong>Total Amount:</strong> ₹{selectedBooking.totalAmount}</div>
                <div><strong>Payment Status:</strong> {selectedBooking.paymentStatus}</div>
                <div><strong>Payment Reference:</strong> {selectedBooking.paymentReference || 'None'}</div>
                <div><strong>Booking Status:</strong> {selectedBooking.bookingStatus}</div>
                <div><strong>Submitted At:</strong> {new Date(selectedBooking.createdAt).toLocaleString()}</div>
              </div>

              <div style={{ marginTop: '1.5rem', display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                {selectedBooking.bookingStatus === 'CONFIRMED' && selectedBooking.paymentStatus === 'VERIFIED' && (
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
                    className="btn btn-secondary"
                    style={{ padding: '0.5rem 1rem' }}
                  >
                    {downloadingBookingPdf ? 'Preparing PDF...' : '📄 Download Booking PDF'}
                  </button>
                )}
                <a href={`tel:${selectedBooking.phone}`} className="btn btn-primary" style={{ padding: '0.5rem 1rem' }}>
                  📞 Call Customer
                </a>
                <button onClick={() => setSelectedBooking(null)} className="btn btn-secondary" style={{ padding: '0.5rem 1rem' }}>
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
};

export default OwnerDashboard;
