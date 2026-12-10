/**
 * Centralized public site & property configuration.
 * Reads canonical production origin from VITE_SITE_URL so switching from
 * the Vercel subdomain to a custom domain requires only an environment update.
 */
const DEFAULT_SITE_URL = 'https://temple-accommodation.vercel.app';
const DEFAULT_MAP_URL = 'https://maps.google.com/?q=Sri+Venkateswara+Swamy+Temple+Vadapalli+533237';

export interface ContactPhone {
  display: string;
  e164: string;
  telHref: string;
  label: string;
}

export const PROPERTY_CONTACT_PHONES: readonly ContactPhone[] = [
  {
    display: '+91 99517 83995',
    e164: '+919951783995',
    telHref: 'tel:+919951783995',
    label: 'Primary Desk'
  },
  {
    display: '+91 83319 23995',
    e164: '+918331923995',
    telHref: 'tel:+918331923995',
    label: 'Alternate Desk'
  }
];

export const PROPERTY_WHATSAPP_NUMBER = '917207202844';
export const PROPERTY_WHATSAPP_DISPLAY = '+91 72072 02844';

export const getWhatsappUrl = (
  message: string = 'Namaste, I would like to inquire about Venkata Durga Rooms (VDR), Vadapalli.'
): string => `https://wa.me/${PROPERTY_WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;

export const PROPERTY_PHONE_E164 = PROPERTY_CONTACT_PHONES[0].e164;
export const PROPERTY_PHONE_DISPLAY = PROPERTY_CONTACT_PHONES[0].display;
export const SITE_PHONE_TEL = PROPERTY_PHONE_E164;
export const SITE_PHONE_DISPLAY = PROPERTY_CONTACT_PHONES.map((p) => p.display).join(' / ');

export const parseContactPhones = (rawPhone?: string): ContactPhone[] => {
  if (!rawPhone || rawPhone.includes('8555085539') || rawPhone.includes('85550 85539')) {
    return [...PROPERTY_CONTACT_PHONES];
  }
  const parts = rawPhone
    .split(/[,/|]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const parsed: ContactPhone[] = [];
  for (let i = 0; i < parts.length; i++) {
    const digits = parts[i].replace(/\D/g, '');
    if (digits.length >= 10) {
      const normalized = digits.startsWith('91') ? digits : `91${digits}`;
      const local10 = normalized.slice(-10);
      const display = `+91 ${local10.slice(0, 5)} ${local10.slice(5)}`;
      const e164 = `+${normalized}`;
      parsed.push({
        display,
        e164,
        telHref: `tel:${e164}`,
        label: i === 0 ? 'Primary Desk' : 'Alternate Desk'
      });
    }
  }
  return parsed.length > 0 ? parsed : [...PROPERTY_CONTACT_PHONES];
};

export const normalizeWhatsappDigits = (rawWa?: string): string => {
  if (!rawWa || rawWa.includes('8555085539') || rawWa.includes('85550 85539')) {
    return PROPERTY_WHATSAPP_NUMBER;
  }
  const digits = rawWa.replace(/\D/g, '');
  if (digits.length < 10) return PROPERTY_WHATSAPP_NUMBER;
  return digits.startsWith('91') ? digits : `91${digits}`;
};

export const getCanonicalOrigin = (): string => {
  const configured = import.meta.env.VITE_SITE_URL;
  if (configured && /^https?:\/\//i.test(configured.trim())) {
    return configured.trim().replace(/\/+$/, '');
  }
  return DEFAULT_SITE_URL;
};

export const getDefaultMapUrl = (): string => {
  const configured = import.meta.env.VITE_PROPERTY_MAP_URL;
  if (configured && /^https?:\/\//i.test(configured.trim())) {
    return configured.trim();
  }
  return DEFAULT_MAP_URL;
};

/**
 * Determines whether the current runtime environment is a non-production
 * preview or staging host that must carry noindex, nofollow directives.
 */
export const isPreviewEnvironment = (): boolean => {
  if (import.meta.env.VITE_NOINDEX === 'true') {
    return true;
  }
  if (typeof window === 'undefined') {
    return false;
  }
  const host = window.location.hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1') {
    return false;
  }
  try {
    const canonicalHost = new URL(getCanonicalOrigin()).hostname.toLowerCase();
    return host !== canonicalHost;
  } catch {
    return false;
  }
};
