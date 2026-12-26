import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom';
import {
  DateTimeAvailabilitySelector,
  type AvailabilityData
} from '../components/booking/DateTimeAvailabilitySelector';
import { toKolkataIsoString } from '../utils/dateTime';
import { API_BASE } from '../utils/api';
import {
  DEFAULT_ACCOMMODATIONS,
  getUnitPhotoSet,
  mergeLiveAccommodations,
  sortAccommodationsCanonical,
  type AccommodationItem
} from '../data/accommodations';
import { PrasadamHighlight } from '../components/common/PrasadamHighlight';
import { SiteFooter } from '../components/common/SiteFooter';
import {
  parseFiltersFromSearchParams,
  saveNonPersonalFilters,
  buildFilterQueryString,
  getCanonicalAccommodationSlug,
  resolveAccommodationByParam,
  type AccommodationPreference
} from '../utils/bookingFilters';
import {
  PROPERTY_CONTACT_PHONES,
  PROPERTY_WHATSAPP_DISPLAY,
  getWhatsappUrl
} from '../config/siteConfig';

interface RazorpaySuccessResponse {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

interface RazorpayFailedResponse {
  error?: {
    code?: string;
    description?: string;
    reason?: string;
  };
}

interface RazorpayInstance {
  open: () => void;
  on: (event: 'payment.failed', handler: (response: RazorpayFailedResponse) => void) => void;
}

interface RazorpayConstructor {
  new (options: Record<string, unknown>): RazorpayInstance;
}

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor;
  }
}

interface BookingResponseData {
  bookingId: string;
  totalAmount: number;
  expectedAmountPaise?: number;
  currency?: string;
  holdExpiresAt?: string;
  bookingStatus: string;
  paymentStatus: string;
  bookingAccessToken?: string;
}

const loadRazorpayCheckoutScript = (): Promise<boolean> => {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);

  return new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.Razorpay)), { once: true });
      existing.addEventListener('error', () => resolve(false), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
};

