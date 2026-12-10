export interface PropertyPhoneConfig {
  display: string;
  e164: string;
  telHref: string;
  label: string;
}

export const DEFAULT_OWNER_EMAIL = 'vishnuketa999@gmail.com';
export const LEGACY_DEFAULT_OWNER_EMAIL = 'owner@vadapallitemple.com';

export const DEFAULT_PRODUCTION_ORIGIN = 'https://temple-accommodation.vercel.app';

export const PROPERTY_DISPLAY_NAME = 'Venkata Durga Rooms (VDR)';
export const PROPERTY_SHORT_NAME = 'VDR';
export const PROPERTY_ADDRESS =
  'Temple Car Street, 200m from Sri Venkateswara Swamy Temple, Vadapalli, Dr. B.R. Ambedkar Konaseema District, Andhra Pradesh 533237';

export const PROPERTY_CONTACT_PHONES: readonly PropertyPhoneConfig[] = [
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

export const PROPERTY_WHATSAPP = {
  display: '+91 72072 02844',
  digits: '917207202844',
  url: 'https://wa.me/917207202844'
};

export const SETTINGS_DEFAULT_PHONE_STRING = PROPERTY_CONTACT_PHONES.map(
  (p) => p.display
).join(', ');

export const resolveOwnerAlertEmail = (): string =>
  (process.env.ADMIN_EMAIL || DEFAULT_OWNER_EMAIL).toLowerCase().trim();

export const getProductionHttpsOrigin = (): string => {
  const candidates = [process.env.SITE_URL, process.env.FRONTEND_URL];
  for (const raw of candidates) {
    if (raw && /^https:\/\//i.test(raw.trim())) {
      return raw.trim().replace(/\/+$/, '');
    }
  }
  return DEFAULT_PRODUCTION_ORIGIN;
};
