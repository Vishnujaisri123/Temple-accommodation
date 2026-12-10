import { Request } from 'express';

export type SecurityEventType =
  | 'AUTH_LOGIN_SUCCESS'
  | 'AUTH_LOGIN_FAILED'
  | 'AUTH_ACCOUNT_LOCKED'
  | 'AUTH_PASSWORD_RESET_REQUESTED'
  | 'AUTH_PASSWORD_RESET_SUCCESS'
  | 'AUTH_EMAIL_VERIFIED'
  | 'AUTH_LOGOUT'
  | 'IDOR_ACCESS_DENIED'
  | 'RATE_LIMIT_EXCEEDED'
  | 'ENDPOINT_SCANNING_DETECTED'
  | 'UNUSUAL_TRAFFIC_BURST'
  | 'API_CLIENT_ERROR'
  | 'API_SERVER_ERROR'
  | 'SECURITY_CONFIG_WARNING'
  | 'PAYMENT_INITIATED'
  | 'PAYMENT_SUCCESS_VERIFIED'
  | 'PAYMENT_WEBHOOK_RECEIVED'
  | 'PAYMENT_WEBHOOK_SIGNATURE_INVALID'
  | 'PAYMENT_AMOUNT_MISMATCH'
  | 'PAYMENT_CURRENCY_MISMATCH'
  | 'PAYMENT_MERCHANT_ID_MISMATCH'
  | 'PAYMENT_DUPLICATE_WEBHOOK_REPLAY'
  | 'PAYMENT_UNEXPECTED_TRANSACTION_ID'
  | 'PAYMENT_STATUS_API_VERIFICATION_FAILED'
  | 'PAYMENT_CHECKOUT_URL_UNTRUSTED'
  | 'PAYMENT_FAILED'
  | 'PAYMENT_HOLD_EXPIRED'
  | 'PAYMENT_LATE_CONFLICT_RECONCILIATION'
  | 'PAYMENT_SETTINGS_CHANGED'
  | 'PAYMENT_SETTINGS_UNAUTHORIZED_ATTEMPT'
  | 'AUTH_MFA_ENABLED'
  | 'AUTH_MFA_DISABLED'
  | 'AUTH_MFA_FAILED'
  | 'OWNER_ROOM_PHOTO_UPLOADED'
  | 'OWNER_ROOM_UPDATED';

export interface SecurityEventMetadata {
  ip?: string;
  userAgent?: string;
  path?: string;
  method?: string;
  statusCode?: number;
  username?: string;
  bookingId?: string;
  details?: Record<string, any> | string;
  error?: string;
}

/**
 * Redacts sensitive fields from objects so secrets, passwords,
 * tokens, and PII are never leaked into server logs or SIEM tools.
 */
export const sanitizeForLogging = (obj: any): any => {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj !== 'object') return obj;

  if (Array.isArray(obj)) {
    return obj.map(sanitizeForLogging);
  }

  const sensitiveSecretKeys = [
    'password',
    'passwordhash',
    'token',
    'jwt_secret',
    'salt',
    'secret',
    'authorization',
    'cookie',
    'auth_token',
    'phonepe_salt_key',
    'saltkey',
    'razorpay_key_secret',
    'razorpay_webhook_secret',
    'x-razorpay-signature',
    'razorpay_signature',
    'x-verify',
    'checksum',
    'creditcard',
    'cvv',
    'utrreference',
    'mfasecret',
    'mfabackupcodes',
    'totpcode'
  ];

  const sensitivePiiKeys = [
    'customername',
    'phone',
    'mobile',
    'mobilenumber',
    'address',
    'email',
    'guestname'
  ];

  const sanitized: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    const lowerKey = key.toLowerCase();
    if (sensitiveSecretKeys.some(s => lowerKey.includes(s))) {
      sanitized[key] = '[REDACTED_SECRET]';
    } else if (sensitivePiiKeys.some(p => lowerKey === p || lowerKey.includes(p))) {
      sanitized[key] = '[REDACTED_PII]';
    } else if (typeof value === 'object' && value !== null) {
      sanitized[key] = sanitizeForLogging(value);
    } else {
      sanitized[key] = value;
    }
  }

  return sanitized;
};

/**
 * Helper to safely extract client IP considering reverse proxy headers.
 */
