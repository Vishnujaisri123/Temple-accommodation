import { Request, Response, NextFunction } from 'express';
import { securityLogger, getClientIp } from '../utils/securityLogger';
import { recordAbuseInfraction } from './abuseProtection';
import { checkOwnerSession } from './ownershipMiddleware';

interface ScrapingTracker {
  uniqueQueriedIds: Set<string>;
  windowStart: number;
}

const scrapingStore = new Map<string, ScrapingTracker>();
const SCRAPING_WINDOW_MS = 60 * 1000; // 1 minute
const MAX_UNIQUE_IDS_PER_MINUTE = 8; // Max 8 different booking IDs per minute for unauthenticated callers

// Periodic cleanup of stale scrapers every 2 minutes
setInterval(() => {
  const now = Date.now();
  for (const [ip, tracker] of scrapingStore.entries()) {
    if (now - tracker.windowStart > SCRAPING_WINDOW_MS) {
      scrapingStore.delete(ip);
    }
  }
}, 2 * 60 * 1000).unref();

export const antiScrapingMiddleware = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const clientIp = getClientIp(req);
    const queriedId = (req.params.bookingId || req.query.bookingId || req.query.id)?.toString().trim();

    if (!queriedId) {
      return next();
    }

    // Authenticated temple owners are exempt from scraping limits (e.g. searching through dashboard)
    const owner = await checkOwnerSession(req);
    if (owner) {
      return next();
    }

    const now = Date.now();
    let tracker = scrapingStore.get(clientIp);

    if (!tracker || now - tracker.windowStart > SCRAPING_WINDOW_MS) {
      tracker = {
        uniqueQueriedIds: new Set(),
        windowStart: now
      };
      scrapingStore.set(clientIp, tracker);
    }

    tracker.uniqueQueriedIds.add(queriedId.toUpperCase());

    if (tracker.uniqueQueriedIds.size > MAX_UNIQUE_IDS_PER_MINUTE) {
      recordAbuseInfraction(clientIp, 'Sequential booking ID scraping detected', 2);

      securityLogger.securityAlert('ENDPOINT_SCANNING_DETECTED', {
        ip: clientIp,
        userAgent: req.headers['user-agent'],
        path: req.originalUrl || req.path,
        method: req.method,
        statusCode: 429,
        details: {
          uniqueIdsCount: tracker.uniqueQueriedIds.size,
          windowSeconds: SCRAPING_WINDOW_MS / 1000,
          message: 'Automated script enumerating multiple devotee booking IDs detected.'
        }
      });

      return res.status(429).json({
        success: false,
        message: 'Automated data scraping query limit reached. Please slow down.'
      });
    }

    next();
  } catch {
    next();
  }
};

/**
 * Helper to clear scraping tracker store (useful for clean unit testing)
 */
export const clearScrapingStore = () => {
  scrapingStore.clear();
};
