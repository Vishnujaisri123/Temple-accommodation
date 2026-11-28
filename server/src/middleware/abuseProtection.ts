import { Request, Response, NextFunction } from 'express';
import { securityLogger, getClientIp } from '../utils/securityLogger';

interface AbuseRecord {
  points: number;
  lastInfractionTime: number;
  quarantineUntil?: number;
  reasons: string[];
}

const abuseStore = new Map<string, AbuseRecord>();

// Default thresholds
const QUARANTINE_THRESHOLD_POINTS = 3;
const QUARANTINE_DURATION_MS = 15 * 60 * 1000; // 15 minutes temporary ban
const INFRACTION_EXPIRY_MS = 30 * 60 * 1000; // Infraction points expire after 30 minutes of good behavior

// Periodic cleanup of expired abuse records
setInterval(() => {
  const now = Date.now();
  for (const [ip, record] of abuseStore.entries()) {
    const isQuarantined = record.quarantineUntil && record.quarantineUntil > now;
    const isExpired = now - record.lastInfractionTime > INFRACTION_EXPIRY_MS;

    if (!isQuarantined && isExpired) {
      abuseStore.delete(ip);
    }
  }
}, 5 * 60 * 1000).unref();

/**
 * Records an abuse infraction against an IP address.
 * Accumulating 3+ infraction points triggers an immediate 15-minute temporary IP quarantine.
 */
export const recordAbuseInfraction = (
  ip: string,
  reason: string,
  points: number = 1,
  meta: Record<string, any> = {}
) => {
  const now = Date.now();
  let record = abuseStore.get(ip);

  if (!record) {
    record = {
      points: 0,
      lastInfractionTime: now,
      reasons: []
    };
    abuseStore.set(ip, record);
  }

  record.points += points;
  record.lastInfractionTime = now;
  record.reasons.push(`${new Date(now).toISOString()}: ${reason} (+${points} pts)`);

  // Cap tracked reasons length to 10
  if (record.reasons.length > 10) record.reasons.shift();

  // Check if threshold reached for quarantine
  if (record.points >= QUARANTINE_THRESHOLD_POINTS && (!record.quarantineUntil || record.quarantineUntil < now)) {
    record.quarantineUntil = now + QUARANTINE_DURATION_MS;

    securityLogger.securityAlert('UNUSUAL_TRAFFIC_BURST', {
      ip,
      details: {
        action: 'IP_QUARANTINED',
        totalPoints: record.points,
        quarantineMinutes: QUARANTINE_DURATION_MS / 60000,
        recentReasons: record.reasons,
        ...meta
      }
    });
  }
};

/**
 * Checks whether an IP address is currently quarantined.
 */
export const isIpQuarantined = (ip: string): boolean => {
  const record = abuseStore.get(ip);
  if (!record || !record.quarantineUntil) return false;
  return record.quarantineUntil > Date.now();
};

/**
 * Middleware that strictly intercepts and blocks quarantined IPs.
 * Placed early in the middleware pipeline to drop abusive traffic before processing.
 */
export const quarantineMiddleware = (req: Request, res: Response, next: NextFunction) => {
  const clientIp = getClientIp(req);

  if (isIpQuarantined(clientIp)) {
    const record = abuseStore.get(clientIp);
    const remainingSeconds = record?.quarantineUntil
      ? Math.max(1, Math.ceil((record.quarantineUntil - Date.now()) / 1000))
      : 60;

    res.setHeader('Retry-After', remainingSeconds);
    return res.status(403).json({
      success: false,
      message: 'Access temporarily blocked: Your IP address has been flagged for automated abuse, scraping, or suspicious request patterns. Please wait before retrying or contact temple administration.',
      retryAfterSeconds: remainingSeconds
    });
  }

  next();
};

/**
 * Testing & administrative helpers
 */
export const liftQuarantine = (ip: string) => {
  abuseStore.delete(ip);
};

export const clearAbuseStore = () => {
  abuseStore.clear();
};

export const getAbuseRecord = (ip: string) => {
  return abuseStore.get(ip);
};
