import { useState, useEffect } from 'react';
import { API_BASE } from '../utils/api';
import {
  getDefaultMapUrl,
  PROPERTY_PHONE_DISPLAY,
  PROPERTY_PHONE_E164,
  PROPERTY_WHATSAPP_NUMBER
} from '../config/siteConfig';

export interface PublicPropertyInfo {
  propertyName: string;
  phoneDisplay: string;
  phoneTel: string;
  whatsappNumber: string;
  address: string;
  mapUrl: string;
}

const DEFAULT_INFO: PublicPropertyInfo = {
  propertyName: 'VDR — Venkata Durga Rooms',
  phoneDisplay: PROPERTY_PHONE_DISPLAY,
  phoneTel: PROPERTY_PHONE_E164,
  whatsappNumber: PROPERTY_WHATSAPP_NUMBER,
  address: 'Temple Car Street, Vadapalli, Dr. B.R. Ambedkar Konaseema District, Andhra Pradesh 533237',
  mapUrl: getDefaultMapUrl()
};

export const usePropertyInfo = (): PublicPropertyInfo => {
  const [info, setInfo] = useState<PublicPropertyInfo>(DEFAULT_INFO);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3000);

    fetch(`${API_BASE}/accommodations/public-settings`, { signal: controller.signal })
      .then(res => res.json())
      .then(data => {
        if (data?.success && data.data) {
          const d = data.data;
          const envMapUrl = import.meta.env.VITE_PROPERTY_MAP_URL;
          const resolvedMapUrl =
            envMapUrl && /^https?:\/\//i.test(envMapUrl)
              ? envMapUrl
              : d.locationLat && d.locationLng
              ? `https://maps.google.com/?q=${d.locationLat},${d.locationLng}`
              : d.mapUrl && /^https?:\/\//i.test(d.mapUrl)
              ? d.mapUrl
              : DEFAULT_INFO.mapUrl;

          const rawPhone = typeof d.phone === 'string' && d.phone.trim() ? d.phone.trim() : DEFAULT_INFO.phoneDisplay;
          const cleanDigits = rawPhone.replace(/\D/g, '');
          const phoneTel = cleanDigits.length >= 10 ? `+${cleanDigits.startsWith('91') ? cleanDigits : '91' + cleanDigits}` : DEFAULT_INFO.phoneTel;

          const rawWa = typeof d.whatsapp === 'string' && d.whatsapp.trim() ? d.whatsapp.replace(/\D/g, '') : DEFAULT_INFO.whatsappNumber;
          const whatsappNumber = rawWa.length >= 10 ? (rawWa.startsWith('91') ? rawWa : `91${rawWa}`) : DEFAULT_INFO.whatsappNumber;

          setInfo({
            propertyName: d.propertyName || DEFAULT_INFO.propertyName,
            phoneDisplay: rawPhone,
            phoneTel,
            whatsappNumber,
            address: d.address || DEFAULT_INFO.address,
            mapUrl: resolvedMapUrl
          });
        }
      })
      .catch(() => {
        // Silent fallback to DEFAULT_INFO
      })
      .finally(() => {
        window.clearTimeout(timer);
      });

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, []);

  return info;
};
