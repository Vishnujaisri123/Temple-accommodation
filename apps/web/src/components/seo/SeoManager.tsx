import React, { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { getCanonicalOrigin, isPreviewEnvironment } from '../../config/siteConfig';
import { getSeoMetadataForPath, SITE_NAME_BRAND } from '../../seo/routeMeta';

const upsertMeta = (name: string, content: string, attr: 'name' | 'property' = 'name') => {
  let el = document.querySelector(`meta[${attr}="${name}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, name);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
};

const upsertCanonical = (href: string) => {
  let el = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
};

const upsertJsonLd = (data?: Record<string, unknown>[]) => {
  const existing = document.getElementById('vadapalli-structured-data');
  if (!data || data.length === 0) {
    existing?.remove();
    return;
  }
  let script = existing as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = 'vadapalli-structured-data';
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(data.length === 1 ? data[0] : data);
};

export const SeoManager: React.FC = () => {
  const location = useLocation();

  useEffect(() => {
    const origin = getCanonicalOrigin();
    const forceNoindex = isPreviewEnvironment();
    const meta = getSeoMetadataForPath(location.pathname, origin, forceNoindex);

    document.title = meta.title;
    upsertMeta('description', meta.description);
    upsertMeta('robots', meta.noindex ? 'noindex, nofollow' : 'index, follow');
    upsertMeta('application-name', SITE_NAME_BRAND);
    upsertMeta('og:site_name', SITE_NAME_BRAND, 'property');
    upsertMeta('og:title', meta.title, 'property');
    upsertMeta('og:description', meta.description, 'property');
    upsertMeta('og:url', `${origin}${meta.canonicalPath}`, 'property');
    upsertCanonical(`${origin}${meta.canonicalPath}`);
    upsertJsonLd(meta.noindex ? undefined : meta.structuredData);
  }, [location.pathname]);

  return null;
};
