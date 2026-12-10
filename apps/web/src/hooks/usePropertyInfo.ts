import { useState, useEffect } from 'react';
import { API_BASE } from '../utils/api';
import {
  getDefaultMapUrl,
  normalizeWhatsappDigits,
  parseContactPhones,
  PROPERTY_CONTACT_PHONES,
  PROPERTY_PHONE_DISPLAY,
  PROPERTY_PHONE_E164,
  PROPERTY_WHATSAPP_DISPLAY,
  PROPERTY_WHATSAPP_NUMBER,
  type ContactPhone
} from '../config/siteConfig';

export interface PublicPropertyInfo {
  propertyName: string;
  phoneDisplay: string;
  phoneTel: string;
  phones: ContactPhone[];
  whatsappNumber: string;
  whatsappDisplay: string;
  address: string;
  mapUrl: string;
}

const DEFAULT_INFO: PublicPropertyInfo = {
  propertyName: 'VDR — Venkata Durga Rooms',
  phoneDisplay: PROPERTY_PHONE_DISPLAY,
  phoneTel: PROPERTY_PHONE_E164,
  phones: [...PROPERTY_CONTACT_PHONES],
  whatsappNumber: PROPERTY_WHATSAPP_NUMBER,
  whatsappDisplay: PROPERTY_WHATSAPP_DISPLAY,
  address: 'Temple Car Street, 200m from Sri Venkateswara Swamy Temple, Vadapalli, Dr. B.R. Ambedkar Konaseema District, Andhra Pradesh 533237',
  mapUrl: getDefaultMapUrl()
};

export const usePropertyInfo = (): PublicPropertyInfo => {
  const [info, setInfo] = useState<PublicPropertyInfo>(DEFAULT_INFO);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3000);

    fetch(`${API_BASE}/accommodations/public-settings`, { signal: controller.signal })
      .then((res) => res.json())
      .then((data) => {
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

          const phones = parseContactPhones(typeof d.phone === 'string' ? d.phone : undefined);
          const whatsappNumber = normalizeWhatsappDigits(
            typeof d.whatsapp === 'string' ? d.whatsapp : undefined
          );
          const wa10 = whatsappNumber.slice(-10);
          const whatsappDisplay = `+91 ${wa10.slice(0, 5)} ${wa10.slice(5)}`;

          setInfo({
            propertyName: d.propertyName || DEFAULT_INFO.propertyName,
            phoneDisplay: phones[0].display,
            phoneTel: phones[0].e164,
            phones,
            whatsappNumber,
            whatsappDisplay,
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
