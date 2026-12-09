/**
 * Centralized public site & property configuration.
 * Reads canonical production origin from VITE_SITE_URL so switching from
 * the Vercel subdomain to a custom domain requires only an environment update.
 */
const DEFAULT_SITE_URL = 'https://temple-accommodation.vercel.app';
const DEFAULT_MAP_URL = 'https://maps.google.com/?q=Sri+Venkateswara+Swamy+Temple+Vadapalli+533237';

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

export const PROPERTY_PHONE_E164 = '+918555085539';
export const PROPERTY_PHONE_DISPLAY = '+91 85550 85539';
export const PROPERTY_WHATSAPP_NUMBER = '918555085539';
export const SITE_PHONE_TEL = PROPERTY_PHONE_E164;
export const SITE_PHONE_DISPLAY = PROPERTY_PHONE_DISPLAY;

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
