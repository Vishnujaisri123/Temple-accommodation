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
    'camera=(), microphone=(), geolocation=(), payment=(self "https://mercury.phonepe.com" "https://mercury-uat.phonepe.com")'
  );

  // 8. Content Security Policy (CSP)
  const cspDirectives = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: https:",
    "connect-src 'self' http://localhost:5000 http://127.0.0.1:5000 ws://localhost:5173 https://api.phonepe.com https://api-preprod.phonepe.com",
    "frame-src 'self' https://www.google.com https://maps.google.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    ...(isProduction ? ['upgrade-insecure-requests'] : [])
  ].join('; ');

  res.setHeader('Content-Security-Policy', cspDirectives);

  next();
};
