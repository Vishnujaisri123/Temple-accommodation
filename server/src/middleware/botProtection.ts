import { Request, Response, NextFunction } from 'express';
import { securityLogger, getClientIp } from '../utils/securityLogger';
import { recordAbuseInfraction } from './abuseProtection';

// Known bot, automated scraper, and vulnerability scanning user-agent signatures
const KNOWN_BOT_USER_AGENTS = [
  /python-requests/i,
  /python-urllib/i,
  /scrapy/i,
  /aiohttp/i,
  /httpx/i,
  /httpclient/i,
  /curl\//i,
  /wget\//i,
  /headlesschrome/i,
  /phantomjs/i,
  /selenium/i,
  /puppeteer/i,
  /playwright/i,
  /sqlmap/i,
  /nikto/i,
  /gobuster/i,
  /dirbuster/i,
  /masscan/i,
  /zgrab/i
];

/**
 * Middleware that inspects incoming requests for bot signatures,
 * automated scraping libraries, and headless tools.
 */
export const botProtectionMiddleware = (req: Request, res: Response, next: NextFunction) => {
  const isTest = process.env.NODE_ENV === 'test';
  const clientIp = getClientIp(req);
  const userAgent = (req.headers['user-agent'] || '').trim();

  // 1. Allow legitimate payment gateway callbacks (e.g. PhonePe webhook)
  if (req.path.includes('/api/payments/callback')) {
    return next();
  }

  // 2. Allow administrative API keys / Bearer tokens for authorized programmatic access
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    return next();
  }

  // 3. Check for empty or missing User-Agent on mutating endpoints (POST, PATCH, PUT, DELETE)
  // Legitimate modern web browsers always supply a valid User-Agent header.
  const isMutatingMethod = ['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method.toUpperCase());
  if (isMutatingMethod && (!userAgent || userAgent.length < 4)) {
    recordAbuseInfraction(clientIp, 'Missing or malformed user-agent header on mutating request', 1);

    securityLogger.warn('SECURITY_CONFIG_WARNING', {
      ip: clientIp,
      path: req.originalUrl || req.path,
      method: req.method,
      statusCode: 403,
      details: { message: 'Blocked request with missing or suspicious User-Agent header' }
    });

    return res.status(403).json({
      success: false,
      message: 'Access denied: Legitimate browser user agent header is required.'
    });
  }

  // 4. Match against known malicious scrapers and scanner tools
  // (In test environments, skip unless explicitly testing bot protection)
  const isBypassedInTest = isTest && req.headers['x-allow-test-bot'] === 'true';

  if (!isBypassedInTest && userAgent) {
    const isBotMatch = KNOWN_BOT_USER_AGENTS.some(regex => regex.test(userAgent));

    if (isBotMatch) {
      recordAbuseInfraction(clientIp, `Automated bot / scraper detected: ${userAgent}`, 3);

      securityLogger.securityAlert('UNUSUAL_TRAFFIC_BURST', {
        ip: clientIp,
        userAgent,
        path: req.originalUrl || req.path,
        method: req.method,
        statusCode: 403,
        details: { message: 'Blocked automated scraper or bot tool user-agent' }
      });

      return res.status(403).json({
        success: false,
        message: 'Access denied: Automated scripts, web scrapers, and bot tools are not permitted to access this service.'
      });
    }
  }

  next();
};

/**
 * Honeypot Form Middleware:
 * Inspects request bodies for invisible honeypot fields ('website_hp', 'company_hp', 'fax_number_hp').
 * Legitimate human devotees never fill these fields because they are hidden via CSS.
 * Automated bots that scrape HTML and blindly fill inputs are immediately detected and banned.
 */
export const honeypotMiddleware = (req: Request, res: Response, next: NextFunction) => {
  const clientIp = getClientIp(req);
  const body = req.body;

  if (body && typeof body === 'object') {
    const honeypotValues = [
      body.website_hp,
      body.company_hp,
      body.fax_number_hp
    ];

    const hasHoneypotFilled = honeypotValues.some(
      val => val !== undefined && val !== null && String(val).trim().length > 0
    );

    if (hasHoneypotFilled) {
      // Immediate 3-point infraction (triggers instant quarantine)
      recordAbuseInfraction(clientIp, 'Invisible honeypot field was filled by automated script', 3);

      securityLogger.securityAlert('UNUSUAL_TRAFFIC_BURST', {
        ip: clientIp,
        userAgent: req.headers['user-agent'],
        path: req.originalUrl || req.path,
        method: req.method,
        statusCode: 400,
        details: { message: 'Honeypot trap triggered by automated bot submission' }
      });

      return res.status(400).json({
        success: false,
        message: 'Bot submission detected. Request rejected.'
      });
    }
  }

  next();
};
