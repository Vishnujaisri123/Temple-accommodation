import { Request, Response, NextFunction } from 'express';

export const httpsEnforcer = (req: Request, res: Response, next: NextFunction) => {
  const isProduction = process.env.NODE_ENV === 'production';

  // 1. Production HTTP -> HTTPS Redirection & HSTS
  if (isProduction) {
    const forwardedProto = req.headers['x-forwarded-proto'];
    const isHttp = forwardedProto === 'http' || (!req.secure && forwardedProto !== 'https');

    if (isHttp) {
      const host = req.headers.host || req.hostname;
      return res.redirect(301, `https://${host}${req.originalUrl || req.url}`);
    }

    // 2. HTTP Strict Transport Security (HSTS) - ONLY on HTTPS in Production!
    // Never send HSTS on localhost or development HTTP as it forces browsers to use https://localhost:5000
    res.setHeader(
      'Strict-Transport-Security',
      'max-age=63072000; includeSubDomains; preload'
    );
  }

  // 3. MIME Sniffing Defense
  res.setHeader('X-Content-Type-Options', 'nosniff');

  // 4. Clickjacking Defense
  res.setHeader('X-Frame-Options', 'DENY');

  // 5. Cross-Site Scripting (XSS) Filter in legacy browsers
  res.setHeader('X-XSS-Protection', '1; mode=block');

  // 6. Referrer Policy: Send full origin on HTTPS-to-HTTPS, redact on downgrade
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

  // 7. Permissions Policy: Restrict sensitive browser APIs
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), payment=(self "https://api.razorpay.com" "https://checkout.razorpay.com" "https://mercury.phonepe.com" "https://mercury-uat.phonepe.com")'
  );

  // 8. Content Security Policy (CSP) compatible with Razorpay Checkout, Google Maps, Fonts & WebGL
  const backendOrigin = process.env.BACKEND_URL || '';
  const cspDirectives = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://checkout.razorpay.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https:",
    `connect-src 'self' ${backendOrigin} https://api.razorpay.com https://checkout.razorpay.com https://lumberjack.razorpay.com https://api.phonepe.com https://api-preprod.phonepe.com ${
      isProduction ? '' : 'http://localhost:5000 http://127.0.0.1:5000 ws://localhost:5173'
    }`.trim().replace(/\s+/g, ' '),
    "frame-src 'self' https://api.razorpay.com https://checkout.razorpay.com https://www.google.com https://maps.google.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://api.razorpay.com https://checkout.razorpay.com",
    ...(isProduction ? ['upgrade-insecure-requests'] : [])
  ].join('; ');

  res.setHeader('Content-Security-Policy', cspDirectives);

  next();
};

/**
 * Prevents caching of private, authenticated, or transactional API responses.
 */
export const noCachePrivateMiddleware = (_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  next();
};