export const getClientIp = (req: Request): string => {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string') {
    return forwarded.split(',')[0].trim();
  }
  if (Array.isArray(forwarded) && forwarded.length > 0) {
    return forwarded[0].trim();
  }
  return req.socket?.remoteAddress || req.ip || 'unknown-ip';
};

class SecurityLogger {
  private isProduction = process.env.NODE_ENV === 'production';

  private emit(
    level: 'INFO' | 'WARN' | 'SECURITY_ALERT' | 'ERROR',
    eventType: SecurityEventType,
    meta: SecurityEventMetadata
  ) {
    const logPayload = {
      timestamp: new Date().toISOString(),
      level,
      eventType,
      ip: meta.ip || 'system',
      userAgent: meta.userAgent || 'system',
      path: meta.path,
      method: meta.method,
      statusCode: meta.statusCode,
      username: meta.username,
      bookingId: meta.bookingId,
      details: sanitizeForLogging(meta.details),
      error: meta.error
    };

    // In production: Output machine-readable structured JSON for SIEM ingestion (CloudWatch/Datadog/ELK)
    if (this.isProduction) {
      const jsonLine = JSON.stringify(logPayload);
      if (level === 'ERROR' || level === 'SECURITY_ALERT') {
        console.error(jsonLine);
      } else if (level === 'WARN') {
        console.warn(jsonLine);
      } else {
        console.log(jsonLine);
      }
      return;
    }

    // In development/test: Output colored human-friendly log
    const icons: Record<string, string> = {
      INFO: 'ℹ️',
      WARN: '⚠️',
      SECURITY_ALERT: '🚨 [SECURITY ALERT]',
      ERROR: '❌'
    };

    const icon = icons[level] || '🔒';
    const tag = `[${logPayload.timestamp}] ${icon} [${eventType}]`;
    const detailsStr = meta.details ? ` | details: ${JSON.stringify(sanitizeForLogging(meta.details))}` : '';
    const ipStr = meta.ip ? ` | ip: ${meta.ip}` : '';
    const pathStr = meta.path ? ` | ${meta.method || ''} ${meta.path}` : '';
    const userStr = meta.username ? ` | user: ${meta.username}` : '';
    const bookingStr = meta.bookingId ? ` | booking: ${meta.bookingId}` : '';
    const errStr = meta.error ? ` | error: ${meta.error}` : '';

    const message = `${tag}${ipStr}${pathStr}${userStr}${bookingStr}${detailsStr}${errStr}`;

    if (level === 'ERROR' || level === 'SECURITY_ALERT') {
      console.error(message);
    } else if (level === 'WARN') {
      console.warn(message);
    } else {
      console.log(message);
    }
  }

  public info(eventType: SecurityEventType, meta: SecurityEventMetadata = {}) {
    this.emit('INFO', eventType, meta);
  }

  public warn(eventType: SecurityEventType, meta: SecurityEventMetadata = {}) {
    this.emit('WARN', eventType, meta);
  }

  public securityAlert(eventType: SecurityEventType, meta: SecurityEventMetadata = {}) {
    this.emit('SECURITY_ALERT', eventType, meta);
  }

  public error(eventType: SecurityEventType, meta: SecurityEventMetadata = {}) {
    this.emit('ERROR', eventType, meta);
  }

  /**
   * Log an authentication-specific event
   */
  public logAuth(
    eventType: SecurityEventType,
    req: Request,
    meta: Omit<SecurityEventMetadata, 'ip' | 'userAgent'> = {}
  ) {
    const isFailureOrLockout =
      eventType === 'AUTH_LOGIN_FAILED' || eventType === 'AUTH_ACCOUNT_LOCKED';
    const level = isFailureOrLockout ? 'WARN' : 'INFO';

    this.emit(level, eventType, {
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'],
      path: req.originalUrl || req.path,
      method: req.method,
      ...meta
    });
  }

  /**
   * Log an API error (client or server)
   */
  public logApiError(req: Request, statusCode: number, error: any) {
    const isServerError = statusCode >= 500;
    const eventType: SecurityEventType = isServerError ? 'API_SERVER_ERROR' : 'API_CLIENT_ERROR';
    const level = isServerError ? 'ERROR' : 'WARN';

    this.emit(level, eventType, {
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'],
      path: req.originalUrl || req.path,
      method: req.method,
      statusCode,
      error: typeof error === 'string' ? error : error?.message || 'Unknown error',
      details: isServerError && !this.isProduction ? { stack: error?.stack } : undefined
    });
  }
}

export const securityLogger = new SecurityLogger();
