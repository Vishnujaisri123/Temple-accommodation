import { Request, Response, NextFunction } from 'express';
import { securityLogger, getClientIp } from '../utils/securityLogger';

interface IpTrafficStats {
  notFoundTimestamps: number[];
  forbiddenTimestamps: number[];
  recentRequestTimestamps: number[];
  hasAlertedScanner?: boolean;
  hasAlertedIdor?: boolean;
  hasAlertedBurst?: boolean;
}

// In-memory sliding-window stores for traffic analysis
const ipTrafficMap = new Map<string, IpTrafficStats>();

// Configurable thresholds for anomaly detection
const SCANNER_404_THRESHOLD = 5; // 5 404s within 2 minutes indicates directory/endpoint scanning
const SCANNER_WINDOW_MS = 2 * 60 * 1000;

const IDOR_403_THRESHOLD = 3; // 3 403s within 5 minutes indicates IDOR/resource probing
const IDOR_WINDOW_MS = 5 * 60 * 1000;

const BURST_REQUEST_THRESHOLD = 60; // 60 requests within 10 seconds indicates scraping or bot burst
const BURST_WINDOW_MS = 10 * 1000;

// Periodic cleanup of stale IP tracking records every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [ip, stats] of ipTrafficMap.entries()) {
    stats.notFoundTimestamps = stats.notFoundTimestamps.filter(ts => now - ts < SCANNER_WINDOW_MS);
    stats.forbiddenTimestamps = stats.forbiddenTimestamps.filter(ts => now - ts < IDOR_WINDOW_MS);
    stats.recentRequestTimestamps = stats.recentRequestTimestamps.filter(ts => now - ts < BURST_WINDOW_MS);

    // Reset alert flags if window has cleared
    if (stats.notFoundTimestamps.length === 0) stats.hasAlertedScanner = false;
    if (stats.forbiddenTimestamps.length === 0) stats.hasAlertedIdor = false;
    if (stats.recentRequestTimestamps.length === 0) stats.hasAlertedBurst = false;

    if (
      stats.notFoundTimestamps.length === 0 &&
      stats.forbiddenTimestamps.length === 0 &&
      stats.recentRequestTimestamps.length === 0
    ) {
      ipTrafficMap.delete(ip);
    }
  }
}, 5 * 60 * 1000).unref();

export const securityAuditMiddleware = (req: Request, res: Response, next: NextFunction) => {
  const startTime = Date.now();
  const clientIp = getClientIp(req);

  let stats = ipTrafficMap.get(clientIp);
  if (!stats) {
    stats = {
      notFoundTimestamps: [],
      forbiddenTimestamps: [],
      recentRequestTimestamps: []
    };
    ipTrafficMap.set(clientIp, stats);
  }

  // 1. Check for Rapid Request Bursting
  const now = Date.now();
  stats.recentRequestTimestamps = stats.recentRequestTimestamps.filter(ts => now - ts < BURST_WINDOW_MS);
  stats.recentRequestTimestamps.push(now);

  if (stats.recentRequestTimestamps.length >= BURST_REQUEST_THRESHOLD && !stats.hasAlertedBurst) {
    stats.hasAlertedBurst = true;
    securityLogger.securityAlert('UNUSUAL_TRAFFIC_BURST', {
      ip: clientIp,
      userAgent: req.headers['user-agent'],
      path: req.originalUrl || req.path,
      method: req.method,
      details: {
        requestCountInWindow: stats.recentRequestTimestamps.length,
        windowSeconds: BURST_WINDOW_MS / 1000,
        message: 'High-frequency request surge detected from this IP address.'
      }
    });
  }

  // Intercept response completion to monitor status codes and errors
  res.on('finish', () => {
    const duration = Date.now() - startTime;
    const statusCode = res.statusCode;

    // A. Detect 404 Endpoint / Directory Scanning
    if (statusCode === 404) {
      stats!.notFoundTimestamps = stats!.notFoundTimestamps.filter(ts => Date.now() - ts < SCANNER_WINDOW_MS);
      stats!.notFoundTimestamps.push(Date.now());

      if (stats!.notFoundTimestamps.length >= SCANNER_404_THRESHOLD && !stats!.hasAlertedScanner) {
        stats!.hasAlertedScanner = true;
        securityLogger.securityAlert('ENDPOINT_SCANNING_DETECTED', {
          ip: clientIp,
          userAgent: req.headers['user-agent'],
          path: req.originalUrl || req.path,
          method: req.method,
          statusCode: 404,
          details: {
            consecutiveNotFoundCount: stats!.notFoundTimestamps.length,
            windowMinutes: SCANNER_WINDOW_MS / 60000,
            message: 'Suspected vulnerability scanner or endpoint probing activity detected.'
          }
        });
      }
    }

    // B. Detect Repeated 403 Forbidden / IDOR Attempts
    if (statusCode === 403) {
      stats!.forbiddenTimestamps = stats!.forbiddenTimestamps.filter(ts => Date.now() - ts < IDOR_WINDOW_MS);
      stats!.forbiddenTimestamps.push(Date.now());

      if (stats!.forbiddenTimestamps.length >= IDOR_403_THRESHOLD && !stats!.hasAlertedIdor) {
        stats!.hasAlertedIdor = true;
        securityLogger.securityAlert('IDOR_ACCESS_DENIED', {
          ip: clientIp,
          userAgent: req.headers['user-agent'],
          path: req.originalUrl || req.path,
          method: req.method,
          statusCode: 403,
          details: {
            forbiddenCount: stats!.forbiddenTimestamps.length,
            windowMinutes: IDOR_WINDOW_MS / 60000,
            message: 'Repeated unauthorized access/IDOR attempts detected against protected resources.'
          }
        });
      }
    }

    // C. Log 5xx Internal Server Errors
    if (statusCode >= 500) {
      securityLogger.error('API_SERVER_ERROR', {
        ip: clientIp,
        userAgent: req.headers['user-agent'],
        path: req.originalUrl || req.path,
        method: req.method,
        statusCode,
        details: { durationMs: duration }
      });
    }
  });

  next();
};

/**
 * Helper to inspect current IP anomaly metrics (useful in unit tests)
 */
export const getIpTrafficStats = (ip: string) => {
  return ipTrafficMap.get(ip);
};

/**
 * Helper to clear tracking store (for clean test isolation)
 */
export const clearIpTrafficStats = () => {
  ipTrafficMap.clear();
};