const formatCountdown = (seconds: number): string => {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

const isMongoId = (val: string): boolean => /^[a-fA-F0-9]{24}$/.test(val);

const Booking: React.FC = () => {
  const { id } = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [initialFilters] = useState(() => parseFiltersFromSearchParams(searchParams));

  // Core Booking Flow Steps: 1 = Stay & Details, 2 = Review & Policy, 3 = Razorpay Checkout
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Inventory & Selection States
  const [accommodations, setAccommodations] = useState<AccommodationItem[]>(DEFAULT_ACCOMMODATIONS);
  const [gstConfig, setGstConfig] = useState<{ enabled: boolean; percent: number }>({
    enabled: true,
    percent: 12
  });
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [inventoryError, setInventoryError] = useState<string | null>(null);
  const [missingRequestedUnitName, setMissingRequestedUnitName] = useState<string | null>(null);
  const [inventoryReloadKey, setInventoryReloadKey] = useState(0);
  const [initialAccQuery] = useState(() => searchParams.get('acc') || '');
  const [accommodationFilter, setAccommodationFilter] = useState<AccommodationPreference>(
    initialFilters.accommodationType
  );
  const [selectedAccId, setSelectedAccId] = useState<string>(() => {
    const resolved = resolveAccommodationByParam(DEFAULT_ACCOMMODATIONS, id || searchParams.get('acc') || undefined);
    return resolved ? resolved._id : DEFAULT_ACCOMMODATIONS[0]._id;
  });
  const [selectedBedIds, setSelectedBedIds] = useState<string[]>([]);

  // Check-In / Check-Out States (Asia/Kolkata synced)
  const [checkInDate, setCheckInDate] = useState<string>(initialFilters.checkInDate);
  const [checkInTime, setCheckInTime] = useState<string>(initialFilters.checkInTime);
  const [durationHours, setDurationHours] = useState<number>(initialFilters.durationHours);
  const [liveAvailability, setLiveAvailability] = useState<AvailabilityData | null>(null);
  const [availabilityState, setAvailabilityState] = useState<{ loading: boolean; error: string | null }>({
    loading: false,
    error: null
  });

  // Guest Information
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [adults, setAdults] = useState(1);
  const [childrenCount, setChildrenCount] = useState(0);
  const [termsAccepted, setTermsAccepted] = useState(false);

  // Anti-Bot Honeypot
  const [honeypot, setHoneypot] = useState('');

  // Status & Checkout Handling
  const [isSubmittingBooking, setIsSubmittingBooking] = useState(false);
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [bookingResponse, setBookingResponse] = useState<BookingResponseData | null>(null);
  const [checkoutMode, setCheckoutMode] = useState<'TEST' | 'LIVE'>('TEST');
  const [holdRemainingSeconds, setHoldRemainingSeconds] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Fetch Accommodations List from Backend cleanly without silently switching requested units
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 9000);

    const fetchAccommodations = async () => {
      if (active) {
        setLoadingInitial(true);
        setInventoryError(null);
      }
      try {
        const [accRes, settingsRes] = await Promise.all([
          fetch(`${API_BASE}/accommodations`, { signal: controller.signal }),
          fetch(`${API_BASE}/accommodations/public-settings`, { signal: controller.signal }).catch(() => null)
        ]);

        if (settingsRes && settingsRes.ok) {
          const settingsJson = await settingsRes.json();
          if (active && settingsJson?.success && settingsJson.data) {
            const d = settingsJson.data;
            const enabled = d.gstEnabled !== false;
            const percent = typeof d.gstPercent === 'number' && d.gstPercent > 0 ? d.gstPercent : 12;
            setGstConfig({ enabled, percent });
          }
        }

        if (!accRes.ok) {
          throw new Error(`Unable to load live room inventory (HTTP ${accRes.status}).`);
        }

        const data = await accRes.json();
        if (!data.success || !Array.isArray(data.data) || data.data.length === 0) {
          throw new Error(data.message || 'Live room inventory returned no active accommodations.');
        }

        const mergedList = mergeLiveAccommodations(data.data as AccommodationItem[]);
        const targetHint = id || initialAccQuery;
        const matched = targetHint ? resolveAccommodationByParam(mergedList, targetHint) : null;

        if (!active) return;

        if (targetHint && !matched) {
          // Requested room (e.g. /book/room-3) is missing or disabled on the server.
          // Preserve requested room visibly as unavailable and NEVER silently switch to Room 1.
          const requestedDefault = resolveAccommodationByParam(DEFAULT_ACCOMMODATIONS, targetHint);
          if (requestedDefault) {
            const preservedOfflineUnit: AccommodationItem = {
              ...requestedDefault,
              active: false
            };
            const listWithPreserved = sortAccommodationsCanonical([
              ...mergedList,
              preservedOfflineUnit
            ]);
            setAccommodations(listWithPreserved);
            setSelectedAccId(preservedOfflineUnit._id);
            setMissingRequestedUnitName(preservedOfflineUnit.name);
            setInventoryError(null);
            return;
          }
        }

        setMissingRequestedUnitName(null);
        setInventoryError(null);
        setAccommodations(mergedList);
        setSelectedAccId((prevId) => {
          if (matched) return matched._id;
          const keepExisting = resolveAccommodationByParam(mergedList, prevId);
          return keepExisting ? keepExisting._id : mergedList[0]._id;
        });
      } catch (err: unknown) {
        if (!active) return;
        const isAbort = err instanceof Error && err.name === 'AbortError';
        setInventoryError(
          isAbort
            ? 'Loading room inventory timed out. Please retry before submitting your booking.'
            : err instanceof Error
              ? err.message
              : 'Unable to reach booking server to verify room inventory. Please retry.'
        );
      } finally {
        window.clearTimeout(timeoutId);
        if (active) setLoadingInitial(false);
      }
    };
    fetchAccommodations();
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timeoutId);
    };
  }, [id, initialAccQuery, inventoryReloadKey]);

  // Persist non-personal search filters into sessionStorage & query string for reload / Back navigation
  useEffect(() => {
    saveNonPersonalFilters({
      checkInDate,
      checkInTime,
      durationHours,
      accommodationType: accommodationFilter
    });

    const nextParams = new URLSearchParams();
    if (checkInDate) nextParams.set('date', checkInDate);
    if (checkInTime) nextParams.set('time', checkInTime);
    if (durationHours && (durationHours !== 12 || checkInDate || checkInTime)) {
      nextParams.set('duration', String(durationHours));
    }
    if (accommodationFilter !== 'ALL') {
      nextParams.set('type', accommodationFilter);
    }

    const currentQs = searchParams.toString();
    const nextQs = nextParams.toString();
    if (currentQs !== nextQs) {
      setSearchParams(nextParams, { replace: true });
    }
  }, [checkInDate, checkInTime, durationHours, accommodationFilter, searchParams, setSearchParams]);

  // Sync URL param changes (e.g. Back button across /book/room-1 -> /book/hall)
  const routeMatchedAcc = useMemo(() => {
    if (!id || accommodations.length === 0) return null;
    return resolveAccommodationByParam(accommodations, id);
  }, [id, accommodations]);

  useEffect(() => {
    if (!routeMatchedAcc || routeMatchedAcc._id === selectedAccId) return;
    const timer = window.setTimeout(() => {
      setSelectedAccId(routeMatchedAcc._id);
      setSelectedBedIds([]);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [routeMatchedAcc, selectedAccId]);

  const isTargetedRoomEntry = Boolean(id || initialAccQuery);

  const activeAccommodation = useMemo(
    () => accommodations.find((a) => a._id === selectedAccId) || accommodations[0] || null,
    [accommodations, selectedAccId]
  );

  // Filtered accommodations based on user toggle (or scoped solely to chosen room on /book/:id)
  const displayedAccommodations = useMemo(() => {
    if (isTargetedRoomEntry && activeAccommodation) {
      return [activeAccommodation];
    }
    if (accommodationFilter === 'ALL') return accommodations;
    return accommodations.filter((a) => a.type === accommodationFilter);
  }, [isTargetedRoomEntry, activeAccommodation, accommodations, accommodationFilter]);

  // Confirmed backend-available alternatives shown ONLY when targeted room is unavailable
  const confirmedAlternatives = useMemo(() => {
    if (!activeAccommodation || !liveAvailability || availabilityState.loading || availabilityState.error) {
      return [];
    }
    const availPrivateIds = Array.isArray(liveAvailability.privateRooms?.availableIds)
      ? liveAvailability.privateRooms.availableIds
      : [];

    return accommodations.filter((candidate) => {
      if (candidate._id === activeAccommodation._id || !candidate.active) return false;
      if (candidate.type === 'PRIVATE_ROOM') {
        return availPrivateIds.includes(candidate._id);
      }
      if (candidate.type === 'HALL') {
        return (liveAvailability.hall?.available || 0) > 0;
      }
      return false;
    });
  }, [accommodations, activeAccommodation, liveAvailability, availabilityState.loading, availabilityState.error]);

  // Individual Hall Beds mapped strictly by bedNumber & real MongoDB Bed._id
  const hallBeds = useMemo(() => {
    const liveHallAcc = liveAvailability?.accommodations?.find((a) => a.type === 'HALL');
    if (liveHallAcc?.beds && liveHallAcc.beds.length > 0) {
      return [...liveHallAcc.beds]
        .sort((a, b) => a.bedNumber - b.bedNumber)
        .map((bed) => ({
          id: bed._id,
          bedNumber: bed.bedNumber,
          available: bed.available,
          pricePerDay: bed.pricePerDay
        }));
    }

    const availableIdSet = new Set(liveAvailability?.hall?.availableBedIds || []);
    if (activeAccommodation?.type === 'HALL' && activeAccommodation.beds && activeAccommodation.beds.length > 0) {
      return [...activeAccommodation.beds]
        .sort((a, b) => a.bedNumber - b.bedNumber)
        .map((bed) => ({
          id: bed._id,
          bedNumber: bed.bedNumber,
          available: liveAvailability ? availableIdSet.has(bed._id) : true,
          pricePerDay: bed.pricePerDay
        }));
    }

    // Pre-fetch visual fallback before check-in slot is chosen
    return [1, 2, 3, 4, 5].map((num) => ({
      id: `bed-${num}`,
      bedNumber: num,
      available: true,
      pricePerDay: 300
    }));
  }, [liveAvailability, activeAccommodation]);

  // Keep selected beds valid if live availability updates and marks a chosen bed booked
  const validSelectedBedIds = useMemo(() => {
    if (!activeAccommodation || activeAccommodation.type !== 'HALL') return [];
    const availableMap = new Map(hallBeds.map((b) => [b.id, b.available]));
    return selectedBedIds.filter((bedId) => {
      if (availableMap.has(bedId)) return availableMap.get(bedId);
      // Map placeholder bed-N to live Bed._id if liveAvailability just arrived
      if (bedId.startsWith('bed-')) {
        const num = Number(bedId.replace('bed-', ''));
        const matched = hallBeds.find((b) => b.bedNumber === num);
        return matched ? matched.available : false;
      }
      return false;
    }).map((bedId) => {
      if (bedId.startsWith('bed-')) {
        const num = Number(bedId.replace('bed-', ''));
        const matched = hallBeds.find((b) => b.bedNumber === num);
        return matched ? matched.id : bedId;
      }
      return bedId;
    });
  }, [activeAccommodation, hallBeds, selectedBedIds]);

  const handleSelectAccommodation = useCallback(
    (accId: string) => {
      setSelectedAccId(accId);
      setSelectedBedIds([]);
      setErrorMessage(null);
      const target = accommodations.find((a) => a._id === accId);
      if (target) {
        if (target.active && isMongoId(target._id)) {
          setMissingRequestedUnitName(null);
        }
        const slug = getCanonicalAccommodationSlug(target);
        const qs = buildFilterQueryString({
          checkInDate,
          checkInTime,
          durationHours,
          accommodationType: accommodationFilter
        });
        navigate(`/book/${slug}${qs}`, { replace: true });
      }
    },
    [accommodations, checkInDate, checkInTime, durationHours, accommodationFilter, navigate]
  );

  // Hold Expiry Live Countdown Timer on Step 3
  useEffect(() => {
    if (step !== 3 || !bookingResponse?.holdExpiresAt) return;

    const expiryMs = new Date(bookingResponse.holdExpiresAt).getTime();
    if (isNaN(expiryMs)) return;

    const updateTick = () => {
      const diff = Math.max(0, Math.floor((expiryMs - Date.now()) / 1000));
      setHoldRemainingSeconds(diff);
    };

    const initialTimer = window.setTimeout(updateTick, 0);
    const interval = window.setInterval(updateTick, 1000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, [step, bookingResponse?.holdExpiresAt]);

  // Guest Capacity Constraints Enforcement
  const maxAdultsAllowed = activeAccommodation?.capacity?.adults ?? (activeAccommodation?.type === 'PRIVATE_ROOM' ? 2 : 5);
  const maxChildrenAllowed = activeAccommodation?.capacity?.children ?? 0;

  const effectiveAdults =
    activeAccommodation?.type === 'HALL'
      ? Math.max(1, validSelectedBedIds.length)
      : Math.min(adults, maxAdultsAllowed);
  const effectiveChildren =
    activeAccommodation?.type === 'HALL' ? 0 : Math.min(childrenCount, maxChildrenAllowed);

  // Server-matched INR Calculation
  const slotMultiplier = Math.ceil(durationHours / 12);
  const isSaturday = useMemo(() => {
    if (!checkInDate) return false;
    return new Date(`${checkInDate}T12:00:00+05:30`).getUTCDay() === 6;
  }, [checkInDate]);

  const estimatedBase = useMemo(() => {
    if (!activeAccommodation) return 0;
    const baseRate = activeAccommodation.pricePerDay;
    if (activeAccommodation.type === 'PRIVATE_ROOM') {
      return baseRate * slotMultiplier;
    }
    const bedCount = Math.max(1, validSelectedBedIds.length);
    return baseRate * bedCount * slotMultiplier;
  }, [activeAccommodation, slotMultiplier, validSelectedBedIds.length]);

  const estimatedGst = useMemo(() => {
    if (!gstConfig.enabled) return 0;
    return Math.round(((estimatedBase * gstConfig.percent) / 100) * 100) / 100;
  }, [estimatedBase, gstConfig]);

  const estimatedTotal = useMemo(
    () => Math.round((estimatedBase + estimatedGst) * 100) / 100,
    [estimatedBase, estimatedGst]
  );

  const toggleBedSelection = (bedId: string) => {
    setSelectedBedIds((prev) => {
      const normalizedPrev = prev.map((existingId) => {
        if (existingId.startsWith('bed-')) {
          const num = Number(existingId.replace('bed-', ''));
          const matched = hallBeds.find((b) => b.bedNumber === num);
          return matched ? matched.id : existingId;
        }
        return existingId;
      });
      if (normalizedPrev.includes(bedId)) {
        return normalizedPrev.filter((item) => item !== bedId);
      }
      if (normalizedPrev.length >= 5) return normalizedPrev;
      return [...normalizedPrev, bedId];
    });
  };

  // Validate Availability for Active Selection
  const isRequestedUnitInactiveOrOffline = Boolean(
    activeAccommodation && (!activeAccommodation.active || Boolean(missingRequestedUnitName && !isMongoId(activeAccommodation._id)))
  );

  const isSelectionUnavailable = useMemo(() => {
    if (!activeAccommodation) return false;
    if (isRequestedUnitInactiveOrOffline) return true;
    if (!liveAvailability) return false;
    if (activeAccommodation.type === 'PRIVATE_ROOM') {
      const availIds = liveAvailability.privateRooms?.availableIds;
      return Array.isArray(availIds) ? !availIds.includes(activeAccommodation._id) : false;
    }
    if (activeAccommodation.type === 'HALL') {
      return liveAvailability.hall.available === 0;
    }
    return false;
  }, [liveAvailability, activeAccommodation, isRequestedUnitInactiveOrOffline]);

  // Step 1 -> Step 2 (Review)
  const handleProceedToReview = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (loadingInitial) {
      setErrorMessage('Still loading live room inventory from server. Please wait a moment.');
      return;
    }
    if (inventoryError || isRequestedUnitInactiveOrOffline) {
      setErrorMessage(
        `${activeAccommodation?.name || 'Requested unit'} is currently unavailable in live server inventory or inventory check failed. Please retry instead of switching rooms.`
      );
      return;
    }
    if (!checkInDate || !checkInTime) {
      setErrorMessage('Please select both check-in date and check-in time in Asia/Kolkata.');
      return;
    }
    if (availabilityState.error) {
      setErrorMessage('Live availability could not be verified. Please retry the availability check.');
      return;
    }
    if (isSelectionUnavailable) {
      setErrorMessage(
        `${activeAccommodation?.name || 'Selected unit'} is already booked for this stay window. Please select another unit or stay window.`
      );
      return;
    }
    if (activeAccommodation?.type === 'HALL' && validSelectedBedIds.length === 0) {
      setErrorMessage('Please select at least 1 individual bed in the Devotee Community Hall.');
      return;
    }
    if (activeAccommodation?.type === 'HALL' && validSelectedBedIds.some((bId) => !isMongoId(bId))) {
      setErrorMessage('Please wait for live Hall bed IDs to finish loading before continuing.');
      return;
    }
    if (!customerName.trim() || customerName.trim().length < 2) {
      setErrorMessage('Please enter the primary guest full name.');
      return;
    }
    const sanitizedPhone = phone.replace(/[^0-9]/g, '').slice(-10);
    if (sanitizedPhone.length < 10) {
      setErrorMessage('Please enter a valid 10-digit Indian mobile number.');
      return;
    }
    if (!address.trim() || address.trim().length < 5) {
      setErrorMessage('Please enter your city and home address (minimum 5 characters).');
      return;
    }

    setStep(2);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Step 2 -> Step 3 (Create Atomic 15-min Hold Booking on Backend)
  const handleCreateBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!termsAccepted) {
      setErrorMessage('Please accept the sanctuary booking policies and terms to proceed.');
      return;
    }
    if (!activeAccommodation || !isMongoId(activeAccommodation._id)) {
      setErrorMessage('Still syncing live room inventory from the server. Please try again in a moment.');
      return;
    }

    setIsSubmittingBooking(true);
    setErrorMessage(null);

    try {
      const checkInIso = toKolkataIsoString(checkInDate, checkInTime);
      const checkOutIso = new Date(
        new Date(checkInIso).getTime() + durationHours * 60 * 60 * 1000
      ).toISOString();

      const sanitizedPhone = phone.replace(/[^0-9]/g, '').slice(-10);

      const payload: Record<string, unknown> = {
        customerName: customerName.trim(),
        phone: sanitizedPhone,
        address: address.trim(),
        checkIn: checkInIso,
        checkOut: checkOutIso,
        adults: effectiveAdults,
        children: effectiveChildren,
        childrenAges: Array.from({ length: effectiveChildren }, () => 8),
        accommodationType: activeAccommodation.type,
        accommodationId: activeAccommodation._id,
        policyAccepted: true,
        website_hp: honeypot
      };

      if (activeAccommodation.type === 'HALL') {
        payload.bedIds = validSelectedBedIds;
      }

      const res = await fetch(`${API_BASE}/bookings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Unable to reserve inventory hold. Please re-check availability.');
      }

      const bookingData = data.data as BookingResponseData;
      setBookingResponse(bookingData);

      if (bookingData.bookingAccessToken && bookingData.bookingId) {
        try {
          window.sessionStorage.setItem(
            `booking_token_${bookingData.bookingId}`,
            bookingData.bookingAccessToken
          );
        } catch {
          // Ignore storage error
        }
      }

      setStep(3);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Server error creating booking hold.';
      setErrorMessage(message);
    } finally {
      setIsSubmittingBooking(false);
    }
  };

  // Step 3: Create Razorpay Order & Open Standard Checkout in Test Mode
  const handleRazorpayCheckout = async () => {
    if (!bookingResponse) return;

    if (holdRemainingSeconds !== null && holdRemainingSeconds <= 0) {
      setErrorMessage(
        'Your 15-minute inventory hold has expired. Please start a fresh reservation for updated availability.'
      );
      return;
    }

    setIsProcessingPayment(true);
    setErrorMessage(null);

    try {
      const scriptLoaded = await loadRazorpayCheckoutScript();
      if (!scriptLoaded || !window.Razorpay) {
        throw new Error(
          'Unable to load Razorpay Checkout script. Please check your connection or disable script blockers and retry.'
        );
      }

      const orderRes = await fetch(`${API_BASE}/payments/razorpay/create-order`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(bookingResponse.bookingAccessToken
            ? { 'X-Booking-Token': bookingResponse.bookingAccessToken }
            : {})
        },
        body: JSON.stringify({
          bookingId: bookingResponse.bookingId,
          token: bookingResponse.bookingAccessToken
        })
      });

      const orderData = await orderRes.json();
      if (!orderRes.ok || !orderData.success) {
        if (orderRes.status === 409 && orderData.holdExpired) {
          setHoldRemainingSeconds(0);
        }
        throw new Error(orderData.message || 'Failed to create Razorpay order.');
      }
      if (orderData.mode === 'LIVE' || orderData.mode === 'TEST') {
        setCheckoutMode(orderData.mode);
      }

      const sanitizedPhone = phone.replace(/[^0-9]/g, '').slice(-10);

      const options: Record<string, unknown> = {
        key: orderData.keyId,
        amount: orderData.amount,
        currency: orderData.currency || 'INR',
        name: 'Venkata Durga Rooms (VDR)',
        description: `${activeAccommodation?.name || 'Temple Stay'} — ${bookingResponse.bookingId}`,
        order_id: orderData.orderId,
        prefill: {
          name: customerName.trim(),
          contact: sanitizedPhone ? `+91${sanitizedPhone}` : undefined
        },
        notes: {
          bookingId: bookingResponse.bookingId,
          mode: orderData.mode || 'TEST'
        },
        theme: {
          color: '#49382B'
        },
        modal: {
          ondismiss: () => {
            setIsProcessingPayment(false);
            setErrorMessage(
              'Checkout window was closed before completing payment. Your inventory hold stays active until the countdown expires — you may retry payment or release the hold.'
            );
          }
        },
        handler: async (response: RazorpaySuccessResponse) => {
          try {
            const verifyRes = await fetch(`${API_BASE}/payments/razorpay/verify`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(bookingResponse.bookingAccessToken
                  ? { 'X-Booking-Token': bookingResponse.bookingAccessToken }
                  : {})
              },
              body: JSON.stringify({
                bookingId: bookingResponse.bookingId,
                token: bookingResponse.bookingAccessToken,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature
              })
            });

            const verifyData = await verifyRes.json();
            if (!verifyRes.ok && !verifyData.reconciliationRequired) {
              throw new Error(verifyData.message || 'Payment verification failed on server.');
            }

            const tokenParam = bookingResponse.bookingAccessToken
              ? `&token=${encodeURIComponent(bookingResponse.bookingAccessToken)}`
              : '';
            navigate(
              `/payment/status?id=${encodeURIComponent(bookingResponse.bookingId)}${tokenParam}`
            );
          } catch (verifyErr: unknown) {
            const msg =
              verifyErr instanceof Error
                ? verifyErr.message
                : 'Unable to verify payment signature on server.';
            setErrorMessage(msg);
            setIsProcessingPayment(false);
          }
        }
      };

      const razorpay = new window.Razorpay(options);
      razorpay.on('payment.failed', async (failedEvent: RazorpayFailedResponse) => {
        try {
          await fetch(`${API_BASE}/payments/razorpay/failed`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              bookingId: bookingResponse.bookingId,
              token: bookingResponse.bookingAccessToken,
              code: failedEvent?.error?.code,
              reason: failedEvent?.error?.description || failedEvent?.error?.reason || 'Payment failed',
              releaseHold: false
            })
          });
        } catch {
          // Non-blocking diagnostic sync
        }
        setIsProcessingPayment(false);
        setErrorMessage(
          failedEvent?.error?.description ||
            'Payment did not complete in Razorpay Checkout. You can retry with another method before your hold expires.'
        );
      });

      razorpay.open();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to start Razorpay Checkout.';
      setErrorMessage(msg);
      setIsProcessingPayment(false);
    }
  };

  // Explicit Guest Hold Release if guest decides to change stay before paying
  const handleReleaseHold = async () => {
    if (!bookingResponse) {
      setStep(1);
      return;
    }

    setIsProcessingPayment(true);
    try {
      await fetch(`${API_BASE}/payments/razorpay/failed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingId: bookingResponse.bookingId,
          token: bookingResponse.bookingAccessToken,
          reason: 'Guest released hold during checkout',
          releaseHold: true
        })
      });
    } catch {
      // Allow stepping back even if hold release call fails
    } finally {
      setIsProcessingPayment(false);
      setBookingResponse(null);
      setHoldRemainingSeconds(null);
      setErrorMessage(null);
      setStep(1);
    }
  };

  const formattedBookingTimeSummary = useMemo(() => {
    if (!checkInDate || !checkInTime) return 'Not selected';
    try {
      const inIso = toKolkataIsoString(checkInDate, checkInTime);
      const inDate = new Date(inIso);
      const outDate = new Date(inDate.getTime() + durationHours * 60 * 60 * 1000);
      const opt: Intl.DateTimeFormatOptions = {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      };
      return `${inDate.toLocaleString('en-IN', opt)} → ${outDate.toLocaleString('en-IN', opt)} IST`;
    } catch {
      return `${checkInDate} ${checkInTime}`;
    }
  }, [checkInDate, checkInTime, durationHours]);

  return (
    <div className="vdr-ed-scope" style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', overflowX: 'clip' }}>
      <div className="vdr-ed-page vdr-ed-page--narrow">
      {/* Sanctuary Reservation Header */}
      <div className="vdr-ed-page-header" style={{ marginBottom: '2rem' }}>
        <span className="vdr-ed-eyebrow">Sri Venkateswara Swamy Sanctuary</span>
        <h1>Book Your Temple Stay</h1>
        <p>
          Select your Vadapalli room or shared hall bed, check-in slot in IST, and complete your reservation securely with Razorpay.
        </p>
      </div>

      {/* Editorial Progress Stepper */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          gap: 'clamp(0.75rem, 3vw, 2rem)',
          marginBottom: '2.5rem',
          borderBottom: '1px solid var(--border-color)',
          paddingBottom: '1.25rem',
          flexWrap: 'wrap'
        }}
        role="navigation"
        aria-label="Booking steps navigation"
      >
        <button
          type="button"
          onClick={() => {
            if (step === 2) {
              setErrorMessage(null);
              setStep(1);
            }
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            background: 'transparent',
            border: 'none',
            borderBottom: step === 1 ? '2px solid var(--color-primary)' : '2px solid transparent',
            padding: '0.5rem 0.25rem',
            color: step >= 1 ? 'var(--color-primary)' : 'var(--text-muted)',
            fontWeight: step === 1 ? 600 : 500,
            cursor: step === 2 ? 'pointer' : 'default',
            transition: 'all 0.2s ease'
          }}
        >
          <span
            style={{
              fontFamily: 'Cinzel, Georgia, serif',
              fontSize: '0.75rem',
              letterSpacing: '0.12em',
              color: step === 1 ? 'var(--color-primary)' : 'var(--color-secondary)'
            }}
          >
            01
          </span>
          <span style={{ fontSize: '0.82rem', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
            Stay &amp; Details
          </span>
          {step === 2 && (
            <span style={{ fontSize: '0.7rem', color: 'var(--color-secondary)', marginLeft: '0.2rem' }}>
              • Edit
            </span>
          )}
        </button>

        <span style={{ color: 'var(--border-color)', fontSize: '0.8rem', userSelect: 'none' }}>/</span>

        <button
          type="button"
          onClick={() => {
            if (step === 1) {
              if (!checkInDate || !checkInTime) {
                setErrorMessage('Please select both check-in date and check-in time first.');
                return;
              }
              if (!activeAccommodation) {
                setErrorMessage('Please select an accommodation option first.');
                return;
              }
              if (activeAccommodation.type === 'HALL' && validSelectedBedIds.length === 0) {
                setErrorMessage('Please select at least one bed in the shared hall.');
                return;
              }
              setErrorMessage(null);
              setStep(2);
            }
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            background: 'transparent',
            border: 'none',
            borderBottom: step === 2 ? '2px solid var(--color-primary)' : '2px solid transparent',
            padding: '0.5rem 0.25rem',
            color: step >= 2 ? 'var(--color-primary)' : 'var(--text-muted)',
            fontWeight: step === 2 ? 600 : 500,
            cursor: step === 1 && Boolean(checkInDate && checkInTime && activeAccommodation) ? 'pointer' : 'default',
            transition: 'all 0.2s ease'
          }}
        >
          <span
            style={{
              fontFamily: 'Cinzel, Georgia, serif',
              fontSize: '0.75rem',
              letterSpacing: '0.12em',
              color: step === 2 ? 'var(--color-primary)' : 'var(--color-secondary)'
            }}
          >
            02
          </span>
          <span style={{ fontSize: '0.82rem', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
            Review &amp; Terms
          </span>
        </button>

        <span style={{ color: 'var(--border-color)', fontSize: '0.8rem', userSelect: 'none' }}>/</span>

        <button
          type="button"
          onClick={() => {
            if (step < 3 && bookingResponse) {
              setErrorMessage(null);
              setStep(3);
            }
          }}
          disabled={step === 3 || !bookingResponse}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            background: 'transparent',
            border: 'none',
            borderBottom: step === 3 ? '2px solid var(--color-primary)' : '2px solid transparent',
            padding: '0.5rem 0.25rem',
            color: step === 3 ? 'var(--color-primary)' : 'var(--text-muted)',
            fontWeight: step === 3 ? 600 : 500,
            cursor: step < 3 && bookingResponse ? 'pointer' : 'default',
            transition: 'all 0.2s ease'
          }}
        >
          <span
            style={{
              fontFamily: 'Cinzel, Georgia, serif',
              fontSize: '0.75rem',
              letterSpacing: '0.12em',
              color: step === 3 ? 'var(--color-primary)' : 'var(--color-secondary)'
            }}
          >
            03
          </span>
          <span style={{ fontSize: '0.82rem', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
            Payment Checkout
          </span>
        </button>
      </div>

      {errorMessage && (
        <div
          role="alert"
          style={{
            marginBottom: '1.75rem',
            padding: '1rem 1.25rem',
            backgroundColor: '#FAF5F2',
            border: '1px solid #D97706',
            borderRadius: 'var(--radius-sm)',
            color: '#92400E',
            fontSize: '0.9rem',
            lineHeight: 1.5
          }}
        >
          {errorMessage}
        </div>
      )}

      <div className="vdr-ed-panel">
        {/* ==================================================== */}
        {/* STEP 1: DATE, TIME, INVENTORY & GUEST DETAILS */}
        {/* ==================================================== */}
        {step === 1 && (
          <form onSubmit={handleProceedToReview}>
            {/* 1. Accommodation Selection */}
            <div id="accommodation-section" style={{ marginBottom: '2.25rem' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-end',
                  flexWrap: 'wrap',
                  gap: '0.75rem',
                  marginBottom: '1rem'
                }}
              >
                <div>
                  <label
                    htmlFor={isTargetedRoomEntry ? undefined : 'acc-type-select'}
                    style={{
                      display: 'block',
                      fontSize: '1.05rem',
                      fontFamily: 'Cormorant Garamond, serif',
                      fontWeight: 600,
                      color: 'var(--color-primary)',
                      margin: 0
                    }}
                  >
                    {isTargetedRoomEntry ? '1. Selected Accommodation' : '1. Select Accommodation Type'}
                  </label>
                  <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                    {isTargetedRoomEntry
                      ? 'Choose your check-in date, arrival time, and duration below to confirm live availability for this stay.'
                      : 'Choose between private rooms (₹700–₹1,000 / 12h) or individual hall beds (₹300 / 12h).'}
                  </p>
                </div>

                {/* Filter Tabs (shown only on generic /book entry) */}
                {isTargetedRoomEntry ? (
                  <Link
                    to={`/book${buildFilterQueryString({
                      checkInDate,
                      checkInTime,
                      durationHours,
                      accommodationType: 'ALL'
                    })}`}
                    className="vdr-ed-text-link"
                    style={{ fontSize: '0.8rem' }}
                  >
                    Browse all rooms
                  </Link>
                ) : (
                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => setAccommodationFilter('ALL')}
                    style={{
                      padding: '0.35rem 0.75rem',
                      fontSize: '0.75rem',
                      letterSpacing: '0.05em',
                      textTransform: 'uppercase',
                      fontWeight: 600,
                      borderRadius: 'var(--radius-sm)',
                      border: `1px solid ${accommodationFilter === 'ALL' ? 'var(--color-primary)' : 'var(--border-color)'}`,
                      backgroundColor: accommodationFilter === 'ALL' ? 'var(--color-primary)' : '#FFFFFF',
                      color: accommodationFilter === 'ALL' ? '#FFFFFF' : 'var(--text-muted)',
                      cursor: 'pointer'
                    }}
                  >
                    All ({accommodations.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAccommodationFilter('PRIVATE_ROOM')}
                    style={{
                      padding: '0.35rem 0.75rem',
                      fontSize: '0.75rem',
                      letterSpacing: '0.05em',
                      textTransform: 'uppercase',
                      fontWeight: 600,
                      borderRadius: 'var(--radius-sm)',
                      border: `1px solid ${accommodationFilter === 'PRIVATE_ROOM' ? 'var(--color-primary)' : 'var(--border-color)'}`,
                      backgroundColor: accommodationFilter === 'PRIVATE_ROOM' ? 'var(--color-primary)' : '#FFFFFF',
                      color: accommodationFilter === 'PRIVATE_ROOM' ? '#FFFFFF' : 'var(--text-muted)',
                      cursor: 'pointer'
                    }}
                  >
                    Private Rooms (₹700–₹1,000)
                  </button>
                  <button
                    type="button"
                    onClick={() => setAccommodationFilter('HALL')}
                    style={{
                      padding: '0.35rem 0.75rem',
                      fontSize: '0.75rem',
                      letterSpacing: '0.05em',
                      textTransform: 'uppercase',
                      fontWeight: 600,
                      borderRadius: 'var(--radius-sm)',
                      border: `1px solid ${accommodationFilter === 'HALL' ? 'var(--color-primary)' : 'var(--border-color)'}`,
                      backgroundColor: accommodationFilter === 'HALL' ? 'var(--color-primary)' : '#FFFFFF',
                      color: accommodationFilter === 'HALL' ? '#FFFFFF' : 'var(--text-muted)',
                      cursor: 'pointer'
                    }}
                  >
                    Hall Beds (₹300)
                  </button>
                </div>
                )}
              </div>

              {/* Direct Dropdown Option Field (hidden on targeted /book/:id entry) */}
              {!isTargetedRoomEntry && (
              <div
                style={{
                  marginBottom: '1.25rem',
                  backgroundColor: 'var(--bg-sandstone-light)',
                  padding: '0.85rem 1rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)'
                }}
              >
                <label
                  htmlFor="acc-type-select"
                  style={{
                    display: 'block',
                    fontSize: '0.78rem',
                    textTransform: 'uppercase',
                    letterSpacing: '0.08em',
                    fontWeight: 600,
                    color: 'var(--color-primary)',
                    marginBottom: '0.4rem'
                  }}
                >
                  Accommodation Selector
                </label>
                <select
                  id="acc-type-select"
                  value={selectedAccId}
                  onChange={(e) => handleSelectAccommodation(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.65rem 0.85rem',
                    fontSize: '0.9rem',
                    fontFamily: 'inherit',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                    backgroundColor: '#FFFFFF',
                    color: 'var(--text-main)',
                    cursor: 'pointer'
                  }}
                >
                  {accommodations.map((acc) => (
                    <option key={acc._id} value={acc._id}>
                      {acc.name} — {acc.type === 'PRIVATE_ROOM' ? (/room\s*3|mini/i.test(acc.name) ? 'Compact Private Room' : 'Private Suite') : 'Devotee Community Hall'} (₹{acc.pricePerDay} / 12h)
                    </option>
                  ))}
                </select>
              </div>
              )}

              {/* Inventory Loading, Failure Retry & Unavailable Unit Alerts */}
              {loadingInitial && (
                <div
                  role="status"
                  aria-live="polite"
                  style={{
                    marginBottom: '1rem',
                    padding: '0.75rem 1rem',
                    backgroundColor: 'var(--bg-sandstone-light)',
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: '0.84rem',
                    color: 'var(--color-primary)'
                  }}
                >
                  Loading live room inventory and official tariffs from the booking server...
                </div>
              )}

              {!loadingInitial && inventoryError && (
                <div
                  role="alert"
                  style={{
                    marginBottom: '1rem',
                    padding: '0.85rem 1.05rem',
                    backgroundColor: '#FFF5F5',
                    border: '1px solid rgba(140, 59, 55, 0.35)',
                    borderRadius: 'var(--radius-sm)',
                    color: '#991B1B',
                    fontSize: '0.86rem',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '0.75rem',
                    flexWrap: 'wrap'
                  }}
                >
                  <span>{inventoryError}</span>
                  <button
                    type="button"
                    onClick={() => setInventoryReloadKey((k) => k + 1)}
                    className="btn btn-secondary"
                    style={{ padding: '0.38rem 0.85rem', fontSize: '0.76rem' }}
                  >
                    Retry Inventory
                  </button>
                </div>
              )}

              {!loadingInitial && !inventoryError && missingRequestedUnitName && (
                <div
                  role="alert"
                  style={{
                    marginBottom: '1rem',
                    padding: '0.85rem 1.05rem',
                    backgroundColor: '#FFFBEB',
                    border: '1px solid #F59E0B',
                    borderRadius: 'var(--radius-sm)',
                    color: '#92400E',
                    fontSize: '0.86rem',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '0.75rem',
                    flexWrap: 'wrap'
                  }}
                >
                  <span>
                    <strong>{missingRequestedUnitName}</strong> is currently unavailable or inactive in live server inventory. Your selection has been preserved cleanly without switching to another room.
                  </span>
                  <button
                    type="button"
                    onClick={() => setInventoryReloadKey((k) => k + 1)}
                    className="btn btn-secondary"
                    style={{ padding: '0.38rem 0.85rem', fontSize: '0.76rem' }}
                  >
                    Retry
                  </button>
                </div>
              )}

              {/* Interactive Accommodation Selection Cards (Accessible Radio Group) */}
              <div
                role="radiogroup"
                aria-label="Choose Vadapalli accommodation unit"
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))',
                  gap: '1rem'
                }}
              >
                {displayedAccommodations.map((acc) => {
                  const isSelected = selectedAccId === acc._id;
                  const isPrivateRoom = acc.type === 'PRIVATE_ROOM';
                  const isMini = /room\s*3|mini/i.test(acc.name);
                  const photo = getUnitPhotoSet(acc).primary;
                  const capacityTag = isPrivateRoom
                    ? acc.capacity?.children > 0
                      ? `Max ${acc.capacity.adults} Adults + ${acc.capacity.children} Kids`
                      : `Max ${acc.capacity?.adults || 2} Adults`
                    : 'Individual Single Bed';

                  let availabilityStatus: { text: string; color: string; bg: string } = !acc.active
                    ? { text: 'Unavailable in Live Inventory', color: '#991B1B', bg: '#FFF5F5' }
                    : {
                        text: 'Select date & time below to check',
                        color: 'var(--text-muted)',
                        bg: 'var(--bg-sandstone-light)'
                      };

                  if (acc.active && checkInDate && checkInTime) {
                    if (availabilityState.loading || loadingInitial) {
                      availabilityStatus = {
                        text: 'Checking live availability...',
                        color: 'var(--color-secondary)',
                        bg: 'var(--bg-sandstone-light)'
                      };
                    } else if (availabilityState.error) {
                      availabilityStatus = {
                        text: 'Could not verify availability',
                        color: '#B91C1C',
                        bg: '#FEF2F2'
                      };
                    } else if (liveAvailability) {
                      if (isPrivateRoom) {
                        const availIds = liveAvailability.privateRooms?.availableIds;
                        const isAvail = Array.isArray(availIds) ? availIds.includes(acc._id) : true;
                        availabilityStatus = isAvail
                          ? { text: 'Available for Stay Window', color: '#15803D', bg: '#F0FDF4' }
                          : { text: 'Unavailable for Stay Window', color: '#B45309', bg: '#FFFBEB' };
                      } else {
                        const availCount = liveAvailability.hall.available;
                        const totalCount = liveAvailability.hall.total || 5;
                        availabilityStatus =
                          availCount > 0
                            ? { text: `${availCount} of ${totalCount} Beds Available`, color: '#15803D', bg: '#F0FDF4' }
                            : { text: 'Hall Fully Booked', color: '#B45309', bg: '#FFFBEB' };
                      }
                    }
                  }

                  return (
                    <div
                      key={acc._id}
                      role="radio"
                      aria-checked={isSelected}
                      tabIndex={0}
                      onClick={() => handleSelectAccommodation(acc._id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSelectAccommodation(acc._id);
                        }
                      }}
                      style={{
                        padding: '1rem',
                        borderRadius: '18px',
                        border: isSelected ? '2px solid var(--vdr-brown)' : '1px solid var(--vdr-sand)',
                        backgroundColor: isSelected ? 'var(--vdr-ivory)' : '#FFFFFF',
                        cursor: 'pointer',
                        transition: 'all 0.2s ease',
                        position: 'relative',
                        display: 'flex',
                        flexDirection: 'column',
                        boxShadow: isSelected ? '0 10px 26px -14px rgba(73, 56, 43, 0.28)' : 'none'
                      }}
                    >
                      <img
                        src={photo.src640}
                        width={640}
                        height={360}
                        alt={photo.alt}
                        loading="lazy"
                        decoding="async"
                        style={{
                          width: '100%',
                          height: 'auto',
                          aspectRatio: '16 / 9',
                          objectFit: 'cover',
                          borderRadius: '12px',
                          marginBottom: '0.85rem',
                          display: 'block'
                        }}
                      />
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'flex-start',
                          marginBottom: '0.5rem'
                        }}
                      >
                        <div>
                          <h3
                            style={{
                              fontFamily: 'Cormorant Garamond, serif',
                              fontSize: '1.2rem',
                              fontWeight: 600,
                              color: 'var(--color-primary)',
                              margin: 0
                            }}
                          >
                            {acc.name}
                          </h3>
                          <span
                            style={{
                              fontSize: '0.72rem',
                              letterSpacing: '0.08em',
                              textTransform: 'uppercase',
                              fontWeight: 600,
                              color: 'var(--color-secondary)',
                              display: 'inline-block',
                              marginTop: '0.2rem'
                            }}
                          >
                            {isPrivateRoom
                              ? isMini
                                ? 'Compact Private Room'
                                : 'Private Suite'
                              : 'Community Hall (5 Individual Beds)'}
                          </span>
                        </div>

                        <div style={{ textAlign: 'right' }}>
                          <span
                            style={{
                              fontFamily: 'Cinzel, Georgia, serif',
                              fontWeight: 600,
                              color: 'var(--color-primary)',
                              fontSize: '1.15rem',
                              display: 'block'
                            }}
                          >
                            ₹{acc.pricePerDay}
                          </span>
                          <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                            {isPrivateRoom ? 'per 12-hour slot' : 'per bed / 12h'}
                          </span>
                        </div>
                      </div>

                      <p
                        style={{
                          fontSize: '0.84rem',
                          color: 'var(--text-muted)',
                          margin: '0.5rem 0 0.85rem',
                          lineHeight: 1.5
                        }}
                      >
                        {acc.description}
                      </p>

                      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginBottom: '0.85rem' }}>
                        <span
                          style={{
                            fontSize: '0.72rem',
                            backgroundColor: '#FFFFFF',
                            border: '1px solid var(--border-color)',
                            color: 'var(--text-main)',
                            padding: '0.2rem 0.5rem',
                            borderRadius: 'var(--radius-sm)'
                          }}
                        >
                          {acc.bathroomType || (isPrivateRoom ? 'Attached Western' : 'Shared Bath')}
                        </span>
                        <span
                          style={{
                            fontSize: '0.72rem',
                            backgroundColor: '#FFFFFF',
                            border: '1px solid var(--border-color)',
                            color: 'var(--text-main)',
                            padding: '0.2rem 0.5rem',
                            borderRadius: 'var(--radius-sm)'
                          }}
                        >
                          {capacityTag}
                        </span>
                      </div>

                      <div style={{ marginBottom: '0.75rem' }}>
                        <PrasadamHighlight unit={acc} mode="card" compact />
                      </div>

                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          borderTop: '1px solid var(--border-color)',
                          paddingTop: '0.65rem',
                          gap: '0.5rem',
                          flexWrap: 'wrap'
                        }}
                      >
                        <span
                          style={{
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            padding: '0.2rem 0.5rem',
                            borderRadius: 'var(--radius-sm)',
                            color: availabilityStatus.color,
                            backgroundColor: availabilityStatus.bg
                          }}
                        >
                          {availabilityStatus.text}
                        </span>

                        <span
                          style={{
                            fontSize: '0.78rem',
                            letterSpacing: '0.05em',
                            textTransform: 'uppercase',
                            fontWeight: 600,
                            color: isSelected ? 'var(--color-primary)' : 'var(--text-muted)'
                          }}
                        >
                          {isSelected ? '✓ Selected' : 'Select'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Unavailable Targeted Room -> Confirmed Available Alternatives */}
              {isTargetedRoomEntry &&
                activeAccommodation &&
                !loadingInitial &&
                !availabilityState.loading &&
                !availabilityState.error &&
                (Boolean(liveAvailability) || isRequestedUnitInactiveOrOffline) &&
                isSelectionUnavailable && (
                  <div
                    role="region"
                    aria-label="Available alternative accommodations"
                    data-testid="booking-alternatives-panel"
                    style={{
                      marginTop: '1.25rem',
                      padding: '1.15rem 1.25rem',
                      borderRadius: '16px',
                      border: '1px solid rgba(180, 83, 9, 0.35)',
                      backgroundColor: '#FFFBEB'
                    }}
                  >
                    <p
                      style={{
                        margin: '0 0 0.85rem',
                        fontSize: '0.9rem',
                        fontWeight: 600,
                        color: '#92400E',
                        lineHeight: 1.5
                      }}
                    >
                      {activeAccommodation.name} is unavailable for this stay window.
                      {confirmedAlternatives.length > 0
                        ? ' Select one of these confirmed available alternatives for the same date and time:'
                        : liveAvailability
                          ? ' No other rooms or hall beds are available for this stay. Please choose a different check-in date or arrival time below.'
                          : ' Select a check-in date and arrival time below to check confirmed alternatives.'}
                    </p>

                    {confirmedAlternatives.length > 0 && (
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                          gap: '0.75rem'
                        }}
                      >
                        {confirmedAlternatives.map((alt) => {
                          const altIsHall = alt.type === 'HALL';
                          const availBeds = liveAvailability?.hall?.available || 0;
                          const totalBeds = liveAvailability?.hall?.total || 5;
                          return (
                            <div
                              key={alt._id}
                              data-testid={`alternative-unit-${getCanonicalAccommodationSlug(alt)}`}
                              style={{
                                padding: '0.9rem 1rem',
                                borderRadius: '14px',
                                backgroundColor: '#FFFFFF',
                                border: '1px solid var(--border-color)',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '0.4rem'
                              }}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.5rem' }}>
                                <strong style={{ color: 'var(--color-primary)', fontFamily: 'var(--font-serif)', fontSize: '1.12rem' }}>
                                  {alt.name}
                                </strong>
                                <span style={{ fontFamily: 'var(--font-display)', fontWeight: 600, color: 'var(--color-primary)', fontSize: '0.92rem' }}>
                                  ₹{alt.pricePerDay}
                                  <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontFamily: 'var(--font-family)', fontWeight: 400 }}>
                                    {altIsHall ? '/bed/12h' : '/12h'}
                                  </span>
                                </span>
                              </div>
                              <div style={{ fontSize: '0.76rem', color: '#15803D', fontWeight: 600 }}>
                                {altIsHall
                                  ? `${availBeds} of ${totalBeds} hall beds open`
                                  : 'Available for this stay'}
                              </div>
                              <div style={{ marginTop: '0.35rem' }}>
                                <button
                                  type="button"
                                  className="vdr-btn vdr-btn--compact"
                                  style={{ width: '100%' }}
                                  onClick={() => handleSelectAccommodation(alt._id)}
                                >
                                  {altIsHall ? 'Choose Hall Beds' : `Choose ${alt.name}`}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
            </div>

            {/* 2. Date, Time & Live Availability Component */}
            <div style={{ marginBottom: '2.25rem', borderTop: '1px solid var(--border-color)', paddingTop: '1.75rem' }}>
              <label
                style={{
                  display: 'block',
                  fontSize: '1.05rem',
                  fontFamily: 'Cormorant Garamond, serif',
                  fontWeight: 600,
                  color: 'var(--color-primary)',
                  marginBottom: '1rem'
                }}
              >
                2. Select Stay Date &amp; Time (Asia/Kolkata)
              </label>

              <DateTimeAvailabilitySelector
                checkInDate={checkInDate}
                onCheckInDateChange={setCheckInDate}
                checkInTime={checkInTime}
                onCheckInTimeChange={setCheckInTime}
                durationHours={durationHours}
                onDurationHoursChange={setDurationHours}
                accommodationTypeFilter={activeAccommodation?.type}
                onAvailabilityChange={setLiveAvailability}
                onAvailabilityStateChange={setAvailabilityState}
              />
            </div>

            {/* Hall Bed Selection (individual bed accounting) */}
            {activeAccommodation?.type === 'HALL' && (
              <div
                style={{
                  marginBottom: '2.25rem',
                  padding: '1.25rem',
                  backgroundColor: 'var(--bg-sandstone-light)',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)'
                }}
              >
                <label
                  style={{
                    display: 'block',
                    fontSize: '0.85rem',
                    textTransform: 'uppercase',
                    letterSpacing: '0.08em',
                    fontWeight: 600,
                    color: 'var(--color-primary)',
                    marginBottom: '0.35rem'
                  }}
                >
                  Select Hall Bed(s) to Reserve ({validSelectedBedIds.length} selected)
                </label>
                <p style={{ margin: '0 0 0.75rem', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  Each bed is checked individually across your entire stay in Asia/Kolkata.
                </p>
                <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
                  {hallBeds.map((bed) => {
                    const isSelected = validSelectedBedIds.includes(bed.id);
                    return (
                      <button
                        key={bed.id}
                        type="button"
                        disabled={!bed.available}
                        aria-pressed={isSelected}
                        onClick={() => toggleBedSelection(bed.id)}
                        style={{
                          padding: '0.5rem 1rem',
                          borderRadius: 'var(--radius-sm)',
                          border: `1px solid ${!bed.available ? 'var(--border-color)' : isSelected ? 'var(--color-primary)' : 'var(--border-color)'}`,
                          backgroundColor: !bed.available
                            ? '#E2E8F0'
                            : isSelected
                              ? 'var(--color-primary)'
                              : '#FFFFFF',
                          color: !bed.available
                            ? 'var(--text-muted)'
                            : isSelected
                              ? '#FFFFFF'
                              : 'var(--text-main)',
                          fontWeight: 500,
                          fontSize: '0.85rem',
                          cursor: !bed.available ? 'not-allowed' : 'pointer',
                          transition: 'all 0.2s ease'
                        }}
                      >
                        Bed #{bed.bedNumber} {!bed.available ? '(Booked)' : isSelected ? '✓ Selected' : ''}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 3. Guest Information */}
            <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '1.75rem', marginBottom: '2rem' }}>
              <label
                style={{
                  display: 'block',
                  fontSize: '1.05rem',
                  fontFamily: 'Cormorant Garamond, serif',
                  fontWeight: 600,
                  color: 'var(--color-primary)',
                  marginBottom: '1rem'
                }}
              >
                3. Devotee Details
              </label>

              {/* Anti-Bot Honeypot */}
              <div style={{ display: 'none', position: 'absolute', left: '-9999px', opacity: 0 }} aria-hidden="true">
                <label htmlFor="website_hp">Leave this field blank</label>
                <input
                  type="text"
                  id="website_hp"
                  name="website_hp"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                  tabIndex={-1}
                  autoComplete="off"
                />
              </div>

              <div style={{ marginBottom: '1.25rem' }}>
                <label
                  htmlFor="guest-full-name"
                  style={{
                    display: 'block',
                    fontSize: '0.82rem',
                    letterSpacing: '0.04em',
                    textTransform: 'uppercase',
                    fontWeight: 600,
                    color: 'var(--text-main)',
                    marginBottom: '0.4rem'
                  }}
                >
                  Full Name <span style={{ color: 'var(--color-secondary)' }}>*</span>
                </label>
                <input
                  id="guest-full-name"
                  type="text"
                  className="input-field"
                  required
                  placeholder="Primary guest / devotee name"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                />
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                  gap: '1.25rem',
                  marginBottom: '1.25rem'
                }}
              >
                <div>
                  <label
                    htmlFor="guest-phone"
                    style={{
                      display: 'block',
                      fontSize: '0.82rem',
                      letterSpacing: '0.04em',
                      textTransform: 'uppercase',
                      fontWeight: 600,
                      color: 'var(--text-main)',
                      marginBottom: '0.4rem'
                    }}
                  >
                    Mobile Number <span style={{ color: 'var(--color-secondary)' }}>*</span>
                  </label>
                  <input
                    id="guest-phone"
                    type="tel"
                    className="input-field"
                    required
                    placeholder="10-digit mobile number"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </div>
                <div>
                  <label
                    htmlFor="guest-address"
                    style={{
                      display: 'block',
                      fontSize: '0.82rem',
                      letterSpacing: '0.04em',
                      textTransform: 'uppercase',
                      fontWeight: 600,
                      color: 'var(--text-main)',
                      marginBottom: '0.4rem'
                    }}
                  >
                    City &amp; Address <span style={{ color: 'var(--color-secondary)' }}>*</span>
                  </label>
                  <input
                    id="guest-address"
                    type="text"
                    className="input-field"
                    required
                    minLength={5}
                    placeholder="City / town & residential address"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                  />
                </div>
              </div>

              {/* Guests Count strictly matched to unit limits */}
              {activeAccommodation?.type === 'PRIVATE_ROOM' && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: maxChildrenAllowed > 0 ? '1fr 1fr' : '1fr',
                    gap: '1.25rem',
                    marginBottom: '1.25rem'
                  }}
                >
                  <div>
                    <label
                      htmlFor="guest-adults"
                      style={{
                        display: 'block',
                        fontSize: '0.82rem',
                        letterSpacing: '0.04em',
                        textTransform: 'uppercase',
                        fontWeight: 600,
                        color: 'var(--text-main)',
                        marginBottom: '0.4rem'
                      }}
                    >
                      Adults (Max {maxAdultsAllowed})
                    </label>
                    <select
                      id="guest-adults"
                      className="input-field"
                      value={effectiveAdults}
                      onChange={(e) => setAdults(Number(e.target.value))}
                    >
                      <option value={1}>1 Adult</option>
                      {maxAdultsAllowed >= 2 && <option value={2}>2 Adults</option>}
                    </select>
                  </div>
                  {maxChildrenAllowed > 0 && (
                    <div>
                      <label
                        htmlFor="guest-children"
                        style={{
                          display: 'block',
                          fontSize: '0.82rem',
                          letterSpacing: '0.04em',
                          textTransform: 'uppercase',
                          fontWeight: 600,
                          color: 'var(--text-main)',
                          marginBottom: '0.4rem'
                        }}
                      >
                        Children Under 15 (Max {maxChildrenAllowed})
                      </label>
                      <select
                        id="guest-children"
                        className="input-field"
                        value={effectiveChildren}
                        onChange={(e) => setChildrenCount(Number(e.target.value))}
                      >
                        <option value={0}>0 Children</option>
                        <option value={1}>1 Child</option>
                        <option value={2}>2 Children</option>
                      </select>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Pricing Preview Summary Bar */}
            {activeAccommodation && (
              <div
                style={{
                  backgroundColor: 'var(--bg-sandstone-light)',
                  padding: '1.25rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-color)',
                  marginBottom: '1.75rem',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '1rem'
                }}
              >
                <div>
                  <div style={{ fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)' }}>
                    Stay Tariff ({durationHours}h Stay • {slotMultiplier} Slot{slotMultiplier > 1 ? 's' : ''})
                  </div>
                  <div style={{ fontSize: '0.85rem', color: 'var(--color-primary)', marginTop: '0.2rem' }}>
                    {activeAccommodation.name}
                    {activeAccommodation.type === 'HALL'
                      ? ` • ${Math.max(1, validSelectedBedIds.length)} Bed(s)`
                      : ` • ${effectiveAdults} Adults${effectiveChildren > 0 ? `, ${effectiveChildren} Kids` : ''}`}
                    {' '}• Base ₹{estimatedBase.toLocaleString('en-IN')}
                    {gstConfig.enabled ? ` + GST (${gstConfig.percent}%) ₹${estimatedGst.toLocaleString('en-IN')}` : ''}
                  </div>
                  <div style={{ marginTop: '0.5rem', maxWidth: '340px' }}>
                    <PrasadamHighlight
                      unit={activeAccommodation}
                      mode="review"
                      bookedBedCount={
                        activeAccommodation.type === 'HALL'
                          ? Math.max(1, validSelectedBedIds.length)
                          : 1
                      }
                      compact
                    />
                  </div>
                  {isSaturday && (
                    <span
                      style={{
                        fontSize: '0.72rem',
                        color: '#92400E',
                        backgroundColor: '#FEF3C7',
                        padding: '0.15rem 0.45rem',
                        borderRadius: 'var(--radius-sm)',
                        display: 'inline-block',
                        marginTop: '0.35rem',
                        fontWeight: 600
                      }}
                    >
                      Saturday Rush Day — Standard Temple Tariff Preserved (₹{activeAccommodation.pricePerDay}/slot)
                    </span>
                  )}
                </div>
                <div style={{ fontFamily: 'Cinzel, Georgia, serif', fontSize: '1.75rem', fontWeight: 600, color: 'var(--color-primary)' }}>
                  ₹{estimatedTotal.toLocaleString('en-IN')}
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={
                loadingInitial ||
                Boolean(inventoryError) ||
                isRequestedUnitInactiveOrOffline ||
                isSelectionUnavailable ||
                availabilityState.loading
              }
              className="btn-primary"
              style={{
                width: '100%',
                padding: '1rem',
                fontSize: '0.92rem',
                letterSpacing: '0.1em',
                opacity:
                  loadingInitial ||
                  Boolean(inventoryError) ||
                  isRequestedUnitInactiveOrOffline ||
                  isSelectionUnavailable ||
                  availabilityState.loading
                    ? 0.55
                    : 1,
                cursor:
                  loadingInitial ||
                  Boolean(inventoryError) ||
                  isRequestedUnitInactiveOrOffline ||
                  isSelectionUnavailable ||
                  availabilityState.loading
                    ? 'not-allowed'
                    : 'pointer'
              }}
            >
              {loadingInitial
                ? 'Loading Room Inventory...'
                : inventoryError
                  ? 'Inventory Unavailable • Retry Above'
                  : isRequestedUnitInactiveOrOffline
                    ? `${activeAccommodation?.name || 'Room'} Currently Unavailable`
                    : availabilityState.loading
                      ? 'Checking Live Availability...'
                      : isSelectionUnavailable
                        ? 'Slot Unavailable • Choose Another Time'
                        : 'Review Stay & Terms →'}
            </button>
          </form>
        )}

        {/* ==================================================== */}
        {/* STEP 2: REVIEW SUMMARY & SANCTUARY POLICIES */}
        {/* ==================================================== */}
        {step === 2 && activeAccommodation && (
          <form onSubmit={handleCreateBooking}>
            <h2
              style={{
                fontFamily: 'Cormorant Garamond, serif',
                fontSize: '1.6rem',
                color: 'var(--color-primary)',
                marginTop: 0,
                marginBottom: '1.5rem'
              }}
            >
              Review Your Stay Details
            </h2>

            <div
              style={{
                backgroundColor: 'var(--bg-sandstone-light)',
                padding: '1.5rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-color)',
                marginBottom: '1.75rem'
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  marginBottom: '0.75rem',
                  fontSize: '0.92rem',
                  gap: '1rem',
                  flexWrap: 'wrap'
                }}
              >
                <span style={{ color: 'var(--text-muted)' }}>Accommodation:</span>
                <span style={{ fontWeight: 600, color: 'var(--color-primary)' }}>
                  {activeAccommodation.name}
                  {activeAccommodation.type === 'HALL' ? ` (${validSelectedBedIds.length} Bed(s))` : ''}
                </span>
              </div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  marginBottom: '0.75rem',
                  fontSize: '0.92rem',
                  gap: '1rem',
                  flexWrap: 'wrap'
                }}
              >
                <span style={{ color: 'var(--text-muted)' }}>Check-In → Check-Out:</span>
                <span style={{ fontWeight: 600 }}>{formattedBookingTimeSummary}</span>
              </div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  marginBottom: '0.75rem',
                  fontSize: '0.92rem',
                  gap: '1rem',
                  flexWrap: 'wrap'
                }}
              >
                <span style={{ color: 'var(--text-muted)' }}>Devotee Name &amp; Contact:</span>
                <span style={{ fontWeight: 600 }}>
                  {customerName} • +91 {phone.replace(/[^0-9]/g, '').slice(-10)}
                </span>
              </div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  marginBottom: '0.75rem',
                  fontSize: '0.92rem',
                  gap: '1rem',
                  flexWrap: 'wrap'
                }}
              >
                <span style={{ color: 'var(--text-muted)' }}>Guests Count:</span>
                <span style={{ fontWeight: 600 }}>
                  {effectiveAdults} Adult(s){effectiveChildren > 0 ? `, ${effectiveChildren} Child(ren)` : ''}
                </span>
              </div>
              <div style={{ marginBottom: '0.85rem' }}>
                <PrasadamHighlight
                  unit={activeAccommodation}
                  mode="review"
                  bookedBedCount={
                    activeAccommodation.type === 'HALL' ? Math.max(1, validSelectedBedIds.length) : 1
                  }
                  compact
                />
              </div>
              <div
                style={{
                  borderTop: '1px solid var(--border-color)',
                  paddingTop: '1rem',
                  marginTop: '1rem'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.45rem', fontSize: '0.9rem' }}>
                  <span style={{ color: 'var(--text-muted)' }}>
                    Room / Bed Tariff ({durationHours}h • ₹{activeAccommodation.pricePerDay}/12h):
                  </span>
                  <span style={{ fontWeight: 600 }}>₹{estimatedBase.toLocaleString('en-IN')}</span>
                </div>
                {gstConfig.enabled && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.65rem', fontSize: '0.9rem' }}>
                    <span style={{ color: 'var(--text-muted)' }}>GST ({gstConfig.percent}%):</span>
                    <span style={{ fontWeight: 600 }}>₹{estimatedGst.toLocaleString('en-IN')}</span>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.35rem' }}>
                  <span style={{ fontSize: '0.95rem', fontWeight: 600, color: 'var(--color-primary)' }}>
                    Server-Verified Payable Total (INR)
                  </span>
                  <span
                    style={{
                      fontFamily: 'Cinzel, Georgia, serif',
                      fontSize: '1.6rem',
                      fontWeight: 600,
                      color: 'var(--color-primary)'
                    }}
                  >
                    ₹{estimatedTotal.toLocaleString('en-IN')}
                  </span>
                </div>
              </div>
            </div>

            {/* Sanctuary Policies & Cancellation Alignment */}
            <div
              style={{
                backgroundColor: '#FFFBEB',
                padding: '1.25rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid #FDE68A',
                marginBottom: '1.75rem'
              }}
            >
              <h4 style={{ margin: '0 0 0.6rem', fontSize: '0.88rem', color: '#92400E', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Important Temple Sanctuary Terms
              </h4>
              <ul style={{ margin: '0 0 1rem', paddingLeft: '1.25rem', fontSize: '0.84rem', color: '#78350F', lineHeight: 1.6 }}>
                <li>A 15-minute temporary inventory hold is locked once you proceed to Razorpay Checkout.</li>
                <li>Valid original Government Photo ID (Aadhaar / Voter ID / Passport) is required at check-in.</li>
                <li>Payments remain awaiting owner review until the caretaker approves your check-in.</li>
                <li>Pre-confirmation stays may be cancelled with a refund review; once owner-confirmed, stays cannot be cancelled, transferred, or refunded.</li>
                <li>Alcohol, smoking, non-vegetarian food, and pets are strictly prohibited inside sanctuary grounds.</li>
              </ul>

              <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.65rem', cursor: 'pointer', fontSize: '0.88rem', color: '#78350F', fontWeight: 500 }}>
                <input
                  type="checkbox"
                  checked={termsAccepted}
                  onChange={(e) => setTermsAccepted(e.target.checked)}
                  style={{ marginTop: '0.2rem', cursor: 'pointer' }}
                />
                <span>
                  I accept the sanctuary stay rules, cancellation policy, and owner confirmation process.
                </span>
              </label>
            </div>

            <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => {
                  setErrorMessage(null);
                  setStep(1);
                }}
                style={{
                  flex: '1 1 180px',
                  padding: '0.9rem 1.25rem',
                  backgroundColor: 'transparent',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-main)',
                  borderRadius: 'var(--radius-sm)',
                  cursor: 'pointer',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  textTransform: 'uppercase',
                  letterSpacing: '0.08em'
                }}
              >
                ← Back &amp; Edit Details
              </button>
              <button
                type="submit"
                disabled={isSubmittingBooking || !termsAccepted}
                className="btn-primary"
                style={{
                  flex: '2 1 260px',
                  padding: '0.95rem 1.5rem',
                  fontSize: '0.9rem',
                  letterSpacing: '0.1em',
                  opacity: isSubmittingBooking || !termsAccepted ? 0.6 : 1,
                  cursor: isSubmittingBooking || !termsAccepted ? 'not-allowed' : 'pointer'
                }}
              >
                {isSubmittingBooking
                  ? 'Reserving Atomic Hold...'
                  : 'Lock Hold & Proceed to Razorpay →'}
              </button>
            </div>
          </form>
        )}

        {/* ==================================================== */}
        {/* STEP 3: RAZORPAY STANDARD CHECKOUT (TEST MODE) */}
        {/* ==================================================== */}
        {step === 3 && bookingResponse && (
          <div style={{ textAlign: 'center', padding: '1rem 0' }}>
            <div
              style={{
                display: 'inline-block',
                padding: '0.35rem 0.9rem',
                borderRadius: 'var(--radius-sm)',
                backgroundColor: '#EFF6FF',
                border: '1px solid #BFDBFE',
                color: '#1E40AF',
                fontSize: '0.75rem',
                fontWeight: 700,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                marginBottom: '1rem'
              }}
            >
              {checkoutMode === 'LIVE'
                ? 'Secure Razorpay Checkout • 15-Minute Hold Locked'
                : 'Razorpay Test Mode Active • 15-Minute Hold Locked'}
            </div>

            <h2
              style={{
                fontFamily: 'Cormorant Garamond, serif',
                fontSize: '1.85rem',
                color: 'var(--color-primary)',
                margin: '0 0 0.5rem'
              }}
            >
              Complete Payment to Secure Hold
            </h2>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.92rem', maxWidth: '540px', margin: '0 auto 1.5rem' }}>
              Your stay window is temporarily held under reference <strong>{bookingResponse.bookingId}</strong>. Complete checkout within the hold countdown below.
            </p>

            {/* Hold Expiry Countdown & Amount Card */}
            <div
              style={{
                backgroundColor: 'var(--bg-sandstone-light)',
                padding: '1.5rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-color)',
                maxWidth: '460px',
                margin: '0 auto 1.75rem',
                textAlign: 'left'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.75rem', fontSize: '0.9rem' }}>
                <span style={{ color: 'var(--text-muted)' }}>Booking Reference:</span>
                <span style={{ fontWeight: 700, fontFamily: 'monospace', color: 'var(--color-primary)' }}>
                  {bookingResponse.bookingId}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.75rem', fontSize: '0.9rem' }}>
                <span style={{ color: 'var(--text-muted)' }}>Hold Time Remaining:</span>
                <span
                  style={{
                    fontWeight: 700,
                    fontFamily: 'monospace',
                    color: holdRemainingSeconds !== null && holdRemainingSeconds <= 120 ? '#B91C1C' : '#15803D'
                  }}
                >
                  {holdRemainingSeconds !== null ? formatCountdown(holdRemainingSeconds) : '15:00'}
                </span>
              </div>
              <div
                style={{
                  borderTop: '1px solid var(--border-color)',
                  paddingTop: '0.75rem',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center'
                }}
              >
                <span style={{ fontWeight: 600, color: 'var(--color-primary)' }}>Payable Amount</span>
                <span
                  style={{
                    fontFamily: 'Cinzel, Georgia, serif',
                    fontSize: '1.65rem',
                    fontWeight: 600,
                    color: 'var(--color-primary)'
                  }}
                >
                  ₹{bookingResponse.totalAmount.toLocaleString('en-IN')}
                </span>
              </div>
            </div>

            <div style={{ maxWidth: '460px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <button
                type="button"
                onClick={handleRazorpayCheckout}
                disabled={isProcessingPayment || (holdRemainingSeconds !== null && holdRemainingSeconds <= 0)}
                aria-busy={isProcessingPayment}
                className="vdr-btn"
                style={{
                  width: '100%',
                  fontSize: '0.95rem',
                  letterSpacing: '0.06em'
                }}
              >
                {isProcessingPayment
                  ? 'Awaiting Razorpay Checkout...'
                  : `Pay Securely — ₹${bookingResponse.totalAmount.toLocaleString('en-IN')}`}
              </button>
              <p style={{ margin: '-0.35rem 0 0', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                UPI, Cards &amp; Netbanking via official Razorpay Checkout
              </p>

              <button
                type="button"
                onClick={handleReleaseHold}
                disabled={isProcessingPayment}
                style={{
                  width: '100%',
                  padding: '0.75rem',
                  backgroundColor: 'transparent',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-sm)',
                  color: 'var(--text-muted)',
                  fontSize: '0.82rem',
                  cursor: isProcessingPayment ? 'not-allowed' : 'pointer'
                }}
              >
                Release Hold &amp; Change Dates or Room
              </button>

              <p style={{ margin: '0.5rem 0 0', fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.65 }}>
                Need assistance? Call for directions:{' '}
                {PROPERTY_CONTACT_PHONES.map((ph, idx) => (
                  <React.Fragment key={ph.e164}>
                    {idx > 0 ? ' / ' : ''}
                    <a href={ph.telHref} style={{ color: 'var(--color-primary)', fontWeight: 600 }}>
                      {ph.display}
                    </a>
                  </React.Fragment>
                ))}{' '}
                •{' '}
                <a
                  href={getWhatsappUrl('Namaste, I need assistance completing my Venkata Durga Rooms booking.')}
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: 'var(--status-confirmed)', fontWeight: 600 }}
                >
                  WhatsApp ({PROPERTY_WHATSAPP_DISPLAY})
                </a>{' '}
                •{' '}
                <Link to="/status" style={{ color: 'var(--color-primary)', fontWeight: 600 }}>
                  check reservation status
                </Link>
                .
              </p>
            </div>
          </div>
        )}
      </div>
      </div>
      <SiteFooter activeFilters={{ checkInDate, checkInTime, durationHours, accommodationType: accommodationFilter }} />
    </div>
  );
};

export default Booking;
