import { Request, Response, NextFunction } from 'express';
import { securityLogger } from '../utils/securityLogger';

/**
 * Escapes regex metacharacters to prevent ReDoS (Regular Expression Denial of Service)
 * when constructing queries dynamically.
 */
export const escapeRegex = (str: string): string => {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
};

/**
 * Checks if a string is a valid MongoDB 24-character hexadecimal ObjectId
 */
export const isValidObjectId = (id: string): boolean => {
  return /^[0-9a-fA-F]{24}$/.test(id);
};

/**
 * Checks if a string is a valid Vadapalli booking identifier (VAD-YYYY-NNNNN)
 */
export const isValidBookingId = (id: string): boolean => {
  return /^VAD-\d{4}-\d{5}$/i.test(id);
};

/**
 * Malicious NoSQL / MongoDB operator tokens that should never appear in user inputs
 */
const FORBIDDEN_NOSQL_OPERATORS = new Set([
  '$where',
  '$gt',
  '$gte',
  '$lt',
  '$lte',
  '$ne',
  '$in',
  '$nin',
  '$regex',
  '$expr',
  '$jsonSchema',
  '$mod',
  '$text',
  '$exists',
  '$type',
  '$or',
  '$and',
  '$not',
  '$nor'
]);

/**
 * Known command injection patterns and shell evaluation syntax
 */
