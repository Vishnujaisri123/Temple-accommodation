import { Request, Response, NextFunction } from 'express';
import { securityLogger } from '../utils/securityLogger';

/**
 * Dangerous file extensions that must NEVER be accepted under any circumstances
 */
export const DANGEROUS_FILE_EXTENSIONS = [
  '.exe', '.sh', '.bash', '.php', '.phtml', '.php3', '.php4', '.php5',
  '.pl', '.py', '.rb', '.cgi', '.js', '.jsp', '.jspx', '.asp', '.aspx',
  '.bat', '.cmd', '.vbs', '.vbe', '.ps1', '.psm1', '.jar', '.war', '.ear',
  '.dll', '.so', '.dylib', '.bin', '.com', '.scr', '.hta', '.cpl',
  '.svg', '.html', '.htm', '.xhtml', '.shtml'
];

/**
 * Permitted file extensions if file uploads are enabled
 */
export const ALLOWED_FILE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.pdf'];

/**
 * Permitted MIME types
 */
export const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf'
];

/**
 * Maximum permitted upload size: 5 MB
 */
export const MAX_UPLOAD_SIZE_BYTES = 5 * 1024 * 1024;

/**
 * Validates a filename for path traversal and dangerous executable extensions
 */
export const isSafeFilename = (filename: string): { safe: boolean; reason?: string } => {
  if (!filename || typeof filename !== 'string') {
    return { safe: false, reason: 'Filename is missing or not a string.' };
  }

  // Check path traversal
  if (filename.includes('..') || filename.includes('/') || filename.includes('\\') || filename.includes('%2e')) {
    return { safe: false, reason: 'Path traversal characters (.., /, \\) detected in filename.' };
  }

  // Check null byte injection
  if (filename.includes('\0')) {
    return { safe: false, reason: 'Null byte injection detected in filename.' };
  }

  const lower = filename.toLowerCase().trim();

  // Check dangerous extensions
  for (const ext of DANGEROUS_FILE_EXTENSIONS) {
    if (lower.endsWith(ext)) {
      return { safe: false, reason: `Dangerous executable file extension "${ext}" is strictly forbidden.` };
    }
  }

  return { safe: true };
};

/**
 * File Upload Security Middleware:
 * 1. Rejects unexpected multipart/form-data on API endpoints that do not accept uploads
 * 2. Blocks path traversal sequences in content disposition and upload headers
 * 3. Inspects filenames in bodies for dangerous script or executable extensions
 */
export const fileUploadSecurityMiddleware = (req: Request, res: Response, next: NextFunction) => {
  const contentType = (req.headers['content-type'] || '').toLowerCase();

  // Check if request is multipart/form-data
  if (contentType.includes('multipart/form-data')) {
    // Current application design processes all bookings, payments, and admin actions via JSON.
    // Multipart uploads are strictly disallowed unless an explicit, authenticated upload route is configured.
    securityLogger.warn('SECURITY_CONFIG_WARNING', {
      path: req.originalUrl,
      ip: req.ip,
      details: { message: `Blocked unauthorized multipart/form-data file upload attempt on: ${req.originalUrl}` }
    });

    return res.status(415).json({
      success: false,
      message: 'Unsupported Media Type: File uploads are not supported on this endpoint. Please submit data as application/json.'
    });
  }

  // Inspect request body for filename fields (e.g. if client sends filename metadata)
  if (req.body && typeof req.body === 'object') {
    const filenameFields = ['filename', 'file_name', 'uploadName', 'attachment', 'screenshot', 'proofDocument'];
    for (const field of filenameFields) {
      if (req.body[field] && typeof req.body[field] === 'string') {
        const check = isSafeFilename(req.body[field]);
        if (!check.safe) {
          securityLogger.warn('SECURITY_CONFIG_WARNING', {
            path: req.originalUrl,
            details: { message: check.reason, field, filename: req.body[field] }
          });
          return res.status(400).json({
            success: false,
            message: `Unsafe file upload rejected: ${check.reason}`
          });
        }
      }
    }
  }

  next();
};
