import crypto from 'crypto';
import jwt from 'jsonwebtoken';

/**
 * Validates password complexity against enterprise security standards:
 * - At least 8 characters long
 * - At least one uppercase letter (A-Z)
 * - At least one lowercase letter (a-z)
 * - At least one numeric digit (0-9)
 * - At least one special symbol (!@#$%^&*...)
 */
export const validatePasswordStrength = (password: string): { valid: boolean; message?: string } => {
  if (!password || typeof password !== 'string') {
    return { valid: false, message: 'Password is required.' };
  }

  if (password.length < 8) {
    return { valid: false, message: 'Password must be at least 8 characters long.' };
  }

  if (password.length > 128) {
    return { valid: false, message: 'Password cannot exceed 128 characters.' };
  }

  if (!/[A-Z]/.test(password)) {
    return { valid: false, message: 'Password must include at least one uppercase letter (A-Z).' };
  }

  if (!/[a-z]/.test(password)) {
    return { valid: false, message: 'Password must include at least one lowercase letter (a-z).' };
  }

  if (!/[0-9]/.test(password)) {
    return { valid: false, message: 'Password must include at least one number (0-9).' };
  }

  if (!/[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/.test(password)) {
    return { valid: false, message: 'Password must include at least one special character (!@#$%^&*...).' };
  }

  return { valid: true };
};

/**
 * Generates a cryptographically strong pseudo-random token using Node.js crypto.
 * Default length: 32 bytes (64 hexadecimal characters).
 */
export const generateSecureToken = (bytes: number = 32): string => {
  return crypto.randomBytes(bytes).toString('hex');
};

/**
 * Computes a SHA-256 hash of a cleartext token.
 * Used to store one-way hashes of reset tokens and verification tokens in MongoDB
 * so cleartext tokens are never exposed in the database.
 */
export const hashToken = (token: string): string => {
  return crypto.createHash('sha256').update(token.trim()).digest('hex');
};

/**
 * Fallback ephemeral secret generated at runtime if JWT_SECRET is missing.
 * Prevents signature forgery via static hardcoded default secrets.
 */
let runtimeEphemeralSecret: string | null = null;

export const getJwtSecret = (): string => {
  const envSecret = process.env.JWT_SECRET;

  if (envSecret && envSecret.trim().length >= 32 && envSecret !== 'vadapalli-temple-secure-secret-key-2026') {
    return envSecret.trim();
  }

  if (process.env.NODE_ENV === 'production') {
    console.error('CRITICAL SECURITY ALERT: JWT_SECRET environment variable is missing, insecure, or using the default key in production!');
  }

  if (!runtimeEphemeralSecret) {
    // Generate a secure 256-bit runtime random secret
    runtimeEphemeralSecret = crypto.randomBytes(32).toString('hex');
    console.warn('SECURITY NOTICE: Generated an ephemeral 256-bit random JWT secret for this server session.');
  }

  return runtimeEphemeralSecret;
};

export const getJwtExpiresIn = (): string => {
  return process.env.JWT_EXPIRES_IN || '4h'; // Default to 4 hours for admin sessions
};

/**
 * Generates a signed cryptographic capability token for a devotee booking.
 * Grants authorized access to review, initiate payment, and modify this specific booking
 * without requiring pre-registration with a password.
 */
export const generateBookingAccessToken = (bookingId: string, phone: string): string => {
  return jwt.sign(
    {
      bookingId: bookingId.trim(),
      phone: phone.trim(),
      type: 'BOOKING_ACCESS'
    },
    getJwtSecret(),
    { expiresIn: '30d' }
  );
};

/**
 * Verifies a devotee's cryptographic booking access token.
 * Returns the decoded payload if valid and untampered; null otherwise.
 */
export const verifyBookingAccessToken = (token: string): { bookingId: string; phone: string } | null => {
  if (!token || typeof token !== 'string') return null;
  try {
    const decoded = jwt.verify(token.trim(), getJwtSecret()) as any;
    if (decoded && decoded.type === 'BOOKING_ACCESS' && decoded.bookingId) {
      return {
        bookingId: decoded.bookingId,
        phone: decoded.phone
      };
    }
    return null;
  } catch {
    return null;
  }
};

/**
 * Masks Personally Identifiable Information (PII) on a booking record
 * for unauthenticated or public lookups, preventing data scraping and IDOR leaks.
 */
export const maskCustomerPII = (booking: any): any => {
  const plain = booking.toObject ? booking.toObject() : { ...booking };

  // Remove internal admin fields
  delete plain.adminNotes;

  // Mask Customer Name: e.g. "Ruthish Veer" -> "R***h V***r"
  if (plain.customerName && typeof plain.customerName === 'string') {
    const parts: string[] = plain.customerName.trim().split(/\s+/);
    plain.customerName = parts
      .map((part: string) => {
        if (part.length <= 2) return part[0] + '*';
        return part[0] + '*'.repeat(Math.max(1, part.length - 2)) + part[part.length - 1];
      })
      .join(' ');
  }

  // Mask Phone: e.g. "9876543210" -> "98******10"
  if (plain.phone && typeof plain.phone === 'string') {
    const digits = plain.phone.trim();
    if (digits.length >= 6) {
      plain.phone = digits.slice(0, 2) + '*'.repeat(digits.length - 4) + digits.slice(-2);
    } else {
      plain.phone = '******';
    }
  }

  // Mask Address: e.g. "Hyderabad, Telangana" -> "Hyd*****"
  if (plain.address && typeof plain.address === 'string') {
    const trimmed = plain.address.trim();
    if (trimmed.length > 3) {
      plain.address = trimmed.slice(0, 3) + '*****';
    } else {
      plain.address = '*****';
    }
  }

  plain.isPIIMasked = true;
  return plain;
};

/**
 * Safely responds to internal server errors (HTTP 500):
 * Prevents sensitive internal error messages and database details from leaking in production.
 */
export const handleServerError = (
  res: any,
  error: any,
  productionMessage: string = 'An unexpected server error occurred. Please try again later.'
) => {
  const isProduction = process.env.NODE_ENV === 'production';
  return res.status(500).json({
    success: false,
    message: isProduction ? productionMessage : (error?.message || productionMessage)
  });
};

