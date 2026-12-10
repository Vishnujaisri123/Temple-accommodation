import { Request, Response, NextFunction } from 'express';
import { securityLogger } from '../utils/securityLogger';

interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
  message: string;
}

interface ClientRecord {
  timestamps: number[];
}

export const createRateLimiter = (config: RateLimitConfig) => {
  const store = new Map<string, ClientRecord>();

  // Periodically sweep expired entries every 5 minutes to prevent memory leaks
  setInterval(() => {
    const now = Date.now();
    for (const [key, record] of store.entries()) {
      record.timestamps = record.timestamps.filter(ts => now - ts < config.windowMs);
      if (record.timestamps.length === 0) {
        store.delete(key);
      }
    }
  }, 5 * 60 * 1000).unref();

  return (req: Request, res: Response, next: NextFunction) => {
    const clientIp = (
      (req.headers['x-forwarded-for'] as string)?.split(',')[0] ||
      req.socket.remoteAddress ||
      'unknown-client'
    ).trim();

    const now = Date.now();
    let record = store.get(clientIp);

    if (!record) {
      record = { timestamps: [] };
      store.set(clientIp, record);
    }

    // Filter out timestamps outside the sliding window
    record.timestamps = record.timestamps.filter(ts => now - ts < config.windowMs);

    const remaining = Math.max(0, config.maxRequests - record.timestamps.length);
    const oldestTimestamp = record.timestamps[0] || now;
    const resetTimeSeconds = Math.ceil((oldestTimestamp + config.windowMs - now) / 1000);

    res.setHeader('RateLimit-Limit', config.maxRequests);
    res.setHeader('RateLimit-Remaining', Math.max(0, remaining - 1));
    res.setHeader('RateLimit-Reset', Math.max(1, resetTimeSeconds));

    if (record.timestamps.length >= config.maxRequests) {
      res.setHeader('Retry-After', Math.max(1, resetTimeSeconds));

      securityLogger.warn('RATE_LIMIT_EXCEEDED', {
        ip: clientIp,
        userAgent: req.headers['user-agent'],
        path: req.originalUrl || req.path,
        method: req.method,
        statusCode: 429,
        details: {
          limit: config.maxRequests,
          windowSeconds: config.windowMs / 1000,
          retryAfterSeconds: Math.max(1, resetTimeSeconds)
        }
      });

      return res.status(429).json({
        success: false,
        message: config.message,
        retryAfterSeconds: Math.max(1, resetTimeSeconds)
      });
    }

    record.timestamps.push(now);
    next();
  };
};

/**
 * 1. Login Rate Limiter: Max 5 attempts per 15 minutes per IP.
 * Defends against automated brute-force attacks and credential stuffing.
 */
export const loginRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  maxRequests: 5,
  message: 'Too many login attempts from this IP address. Access temporarily blocked for 15 minutes to prevent unauthorized access.'
});

/**
 * 2. Password Reset Rate Limiter: Max 3 requests per 1 hour per IP.
 * Prevents spamming reset tokens or email inbox flooding.
 */
export const passwordResetRateLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000, // 1 hour
  maxRequests: 3,
  message: 'Too many password reset requests. Please wait an hour before requesting another reset link.'
});

/**
 * 3. Email Verification Rate Limiter: Max 5 requests per 15 minutes per IP.
 */
export const emailVerificationRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  maxRequests: 5,
  message: 'Too many verification attempts. Please wait 15 minutes before trying again.'
});

/**
 * 4. General API Rate Limiter: Max 100 requests per minute per IP.
 * Defends against automated DoS and rapid unauthenticated scraping.
 */
export const generalApiRateLimiter = createRateLimiter({
  windowMs: 60 * 1000, // 1 minute
  maxRequests: 100,
  message: 'Too many requests from this IP address. Please slow down.'
});

/**
 * 5. Account Creation Rate Limiter: Max 3 registration attempts per hour per IP.
 * Defends against automated bot creation of administrative accounts.
 */
export const accountCreationRateLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000, // 1 hour
  maxRequests: 3,
  message: 'Too many account creation attempts from this IP address. Please wait an hour before trying again.'
});

/**
 * 6. AI Generation Rate Limiter: Max 5 AI requests per minute per IP.
 * Prevents LLM/AI token exhaustion, spamming, and automated prompt abuse.
 */
export const aiGenerationRateLimiter = createRateLimiter({
  windowMs: 60 * 1000, // 1 minute
  maxRequests: 5,
  message: 'AI generation request limit reached. Please wait a minute before requesting more assistance.'
});

/**
 * 7. Booking Creation Rate Limiter: Max 5 reservations per 15 minutes per IP.
 * Defends against automated reservation hoarding and inventory lockup attacks.
 */
export const bookingCreationRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  maxRequests: 5,
  message: 'Too many booking reservations attempted from this IP. Please wait 15 minutes before creating another reservation.'
});

/**
 * 8. Scraping Protection Rate Limiter: Max 30 lookups per minute per IP.
 * Defends against automated scrapers enumerating dates, times, prices, and devotee records.
 */
export const scrapingProtectionRateLimiter = createRateLimiter({
  windowMs: 60 * 1000, // 1 minute
  maxRequests: 30,
  message: 'Automated data scraping query limit reached. Please slow down.'
});

/**
 * 9. Payment Initiation Rate Limiter: Max 10 attempts per 15 minutes per IP.
 * Defends against gateway spam and checkout session exhaustion.
 */
export const paymentInitiationRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  maxRequests: 10,
  message: 'Too many payment requests from this IP address. Please wait before attempting again.'
});

/**
 * 10. Status Lookup Rate Limiter: Max 15 attempts per 5 minutes per IP.
 * Protects reservation lookup endpoints against booking ID and phone enumeration.
 */
export const statusLookupRateLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000, // 5 minutes
  maxRequests: 15,
  message: 'Too many reservation status lookups from this IP address. Please wait 5 minutes before trying again.'
});

/**
 * 11. QR Verification Rate Limiter: Max 30 verification checks per 5 minutes per IP.
 * Defends public verification endpoint against automated scraping or token brute-forcing.
 */
export const qrVerificationRateLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  maxRequests: 30,
  message: 'Too many verification requests from this IP address. Please wait a few minutes before scanning again.'
});

/**
 * 12. Booking PDF Download Rate Limiter: Max 20 downloads per 5 minutes per IP.
 */
export const pdfDownloadRateLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  maxRequests: 20,
  message: 'Too many PDF download requests from this IP address. Please wait a few minutes and try again.'
});


