import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const webRoot = path.resolve(__dirname, '..');
const distDir = path.join(webRoot, 'dist');
const ssrDir = path.join(webRoot, 'dist-ssr');
const ssrEntryPath = path.join(ssrDir, 'entry-server.js');

const DEFAULT_ORIGIN = 'https://temple-accommodation.vercel.app';

const resolveCanonicalOrigin = () => {
  const configured = process.env.VITE_SITE_URL;
  if (configured && /^https?:\/\//i.test(configured.trim())) {
    return configured.trim().replace(/\/+$/, '');
  }
  return DEFAULT_ORIGIN;
};

const escapeHtml = (value) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const injectSeoIntoHtml = (template, appHtml, seo, origin) => {
  const canonicalUrl = `${origin}${seo.canonicalPath}`;
  const robotsValue = seo.noindex ? 'noindex, nofollow' : 'index, follow';

  let out = template.replace(
    /<title>[\s\S]*?<\/title>/i,
    `<title>${escapeHtml(seo.title)}</title>`
  );

  out = out.replace(/<meta[^>]*name=["']description["'][^>]*>\s*/gi, '');
  out = out.replace(/<meta[^>]*name=["']robots["'][^>]*>\s*/gi, '');
  out = out.replace(/<meta[^>]*name=["']application-name["'][^>]*>\s*/gi, '');
  out = out.replace(/<meta[^>]*property=["']og:site_name["'][^>]*>\s*/gi, '');
  out = out.replace(/<link[^>]*rel=["']canonical["'][^>]*>\s*/gi, '');
  out = out.replace(/<script[^>]*id=["']ld-json-lodging["'][^>]*>[\s\S]*?<\/script>\s*/gi, '');

  const structuredDataScript = seo.structuredData
    ? `<script id="ld-json-lodging" type="application/ld+json">${JSON.stringify(
        seo.structuredData
      ).replace(/</g, '\\u003c')}</script>`
    : '';

  const headTags = [
    `<meta name="description" content="${escapeHtml(seo.description)}" />`,
    `<meta name="robots" content="${robotsValue}" />`,
    `<meta name="application-name" content="VDR — Venkata Durga Rooms" />`,
    `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`,
    `<meta property="og:site_name" content="VDR — Venkata Durga Rooms" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${escapeHtml(seo.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(seo.description)}" />`,
    `<meta property="og:url" content="${escapeHtml(canonicalUrl)}" />`,
    `<meta property="og:image" content="${escapeHtml(`${origin}/hero-bg.jpg`)}" />`,
    structuredDataScript
  ]
    .filter(Boolean)
    .join('\n    ');

  out = out.replace('</head>', `    ${headTags}\n  </head>`);
  out = out.replace('<div id="root"></div>', `<div id="root">${appHtml}</div>`);
  return out;
};

const runPrerender = async () => {
  const indexTemplatePath = path.join(distDir, 'index.html');
  if (!fs.existsSync(indexTemplatePath)) {
    throw new Error(`Missing built index.html at ${indexTemplatePath}`);
  }
  if (!fs.existsSync(ssrEntryPath)) {
    throw new Error(`Missing SSR entry bundle at ${ssrEntryPath}`);
  }

  const template = fs.readFileSync(indexTemplatePath, 'utf-8');
  const origin = resolveCanonicalOrigin();
  const forceNoindex =
    process.env.VERCEL_ENV === 'preview' || process.env.VITE_NOINDEX === 'true';

  const { render } = await import(pathToFileURL(ssrEntryPath).href);

  const routesToPrerender = [
    { url: '/', outputFile: 'index.html' },
    { url: '/rooms', outputFile: 'rooms.html' },
    { url: '/rooms/room-1', outputFile: 'rooms/room-1.html' },
    { url: '/rooms/room-2', outputFile: 'rooms/room-2.html' },
    { url: '/rooms/room-3', outputFile: 'rooms/room-3.html' },
    { url: '/rooms/hall', outputFile: 'rooms/hall.html' },
    { url: '/contact', outputFile: 'contact.html' }
  ];

  for (const route of routesToPrerender) {
    const { html, seo } = render(route.url, origin, forceNoindex);
    const renderedDocument = injectSeoIntoHtml(template, html, seo, origin);
    const outPath = path.join(distDir, route.outputFile);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, renderedDocument, 'utf-8');
    console.log(`[SSR Prerender] Wrote ${route.outputFile} (${seo.title})`);
  }

  // Generate robots.txt (disallowing crawlers completely on Vercel preview deployments)
  const robotsTxt = forceNoindex
    ? `User-agent: *\nDisallow: /\n`
    : [
        'User-agent: *',
        'Allow: /',
        'Disallow: /book',
        'Disallow: /status',
        'Disallow: /payment',
        'Disallow: /verify',
        'Disallow: /reset-password',
        'Disallow: /verify-email',
        'Disallow: /admin',
        'Disallow: /api/',
        '',
        `Sitemap: ${origin}/sitemap.xml`,
        ''
      ].join('\n');

  fs.writeFileSync(path.join(distDir, 'robots.txt'), robotsTxt, 'utf-8');

  // Generate sitemap.xml for indexable public pages
  const today = new Date().toISOString().slice(0, 10);
  const sitemapUrls = [
    { loc: `${origin}/`, changefreq: 'weekly', priority: '1.0' },
    { loc: `${origin}/rooms`, changefreq: 'weekly', priority: '0.9' },
    { loc: `${origin}/rooms/room-1`, changefreq: 'weekly', priority: '0.8' },
    { loc: `${origin}/rooms/room-2`, changefreq: 'weekly', priority: '0.8' },
    { loc: `${origin}/rooms/room-3`, changefreq: 'weekly', priority: '0.8' },
    { loc: `${origin}/rooms/hall`, changefreq: 'weekly', priority: '0.8' },
    { loc: `${origin}/contact`, changefreq: 'monthly', priority: '0.7' }
  ];

  const sitemapXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...sitemapUrls.map(
      (entry) =>
        `  <url>\n    <loc>${escapeHtml(entry.loc)}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${entry.changefreq}</changefreq>\n    <priority>${entry.priority}</priority>\n  </url>`
    ),
    '</urlset>',
    ''
  ].join('\n');

  fs.writeFileSync(path.join(distDir, 'sitemap.xml'), sitemapXml, 'utf-8');
  console.log(`[SEO] Wrote robots.txt and sitemap.xml for origin ${origin}`);

  // Clean up temporary SSR bundle artifacts
  fs.rmSync(ssrDir, { recursive: true, force: true });
};

runPrerender().catch((err) => {
  console.error('[SSR Prerender] Failed:', err);
  process.exit(1);
});