const COMMAND_INJECTION_PATTERNS = [
  /;\s*(?:rm|cat|ls|whoami|id|bash|sh|curl|wget|nc|chmod|chown)\b/i,
  /\|\s*(?:rm|cat|ls|whoami|id|bash|sh|curl|wget|nc)\b/i,
  /`[^`]*`/i,                         // Backtick command substitution
  /\$\([^)]+\)/i,                     // Subshell execution $(...)
  /<\([^)]+\)/i,                      // Process substitution <(...)
  />\s*\/dev\/(?:null|tcp|udp)/i,      // Redirection to /dev
  /&&\s*(?:rm|cat|ls|whoami|id)\b/i   // Chained shell execution
];

/**
 * Dangerous script injection / XSS patterns and protocols
 */
const SCRIPT_INJECTION_PATTERNS = [
  /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi,
  /<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi,
  /<object\b[^<]*(?:(?!<\/object>)<[^<]*)*<\/object>/gi,
  /<embed\b[^>]*>/gi,
  /<applet\b[^>]*>/gi,
  /<base\b[^>]*>/gi,
  /<link\b[^>]*>/gi,
  /<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi,
  /\bon\w+\s*=/gi,                    // Inline event handlers: onload=, onerror=, onclick=
  /javascript\s*:/gi,                 // javascript: URI
  /vbscript\s*:/gi,                   // vbscript: URI
  /data:\s*text\/html/gi              // data:text/html URI
];

/**
 * Path traversal patterns
 */
const PATH_TRAVERSAL_PATTERN = /(?:\.\.[/\\]|%2e%2e[%2f%5c])/i;

/**
 * Recursively scans and sanitizes data objects:
 * 1. Rejects keys containing '$' or '.' (NoSQL operator & path injection)
 * 2. Neutralizes script tags, event handlers, and javascript: protocols
 * 3. Detects command injection syntax
 */
export const sanitizeData = (data: any, pathName: string = ''): { sanitized: any; error?: string } => {
  if (data === null || data === undefined) {
    return { sanitized: data };
  }

  // Handle Strings
  if (typeof data === 'string') {
    // 1. Path traversal check in string parameters
    if (PATH_TRAVERSAL_PATTERN.test(data)) {
      return { sanitized: data, error: `Path traversal pattern detected in field: ${pathName || 'input'}` };
    }

    // 2. Command injection check
    for (const pattern of COMMAND_INJECTION_PATTERNS) {
      if (pattern.test(data)) {
        return { sanitized: data, error: `Dangerous command injection payload detected in field: ${pathName || 'input'}` };
      }
    }

    // 3. Script injection check
    for (const pattern of SCRIPT_INJECTION_PATTERNS) {
      if (pattern.test(data)) {
        return { sanitized: data, error: `Malicious script injection (XSS) detected in field: ${pathName || 'input'}` };
      }
    }

    // Strip unencoded HTML tags from general text fields (excluding benign punctuation)
    let cleaned = data
      .replace(/<[^>]*>/g, '') // Strip HTML tags
      .replace(/javascript:/gi, '')
      .replace(/vbscript:/gi, '');

    return { sanitized: cleaned };
  }

  // Handle Arrays
  if (Array.isArray(data)) {
    const sanitizedArray: any[] = [];
    for (let i = 0; i < data.length; i++) {
      const res = sanitizeData(data[i], `${pathName}[${i}]`);
      if (res.error) return res;
      sanitizedArray.push(res.sanitized);
    }
    return { sanitized: sanitizedArray };
  }

  // Handle Objects
  if (typeof data === 'object') {
    const sanitizedObj: Record<string, any> = {};

    for (const [key, value] of Object.entries(data)) {
      // Reject NoSQL operators as keys
      if (key.startsWith('$') || key.includes('.')) {
        return { sanitized: data, error: `Forbidden NoSQL operator or dotted key "${key}" detected in ${pathName || 'payload'}` };
      }

      if (FORBIDDEN_NOSQL_OPERATORS.has(key.toLowerCase())) {
        return { sanitized: data, error: `Forbidden query operator "${key}" detected in ${pathName || 'payload'}` };
      }

      const res = sanitizeData(value, pathName ? `${pathName}.${key}` : key);
      if (res.error) return res;
      sanitizedObj[key] = res.sanitized;
    }

    return { sanitized: sanitizedObj };
  }

  // Booleans, numbers, etc. remain unchanged
  return { sanitized: data };
};

/**
 * Global Express Middleware to enforce strict sanitization and injection prevention
 * across req.body, req.query, and req.params on all endpoints.
 */
export const sanitizationMiddleware = (req: Request, res: Response, next: NextFunction) => {
  // 1. Query Parameters Defense: Ensure query params are primitives (prevent ?field[$gt]=)
  if (req.query && typeof req.query === 'object') {
    for (const [key, val] of Object.entries(req.query)) {
      if (key.startsWith('$') || key.includes('.')) {
        securityLogger.warn('SECURITY_CONFIG_WARNING', {
          path: req.originalUrl,
          details: { message: `NoSQL injection attempt via query key: ${key}` }
        });
        return res.status(400).json({
          success: false,
          message: 'Invalid query parameter: query keys cannot contain operator characters ($ or .)'
        });
      }

      if (typeof val === 'object' && val !== null) {
        securityLogger.warn('SECURITY_CONFIG_WARNING', {
          path: req.originalUrl,
          details: { message: `Nested object injection in query parameter: ${key}` }
        });
        return res.status(400).json({
          success: false,
          message: `Invalid query parameter "${key}": nested objects and query operators are not permitted`
        });
      }
    }

    const queryResult = sanitizeData(req.query, 'query');
    if (queryResult.error) {
      securityLogger.warn('SECURITY_CONFIG_WARNING', {
        path: req.originalUrl,
        details: { message: queryResult.error }
      });
      return res.status(400).json({ success: false, message: queryResult.error });
    }
    req.query = queryResult.sanitized;
  }

  // 2. Request Parameters Defense (Route params like :id, :bookingId)
  if (req.params && typeof req.params === 'object') {
    const paramsResult = sanitizeData(req.params, 'params');
    if (paramsResult.error) {
      securityLogger.warn('SECURITY_CONFIG_WARNING', {
        path: req.originalUrl,
        details: { message: paramsResult.error }
      });
      return res.status(400).json({ success: false, message: paramsResult.error });
    }
    req.params = paramsResult.sanitized;
  }

  // 3. Request Body Defense
  if (req.body && typeof req.body === 'object') {
    // Exempt PhonePe webhook payload if base64 encoded string
    if (req.path.includes('/payments/callback') && typeof req.body.response === 'string') {
      return next();
    }

    const bodyResult = sanitizeData(req.body, 'body');
    if (bodyResult.error) {
      securityLogger.warn('SECURITY_CONFIG_WARNING', {
        path: req.originalUrl,
        details: { message: bodyResult.error }
      });
      return res.status(400).json({ success: false, message: bodyResult.error });
    }
    req.body = bodyResult.sanitized;
  }

  next();
};
