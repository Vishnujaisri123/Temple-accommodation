import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { Booking } from '../models/Booking';
import { Accommodation } from '../models/Accommodation';
import { Bed } from '../models/Bed';
import { MediaAsset } from '../models/MediaAsset';
import { getCanonicalUnitSlug, sortAccommodationsCanonical } from '../utils/accommodationOrder';
import { Settings } from '../models/Settings';
import { Owner } from '../models/Owner';
import { PaymentAuditLog } from '../models/PaymentAuditLog';
import { requireOwnerAuth, AuthenticatedRequest } from '../middleware/authMiddleware';
import {
  loginRateLimiter,
  passwordResetRateLimiter,
  emailVerificationRateLimiter,
  accountCreationRateLimiter
} from '../middleware/rateLimiter';
import { botProtectionMiddleware, honeypotMiddleware } from '../middleware/botProtection';
import {
  validatePasswordStrength,
  hashToken,
  getJwtSecret,
  getJwtExpiresIn,
  handleServerError
} from '../utils/security';
import { EmailService } from '../services/emailService';
import { resolveOwnerAlertEmail } from '../config/propertyContacts';
import { securityLogger, getClientIp } from '../utils/securityLogger';
import {
  AdminLoginSchema,
  AdminRegisterSchema,
  AdminMfaVerifySchema,
  AdminMfaLoginChallengeSchema,
  AdminMfaDisableSchema,
  ForgotPasswordSchema,
  ResetPasswordSchema,
  ChangePasswordSchema,
  VerifyEmailSchema,
  SettingsUpdateSchema,
  VerifyPaymentSchema,
  RejectBookingSchema,
  InventoryToggleSchema,
  AccommodationUpdateSchema,
  RoomImageUploadSchema
} from '@vadapalli/validation';
import {
  generateBase32Secret,
  verifyTotpCode,
  buildOtpAuthUri,
  generateMfaBackupCodes
} from '../utils/totp';
import { escapeRegex, isValidObjectId, isValidBookingId } from '../middleware/sanitizationMiddleware';

const router = Router();

// ----------------------------------------------------
// 1. OWNER AUTHENTICATION & ACCESS CONTROL
// ----------------------------------------------------

// POST /api/admin/register — Protected by accountCreationRateLimiter, botProtection, and honeypot
router.post(
  '/register',
  accountCreationRateLimiter,
  botProtectionMiddleware,
  honeypotMiddleware,
  async (req: Request, res: Response) => {
    try {
      const parsed = AdminRegisterSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          message: parsed.error.issues[0]?.message || 'Invalid registration payload.'
        });
      }
      const { username, email, password, registrationSecret } = parsed.data;

      // In production: protect against public administrative account provisioning
      const isProduction = process.env.NODE_ENV === 'production';
      const expectedSecret = process.env.ADMIN_REGISTRATION_TOKEN;
      if (isProduction && expectedSecret) {
        if (!registrationSecret || registrationSecret !== expectedSecret) {
          securityLogger.warn('SECURITY_CONFIG_WARNING', {
            path: req.originalUrl,
            details: { message: 'Unauthorized registration attempt without valid registrationSecret' }
          });
          return res.status(403).json({
            success: false,
            message: 'Administrative registration is restricted. A valid registration secret is required.'
          });
        }
      }

      const cleanUsername = username.toLowerCase().trim();
      const cleanEmail = email.toLowerCase().trim();

      const existingOwner = await Owner.findOne({
        $or: [{ username: cleanUsername }, { email: cleanEmail }]
      });

      if (existingOwner) {
        return res.status(409).json({
          success: false,
          message: 'An account with this username or email already exists.'
        });
      }

      const passwordCheck = validatePasswordStrength(password);
      if (!passwordCheck.valid) {
        return res.status(400).json({
          success: false,
          message: passwordCheck.message
        });
      }

      const passwordHash = await bcrypt.hash(password, 12);
      const newOwner = await Owner.create({
        username: cleanUsername,
        email: cleanEmail,
        passwordHash,
        role: 'OWNER',
        isEmailVerified: false
      });

      securityLogger.logAuth('AUTH_LOGIN_SUCCESS', req, {
        username: newOwner.username,
        details: { action: 'ACCOUNT_CREATED', email: newOwner.email }
      });

      res.status(201).json({
        success: true,
        message: 'Owner account created successfully.',
        owner: {
          id: newOwner._id,
          username: newOwner.username,
          email: newOwner.email,
          role: newOwner.role,
          isEmailVerified: newOwner.isEmailVerified
        }
      });
    } catch (error: any) {
      handleServerError(res, error, 'Error creating owner account.');
    }
  }
);

// POST /api/admin/login — Protected by IP rate limiting, bot protection, and account lockout
router.post('/login', loginRateLimiter, botProtectionMiddleware, async (req: Request, res: Response) => {
  try {
    const parsed = AdminLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: parsed.error.issues[0]?.message || 'Username/Email and password are required.'
      });
    }
    const { username, password } = parsed.data;

    const query = username.toLowerCase().trim();
    const owner = await Owner.findOne({
      $or: [{ username: query }, { email: query }]
    }).select('+passwordHash +loginHistory');

    if (!owner) {
      securityLogger.logAuth('AUTH_LOGIN_FAILED', req, {
        username: query,
        details: { reason: 'User not found' }
      });
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials. Access denied.'
      });
    }

    // Check account lockout
    if (owner.isLocked()) {
      const remainingMinutes = Math.ceil((owner.lockUntil!.getTime() - Date.now()) / (60 * 1000));
      securityLogger.logAuth('AUTH_ACCOUNT_LOCKED', req, {
        username: owner.username,
        details: { remainingMinutes }
      });
      return res.status(429).json({
        success: false,
        message: `Account is temporarily locked due to repeated failed logins. Please try again in ${remainingMinutes} minute(s).`
      });
    }

    const isMatch = await owner.comparePassword(password);
    if (!isMatch) {
      await owner.incrementFailedAttempts();
      const remainingAttempts = Math.max(0, 5 - owner.failedLoginAttempts);
      securityLogger.logAuth('AUTH_LOGIN_FAILED', req, {
        username: owner.username,
        details: { remainingAttempts, failedCount: owner.failedLoginAttempts }
      });
      return res.status(401).json({
        success: false,
        message: remainingAttempts > 0 
          ? `Invalid credentials. ${remainingAttempts} attempt(s) remaining before temporary lockout.`
          : 'Account locked for 15 minutes due to too many failed attempts.'
      });
    }

    // Login successful: reset lockout and record audit log
    await owner.resetLock();
    const clientIp = (
      (req.headers['x-forwarded-for'] as string)?.split(',')[0] ||
      req.socket.remoteAddress ||
      'unknown'
    ).trim();

    if (!Array.isArray(owner.loginHistory)) {
      owner.loginHistory = [];
    }

    owner.loginHistory.push({
      ip: clientIp,
      timestamp: new Date(),
      userAgent: req.headers['user-agent']
    });

    // Keep last 30 login events
    if (owner.loginHistory.length > 30) {
      owner.loginHistory.shift();
    }
    owner.lastLogin = new Date();
    await owner.save();

    // If MFA is enabled for this owner, issue short-lived 5-minute MFA challenge token
    if (owner.mfaEnabled) {
      const mfaChallengeToken = jwt.sign(
        { id: owner._id, username: owner.username, role: owner.role, type: 'MFA_CHALLENGE' },
        getJwtSecret(),
        { expiresIn: '5m' }
      );
      return res.json({
        success: true,
        mfaRequired: true,
        mfaChallengeToken,
        message: 'Two-factor authentication code required.'
      });
    }

    // Issue JWT token with secure secret and 4-hour expiration
    const token = jwt.sign(
      { id: owner._id, username: owner.username, role: owner.role },
      getJwtSecret(),
      { expiresIn: getJwtExpiresIn() as any }
    );

    // Set secure HTTP-only cookie with strict SameSite protection
    res.cookie('auth_token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/',
      maxAge: 4 * 60 * 60 * 1000 // 4 hours
    });

    securityLogger.logAuth('AUTH_LOGIN_SUCCESS', req, {
      username: owner.username,
      details: { role: owner.role }
    });

    res.json({
      success: true,
      message: 'Owner authenticated successfully.',
      token,
      owner: {
        id: owner._id,
        username: owner.username,
        email: owner.email,
        role: owner.role,
        isEmailVerified: owner.isEmailVerified,
        mfaEnabled: owner.mfaEnabled,
        lastLogin: owner.lastLogin
      }
    });

  } catch (error: any) {
    handleServerError(res, error);
  }
});

// POST /api/admin/login/mfa — Complete two-factor authentication login challenge
router.post('/login/mfa', loginRateLimiter, botProtectionMiddleware, async (req: Request, res: Response) => {
  try {
    const parsed = AdminMfaLoginChallengeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: parsed.error.issues[0]?.message || 'Invalid MFA challenge payload.'
      });
    }

    const { mfaChallengeToken, totpCode } = parsed.data;
    let decoded: any;
    try {
      decoded = jwt.verify(mfaChallengeToken, getJwtSecret());
    } catch {
      return res.status(401).json({ success: false, message: 'MFA challenge expired or invalid. Please sign in again.' });
    }

    if (!decoded || decoded.type !== 'MFA_CHALLENGE' || !decoded.id) {
      return res.status(401).json({ success: false, message: 'Invalid MFA challenge token.' });
    }

    const owner = await Owner.findById(decoded.id).select('+mfaSecret +mfaBackupCodes');
    if (!owner || !owner.mfaEnabled || !owner.mfaSecret) {
      return res.status(401).json({ success: false, message: 'MFA not active on this account.' });
    }

    let mfaValid = verifyTotpCode(owner.mfaSecret, totpCode);
    if (!mfaValid && Array.isArray(owner.mfaBackupCodes) && owner.mfaBackupCodes.length > 0) {
      const hashedCandidate = hashToken(totpCode.trim().toUpperCase());
      const matchIdx = owner.mfaBackupCodes.indexOf(hashedCandidate);
      if (matchIdx !== -1) {
        mfaValid = true;
        owner.mfaBackupCodes.splice(matchIdx, 1);
        await owner.save();
      }
    }

    if (!mfaValid) {
      securityLogger.logAuth('AUTH_MFA_FAILED', req, { username: owner.username });
      return res.status(401).json({ success: false, message: 'Invalid authentication code.' });
    }

    const token = jwt.sign(
      { id: owner._id, username: owner.username, role: owner.role },
      getJwtSecret(),
      { expiresIn: getJwtExpiresIn() as any }
    );

    res.cookie('auth_token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/',
      maxAge: 4 * 60 * 60 * 1000
    });

    securityLogger.logAuth('AUTH_LOGIN_SUCCESS', req, {
      username: owner.username,
      details: { role: owner.role, mfa: true }
    });

    return res.json({
      success: true,
      message: 'Owner authenticated with MFA successfully.',
      token,
      owner: {
        id: owner._id,
        username: owner.username,
        email: owner.email,
        role: owner.role,
        isEmailVerified: owner.isEmailVerified,
        mfaEnabled: owner.mfaEnabled,
        lastLogin: owner.lastLogin
      }
    });
  } catch (error: any) {
    handleServerError(res, error);
  }
});

// POST /api/admin/mfa/setup — Generate TOTP secret & backup codes for owner
router.post('/mfa/setup', requireOwnerAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const owner = await Owner.findById(req.owner!._id).select('+mfaSecret +mfaBackupCodes');
    if (!owner) return res.status(404).json({ success: false, message: 'Account not found.' });

    const secret = generateBase32Secret(20);
    const backupCodes = generateMfaBackupCodes(8);

    owner.mfaSecret = secret;
    owner.mfaBackupCodes = backupCodes.map(code => hashToken(code));
    await owner.save();

    const otpauthUri = buildOtpAuthUri(owner.email || owner.username, 'Vadapalli Sanctuary Admin', secret);

    return res.json({
      success: true,
      secret,
      otpauthUri,
      backupCodes
    });
  } catch (error: any) {
    handleServerError(res, error);
  }
});

// POST /api/admin/mfa/verify-setup — Verify first TOTP code and enable MFA
router.post('/mfa/verify-setup', requireOwnerAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = AdminMfaVerifySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, message: 'Invalid TOTP verification code.' });
    }

    const owner = await Owner.findById(req.owner!._id).select('+mfaSecret');
    if (!owner || !owner.mfaSecret) {
      return res.status(400).json({ success: false, message: 'Run MFA setup first.' });
    }

    if (!verifyTotpCode(owner.mfaSecret, parsed.data.totpCode)) {
      return res.status(400).json({ success: false, message: 'Verification code does not match. Check your authenticator clock.' });
    }

    owner.mfaEnabled = true;
    await owner.save();

    securityLogger.logAuth('AUTH_MFA_ENABLED', req, { username: owner.username });
    return res.json({ success: true, message: 'Two-factor authentication (TOTP MFA) enabled successfully.' });
  } catch (error: any) {
    handleServerError(res, error);
  }
});

// POST /api/admin/mfa/disable — Disable MFA after password & TOTP confirmation
router.post('/mfa/disable', requireOwnerAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = AdminMfaDisableSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, message: 'Current password and valid verification code are required.' });
    }

    const owner = await Owner.findById(req.owner!._id).select('+passwordHash +mfaSecret +mfaBackupCodes');
    if (!owner) return res.status(404).json({ success: false, message: 'Account not found.' });

    const passwordValid = await owner.comparePassword(parsed.data.currentPassword);
    if (!passwordValid) {
      return res.status(403).json({ success: false, message: 'Invalid current password.' });
    }

    if (owner.mfaSecret && !verifyTotpCode(owner.mfaSecret, parsed.data.totpCode)) {
      return res.status(403).json({ success: false, message: 'Invalid authentication code.' });
    }

    owner.mfaEnabled = false;
    owner.mfaSecret = undefined;
    owner.mfaBackupCodes = [];
    await owner.save();

    securityLogger.logAuth('AUTH_MFA_DISABLED', req, { username: owner.username });
    return res.json({ success: true, message: 'Two-factor authentication disabled.' });
  } catch (error: any) {
    handleServerError(res, error);
  }
});

// GET /api/admin/me — Retrieve active authenticated session
router.get('/me', requireOwnerAuth, (req: AuthenticatedRequest, res: Response) => {
  const owner = req.owner!;
  res.json({
    success: true,
    owner: {
      id: owner._id,
      username: owner.username,
      email: owner.email,
      role: owner.role,
      isEmailVerified: owner.isEmailVerified,
      mfaEnabled: owner.mfaEnabled,
      lastLogin: owner.lastLogin
    }
  });
});

// POST /api/admin/logout — Invalidate cookie session
router.post('/logout', (req: Request, res: Response) => {
  securityLogger.logAuth('AUTH_LOGOUT', req);
  res.clearCookie('auth_token', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/'
  });
  res.json({ success: true, message: 'Logged out successfully. Session terminated.' });
});

// POST /api/admin/forgot-password — Request single-use 15-minute expiring reset token
router.post('/forgot-password', passwordResetRateLimiter, botProtectionMiddleware, async (req: Request, res: Response) => {
  try {
    const parsed = ForgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, message: parsed.error.issues[0]?.message || 'A valid email address is required.' });
    }
    const { email } = parsed.data;

    const query = email.toLowerCase().trim();
    const owner = await Owner.findOne({ email: query });

    securityLogger.logAuth('AUTH_PASSWORD_RESET_REQUESTED', req, { details: { email: query } });

    if (owner) {
      const resetToken = owner.createPasswordResetToken();
      await owner.save({ validateBeforeSave: false });
      await EmailService.sendPasswordResetEmail(owner.email, resetToken);
    }

    // Generic response protects against user enumeration
    res.json({
      success: true,
      message: 'If an account associated with this email exists, a password reset link has been dispatched. The link is valid for 15 minutes.'
    });
  } catch (error: any) {
    handleServerError(res, error, 'Error processing password reset request.');
  }
});

// POST /api/admin/reset-password — Reset password using verified cryptographic token
router.post('/reset-password', passwordResetRateLimiter, botProtectionMiddleware, async (req: Request, res: Response) => {
  try {
    const parsed = ResetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: parsed.error.issues[0]?.message || 'Password reset token and new password are required.'
      });
    }
    const { token, newPassword } = parsed.data;

    const passwordCheck = validatePasswordStrength(newPassword);
    if (!passwordCheck.valid) {
      return res.status(400).json({
        success: false,
        message: passwordCheck.message
      });
    }

    const hashedToken = hashToken(token);
    const owner = await Owner.findOne({
      passwordResetToken: hashedToken,
      passwordResetExpires: { $gt: new Date() }
    }).select('+passwordHash');

    if (!owner) {
      return res.status(400).json({
        success: false,
        message: 'Password reset token is invalid or has expired. Please request a new link.'
      });
    }

    // Hash new password using 12 rounds of bcrypt
    owner.passwordHash = await bcrypt.hash(newPassword, 12);
    owner.passwordChangedAt = new Date();
    owner.passwordResetToken = undefined;
    owner.passwordResetExpires = undefined;
    owner.failedLoginAttempts = 0;
    owner.lockUntil = undefined;
    await owner.save();

    await EmailService.sendSecurityAlert(
      owner.email,
      'Password Reset Completed',
      'Your administrative account password was successfully reset.'
    );

    securityLogger.logAuth('AUTH_PASSWORD_RESET_SUCCESS', req, { username: owner.username });

    res.json({
      success: true,
      message: 'Password has been reset successfully. Please log in with your new password.'
    });
  } catch (error: any) {
    handleServerError(res, error);
  }
});

// POST /api/admin/verify-email — Confirm email address using single-use token
router.post('/verify-email', emailVerificationRateLimiter, botProtectionMiddleware, async (req: Request, res: Response) => {
  try {
    const parsed = VerifyEmailSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, message: parsed.error.issues[0]?.message || 'Verification token is required.' });
    }
    const { token } = parsed.data;

    const hashedToken = hashToken(token);
    const owner = await Owner.findOne({
      emailVerificationToken: hashedToken,
      emailVerificationExpires: { $gt: new Date() }
    });

    if (!owner) {
      return res.status(400).json({
        success: false,
        message: 'Email verification token is invalid or has expired.'
      });
    }

    owner.isEmailVerified = true;
    owner.emailVerificationToken = undefined;
    owner.emailVerificationExpires = undefined;
    await owner.save();

    securityLogger.logAuth('AUTH_EMAIL_VERIFIED', req, { username: owner.username });

    res.json({
      success: true,
      message: 'Email verified successfully. Your administrative account is now fully verified.'
    });
  } catch (error: any) {
    handleServerError(res, error);
  }
});

// POST /api/admin/resend-verification — Resend verification link
router.post('/resend-verification', requireOwnerAuth, emailVerificationRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const owner = req.owner!;
    if (owner.isEmailVerified) {
      return res.json({ success: true, message: 'Email address is already verified.' });
    }

    const verificationToken = owner.createEmailVerificationToken();
    await owner.save({ validateBeforeSave: false });
    await EmailService.sendEmailVerification(owner.email, verificationToken);

    res.json({
      success: true,
      message: 'Verification email has been sent. Please check your inbox.'
    });
  } catch (error: any) {
    handleServerError(res, error);
  }
});

// POST /api/admin/change-password — Update password while authenticated
router.post('/change-password', requireOwnerAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = ChangePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, message: parsed.error.issues[0]?.message || 'Current and new password are required.' });
    }
    const { currentPassword, newPassword } = parsed.data;

    const passwordCheck = validatePasswordStrength(newPassword);
    if (!passwordCheck.valid) {
      return res.status(400).json({ success: false, message: passwordCheck.message });
    }

    const owner = await Owner.findById(req.owner!._id).select('+passwordHash');
    if (!owner) {
      return res.status(404).json({ success: false, message: 'Owner account not found.' });
    }

    const isMatch = await owner.comparePassword(currentPassword);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Current password is incorrect.' });
    }

    owner.passwordHash = await bcrypt.hash(newPassword, 12);
    owner.passwordChangedAt = new Date();
    await owner.save();

    await EmailService.sendSecurityAlert(
      owner.email,
      'Password Changed',
      'Your administrative account password was changed from the management portal.'
    );

    res.json({ success: true, message: 'Password updated successfully. Other active sessions have been invalidated.' });
  } catch (error: any) {
    handleServerError(res, error);
  }
});

// ----------------------------------------------------
// 2. DASHBOARD METRICS & OVERVIEW
// ----------------------------------------------------

// GET /api/admin/dashboard
router.get('/dashboard', requireOwnerAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

    const [
      totalBookings,
      checkInsToday,
      checkOutsToday,
      pendingPayments,
      paymentVerifiedAwaitingConfirm,
      confirmedBookings,
      accommodations,
      beds
    ] = await Promise.all([
      Booking.countDocuments(),
      Booking.countDocuments({ checkIn: { $gte: startOfToday, $lte: endOfToday } }),
      Booking.countDocuments({ checkOut: { $gte: startOfToday, $lte: endOfToday } }),
      Booking.countDocuments({ bookingStatus: 'PENDING_PAYMENT' }),
      Booking.countDocuments({ bookingStatus: { $in: ['PAYMENT_SUBMITTED', 'CONFIRMATION_PENDING'] } }),
      Booking.countDocuments({ bookingStatus: 'CONFIRMED' }),
      Accommodation.find(),
      Bed.find()
    ]);

    // Check active availability for Room 1, Room 2, and Hall
    const activeConfirmedCurrent = await Booking.find({
      bookingStatus: { $in: ['CONFIRMED', 'PAYMENT_SUBMITTED', 'CONFIRMATION_PENDING'] },
      checkIn: { $lte: endOfToday },
      checkOut: { $gte: startOfToday }
    }).populate('accommodationId', 'name type pricePerDay').populate('bedIds', 'bedNumber pricePerDay');

    const occupiedAccomIds = new Set(
      activeConfirmedCurrent
        .filter(b => b.bookingStatus === 'CONFIRMED' && new Date(b.checkIn) <= now && new Date(b.checkOut) >= now)
        .map(b => (b.accommodationId?._id || b.accommodationId).toString())
    );
    const occupiedBedIds = new Set(
      activeConfirmedCurrent
        .filter(b => b.bookingStatus === 'CONFIRMED' && new Date(b.checkIn) <= now && new Date(b.checkOut) >= now)
        .flatMap(b => (b.bedIds || []).map((id: any) => (id?._id || id).toString()))
    );

    const room1 = accommodations.find(a => a.name.toLowerCase().includes('room 1'));
    const room2 = accommodations.find(a => a.name.toLowerCase().includes('room 2'));
    const room3 = accommodations.find(a => /room\s*3|mini/i.test(a.name));

    const room1Available = room1 ? !occupiedAccomIds.has(room1._id.toString()) && room1.active : false;
    const room2Available = room2 ? !occupiedAccomIds.has(room2._id.toString()) && room2.active : false;
    const room3Available = room3 ? !occupiedAccomIds.has(room3._id.toString()) && room3.active : false;
    const hallBedsAvailable = beds.filter(b => b.active && !occupiedBedIds.has(b._id.toString())).length;

    // Active or upcoming booking metadata for Room 1, Room 2 & Room 3 (Mini)
    const room1Booking = room1 ? activeConfirmedCurrent.find(b => {
      const accId = (b.accommodationId?._id || b.accommodationId)?.toString();
      return accId === room1._id.toString();
    }) : null;

    const room2Booking = room2 ? activeConfirmedCurrent.find(b => {
      const accId = (b.accommodationId?._id || b.accommodationId)?.toString();
      return accId === room2._id.toString();
    }) : null;

    const room3Booking = room3 ? activeConfirmedCurrent.find(b => {
      const accId = (b.accommodationId?._id || b.accommodationId)?.toString();
      return accId === room3._id.toString();
    }) : null;

    const bedOccupancies = beds.map(bed => {
      const matchBooking = activeConfirmedCurrent.find(b =>
        Array.isArray(b.bedIds) && b.bedIds.some((bItem: any) => {
          const bId = (bItem?._id || bItem)?.toString();
          return bId === bed._id.toString();
        })
      );
      return {
        _id: bed._id.toString(),
        bedNumber: bed.bedNumber,
        pricePerDay: bed.pricePerDay,
        active: bed.active,
        isOccupied: !!matchBooking,
        currentBooking: matchBooking ? {
          bookingId: matchBooking.bookingId,
          customerName: matchBooking.customerName,
          phone: matchBooking.phone,
          status: matchBooking.bookingStatus,
          checkIn: matchBooking.checkIn,
          checkOut: matchBooking.checkOut
        } : null
      };
    });

    res.json({
      success: true,
      data: {
        totalBookings,
        checkIns: checkInsToday,
        checkOuts: checkOutsToday,
        pendingPayments,
        pendingConfirmations: paymentVerifiedAwaitingConfirm,
        confirmedBookings,
        room1Available,
        room2Available,
        room3Available,
        hallBedsAvailable,
        totalHallBeds: beds.length || 5,
        room1CurrentBooking: room1Booking ? {
          bookingId: room1Booking.bookingId,
          customerName: room1Booking.customerName,
          phone: room1Booking.phone,
          status: room1Booking.bookingStatus,
          checkIn: room1Booking.checkIn,
          checkOut: room1Booking.checkOut
        } : null,
        room2CurrentBooking: room2Booking ? {
          bookingId: room2Booking.bookingId,
          customerName: room2Booking.customerName,
          phone: room2Booking.phone,
          status: room2Booking.bookingStatus,
          checkIn: room2Booking.checkIn,
          checkOut: room2Booking.checkOut
        } : null,
        room3CurrentBooking: room3Booking ? {
          bookingId: room3Booking.bookingId,
          customerName: room3Booking.customerName,
          phone: room3Booking.phone,
          status: room3Booking.bookingStatus,
          checkIn: room3Booking.checkIn,
          checkOut: room3Booking.checkOut
        } : null,
        bedOccupancies
      }
    });
  } catch (error: any) {
    handleServerError(res, error);
  }
});

// ----------------------------------------------------
// 3. BOOKINGS MANAGEMENT
// ----------------------------------------------------

// GET /api/admin/bookings
router.get('/bookings', requireOwnerAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { status, search } = req.query;
    const query: any = {};

    if (status && status !== 'ALL') {
      query.bookingStatus = status;
    }

    if (search) {
      const searchRegex = new RegExp(escapeRegex(String(search).trim()), 'i');
      query.$or = [
        { customerName: searchRegex },
        { phone: searchRegex },
        { bookingId: searchRegex },
        { paymentReference: searchRegex }
      ];
    }

    const bookings = await Booking.find(query)
      .populate('accommodationId', 'name type pricePerDay')
      .populate('bedIds', 'bedNumber pricePerDay')
      .sort({ createdAt: -1 });

    res.json({ success: true, data: bookings });
  } catch (error: any) {
    handleServerError(res, error);
  }
});

// Helper to find booking safely by MongoDB ObjectId or custom bookingId (VAD-...)
const findBookingByIdOrCustomId = async (id: string) => {
  if (!id || typeof id !== 'string') return null;
  const trimmed = id.trim();
  if (isValidObjectId(trimmed)) {
    return await Booking.findById(trimmed);
  }
  if (isValidBookingId(trimmed)) {
    return await Booking.findOne({ bookingId: trimmed.toUpperCase() });
  }
  return null;
};

// PATCH /api/admin/bookings/:id/confirm
router.patch('/bookings/:id/confirm', requireOwnerAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const booking = await findBookingByIdOrCustomId(req.params.id);
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    if (booking.bookingStatus === 'RECONCILIATION_REQUIRED') {
      return res.status(409).json({
        success: false,
        message: 'This reservation entered reconciliation due to a hold expiration conflict. Resolve or refund it via reconciliation actions instead.'
      });
    }

    const unitFilter: any =
      booking.accommodationType === 'PRIVATE_ROOM'
        ? { accommodationId: booking.accommodationId }
        : { bedIds: { $in: booking.bedIds || [] } };

    // Atomic double-booking prevention check across both Private Rooms and individual Hall beds
    const overlappingConfirmed = await Booking.findOne({
      _id: { $ne: booking._id },
      bookingStatus: 'CONFIRMED',
      checkIn: { $lt: booking.checkOut },
      checkOut: { $gt: booking.checkIn },
      ...unitFilter
    });

    if (overlappingConfirmed) {
      return res.status(409).json({
        success: false,
        message: `Conflict detected: This unit or bed is already confirmed for another booking (${overlappingConfirmed.bookingId}) during this stay interval.`
      });
    }

    booking.bookingStatus = 'CONFIRMED';
    booking.paymentStatus = 'VERIFIED';
    booking.confirmedAt = new Date();
    if (!booking.verificationToken) {
      booking.verificationToken = crypto.randomBytes(24).toString('base64url');
    }
    await booking.save();

    res.json({
      success: true,
      message: 'Booking successfully confirmed! Room/bed is now locked for this customer.',
      data: booking
    });
  } catch (error: any) {
    handleServerError(res, error);
  }
});

// PATCH /api/admin/bookings/:id/reconcile
router.patch('/bookings/:id/reconcile', requireOwnerAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const booking = await findBookingByIdOrCustomId(req.params.id);
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    const { resolution, notes } = req.body || {};
    if (!['RESOLVED_REASSIGNED', 'RESOLVED_REFUND_NEEDED'].includes(resolution)) {
      return res.status(400).json({ success: false, message: 'Invalid reconciliation resolution.' });
    }

    booking.reconciliationStatus = resolution;
    booking.reconciliationNotes = notes ? String(notes).slice(0, 300) : booking.reconciliationNotes;
    if (resolution === 'RESOLVED_REFUND_NEEDED') {
      booking.bookingStatus = 'REJECTED';
    }
    await booking.save();

    await PaymentAuditLog.create({
      eventType: 'PAYMENT_LATE_CONFLICT_RECONCILIATION',
      severity: 'INFO',
      bookingId: booking.bookingId,
      performedBy: req.owner?.username || 'OWNER',
      details: { resolution, notes: booking.reconciliationNotes }
    });

    res.json({
      success: true,
      message: `Reconciliation updated to ${resolution}.`,
      data: booking
    });
  } catch (error: any) {
    handleServerError(res, error);
  }
});

// PATCH /api/admin/bookings/:id/verify-payment
router.patch('/bookings/:id/verify-payment', requireOwnerAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = VerifyPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, message: parsed.error.issues[0]?.message || 'Invalid UTR format.' });
    }
    const { utrReference } = parsed.data;
    const booking = await findBookingByIdOrCustomId(req.params.id);
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    booking.paymentStatus = 'VERIFIED';
    booking.bookingStatus = 'CONFIRMATION_PENDING';
    booking.paymentVerifiedAt = new Date();
    if (utrReference) {
      booking.paymentReference = utrReference;
    }
    await booking.save();

    res.json({
      success: true,
      message: 'Payment verified successfully. Booking is now awaiting customer call and confirmation.',
      data: booking
    });
  } catch (error: any) {
    handleServerError(res, error);
  }
});

// PATCH /api/admin/bookings/:id/reject
router.patch('/bookings/:id/reject', requireOwnerAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = RejectBookingSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, message: parsed.error.issues[0]?.message || 'Invalid reject payload.' });
    }
    const { reason } = parsed.data;
    const booking = await findBookingByIdOrCustomId(req.params.id);
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    booking.bookingStatus = 'REJECTED';
    booking.paymentStatus = 'REJECTED';
    booking.adminNotes = reason || 'Rejected by owner';
    await booking.save();

    res.json({ success: true, message: 'Booking marked as rejected.', data: booking });
  } catch (error: any) {
    handleServerError(res, error);
  }
});

// DELETE /api/admin/bookings/:id
router.delete('/bookings/:id', requireOwnerAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = req.params.id?.trim();
    if (!id) {
      return res.status(400).json({ success: false, message: 'Booking ID is required.' });
    }

    const booking = mongoose.isValidObjectId(id)
      ? await Booking.findByIdAndDelete(id)
      : await Booking.findOneAndDelete({ bookingId: id });

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    res.json({ success: true, message: 'Booking permanently deleted.' });
  } catch (error: any) {
    handleServerError(res, error);
  }
});

// ----------------------------------------------------
// 4. ROOM & BED INVENTORY MANAGEMENT
// ----------------------------------------------------

// GET /api/admin/inventory
router.get('/inventory', requireOwnerAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const [rawAccommodations, beds] = await Promise.all([
      Accommodation.find(),
      Bed.find().populate('accommodationId', 'name').sort({ bedNumber: 1 })
    ]);
    const accommodations = sortAccommodationsCanonical(rawAccommodations).map((acc) => ({
      ...acc.toObject(),
      slug: getCanonicalUnitSlug(acc)
    }));

    res.json({
      success: true,
      data: {
        accommodations,
        beds
      }
    });
  } catch (error: any) {
    handleServerError(res, error);
  }
});

// Detect image MIME strictly from binary magic bytes so spoofed extensions/MIME headers are rejected
const detectBinaryImageMime = (buf: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null => {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }
  return null;
};

// POST /api/admin/uploads/room-image — Persistent MongoDB image upload for authenticated OWNER only
router.post('/uploads/room-image', requireOwnerAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.owner || req.owner.role !== 'OWNER') {
      return res.status(403).json({ success: false, message: 'Only the property owner can upload room photos.' });
    }

    const parsed = RoomImageUploadSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: parsed.error.issues[0]?.message || 'Invalid room image upload payload.'
      });
    }

    const { filename, mimeType, dataBase64 } = parsed.data;
    const buffer = Buffer.from(dataBase64, 'base64');
    if (buffer.length === 0 || buffer.length > 4.5 * 1024 * 1024) {
      return res.status(400).json({ success: false, message: 'Uploaded image must be between 1 byte and 4.5 MB.' });
    }

    const detectedMime = detectBinaryImageMime(buffer);
    if (!detectedMime || detectedMime !== mimeType) {
      return res.status(400).json({
        success: false,
        message: 'Uploaded file signature does not match a valid JPEG, PNG, or WebP image.'
      });
    }

    const asset = await MediaAsset.create({
      filename: filename.replace(/[^a-zA-Z0-9._-]/g, '_'),
      contentType: detectedMime,
      data: buffer,
      sizeBytes: buffer.length,
      uploadedBy: req.owner.username
    });

    securityLogger.logAuth('OWNER_ROOM_PHOTO_UPLOADED', req, {
      username: req.owner.username,
      details: { mediaId: asset._id.toString(), sizeBytes: buffer.length, contentType: detectedMime }
    });

    return res.status(201).json({
      success: true,
      message: 'Room photo uploaded to persistent storage.',
      data: {
        mediaId: asset._id.toString(),
        url: `/api/accommodations/media/${asset._id.toString()}`,
        contentType: detectedMime,
        sizeBytes: buffer.length
      }
    });
  } catch (error: any) {
    handleServerError(res, error, 'Error storing uploaded room image.');
  }
});

// PUT /api/admin/accommodations/:id — Owner edits room description, amenities, cover photo & gallery
router.put('/accommodations/:id', requireOwnerAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.owner || req.owner.role !== 'OWNER') {
      return res.status(403).json({ success: false, message: 'Only the property owner can edit accommodation details.' });
    }

    const targetId = String(req.params.id || '').trim();
    const isObjId = mongoose.isValidObjectId(targetId);
    const unit = isObjId
      ? await Accommodation.findById(targetId)
      : await Accommodation.findOne({ slug: targetId.toLowerCase() });

    if (!unit) {
      return res.status(404).json({ success: false, message: 'Accommodation unit not found.' });
    }

    const parsed = AccommodationUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: parsed.error.issues[0]?.message || 'Invalid accommodation update payload.'
      });
    }

    const updates = parsed.data;
    if (updates.description !== undefined) unit.description = updates.description;
    if (updates.amenities !== undefined) {
      unit.amenities = Array.from(new Set(updates.amenities.map((a) => a.trim()).filter(Boolean)));
    }
    if (updates.images !== undefined) {
      unit.images = Array.from(new Set(updates.images));
    }
    if (updates.coverImage !== undefined) {
      unit.coverImage = updates.coverImage || undefined;
      if (updates.coverImage && !unit.images.includes(updates.coverImage)) {
        unit.images = [updates.coverImage, ...unit.images];
      }
    }
    if (updates.bathroomType !== undefined) unit.bathroomType = updates.bathroomType;
    if (updates.pricePerDay !== undefined) unit.pricePerDay = updates.pricePerDay;
    if (updates.active !== undefined) unit.active = updates.active;
    if (!unit.slug) unit.slug = getCanonicalUnitSlug(unit);

    await unit.save();

    securityLogger.logAuth('OWNER_ROOM_UPDATED', req, {
      username: req.owner.username,
      details: { accommodationId: unit._id.toString(), name: unit.name, slug: unit.slug }
    });

    return res.json({
      success: true,
      message: `${unit.name} details and photos saved.`,
      data: {
        ...unit.toObject(),
        slug: getCanonicalUnitSlug(unit)
      }
    });
  } catch (error: any) {
    handleServerError(res, error, 'Error updating accommodation details.');
  }
});

// PATCH /api/admin/inventory/toggle
router.patch('/inventory/toggle', requireOwnerAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { type, id } = req.body; // type: 'accommodation' | 'bed'

    if (!id || !mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'A valid inventory item ObjectId is required.' });
    }

    if (type === 'accommodation') {
      const item = await Accommodation.findById(id);
      if (!item) return res.status(404).json({ success: false, message: 'Room not found.' });
      item.active = !item.active;
      await item.save();
      return res.json({ success: true, message: `${item.name} availability toggled to ${item.active ? 'Active' : 'Disabled'}.`, data: item });
    } else if (type === 'bed') {
      const item = await Bed.findById(id);
      if (!item) return res.status(404).json({ success: false, message: 'Bed not found.' });
      item.active = !item.active;
      await item.save();
      return res.json({ success: true, message: `Bed ${item.bedNumber} availability toggled to ${item.active ? 'Active' : 'Disabled'}.`, data: item });
    }

    res.status(400).json({ success: false, message: 'Invalid item type.' });
  } catch (error: any) {
    handleServerError(res, error);
  }
});

// ----------------------------------------------------
// 5. PROPERTY SETTINGS
// ----------------------------------------------------

// GET /api/admin/settings
router.get('/settings', requireOwnerAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    let settings = await Settings.findOne();
    if (!settings) {
      settings = await Settings.create({});
    }
    res.json({ success: true, data: settings });
  } catch (error: any) {
    handleServerError(res, error);
  }
});

// PUT /api/admin/settings
router.put('/settings', requireOwnerAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const clientIp = getClientIp(req);
    const parsed = SettingsUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, message: parsed.error.issues[0]?.message || 'Invalid settings payload.' });
    }
    const validatedData = parsed.data;

    // 1. Role-Based Access Control: Only 'OWNER' can modify property settings and payment configuration
    if (!req.owner || req.owner.role !== 'OWNER') {
      securityLogger.securityAlert('PAYMENT_SETTINGS_UNAUTHORIZED_ATTEMPT', {
        ip: clientIp,
        username: req.owner?.username || 'UNKNOWN',
        details: { message: 'Non-owner account attempted to modify property or payment settings' }
      });
      await PaymentAuditLog.create({
        eventType: 'PAYMENT_SETTINGS_UNAUTHORIZED_ATTEMPT',
        severity: 'CRITICAL',
        performedBy: req.owner?.username || 'UNKNOWN',
        ip: clientIp,
        userAgent: req.headers['user-agent'],
        details: { message: 'Non-owner account attempted to modify settings' }
      });
      return res.status(403).json({
        success: false,
        message: 'Access forbidden: Only the primary property owner has authorization to modify property and payment configuration.'
      });
    }

    // 2. Step-up Authentication for Payment / UPI Configuration Changes
    const isChangingPaymentRouting = validatedData.upiId !== undefined || validatedData.upiName !== undefined;
    if (isChangingPaymentRouting) {
      const ownerRecord = await Owner.findById(req.owner._id).select('+passwordHash');
      if (!ownerRecord || !validatedData.currentPassword || !(await ownerRecord.comparePassword(validatedData.currentPassword))) {
        securityLogger.securityAlert('PAYMENT_SETTINGS_UNAUTHORIZED_ATTEMPT', {
          ip: clientIp,
          username: req.owner.username,
          details: { message: 'Step-up password authentication failed when updating UPI payment settings' }
        });
        await PaymentAuditLog.create({
          eventType: 'PAYMENT_SETTINGS_UNAUTHORIZED_ATTEMPT',
          severity: 'CRITICAL',
          performedBy: req.owner.username,
          ip: clientIp,
          userAgent: req.headers['user-agent'],
          details: { message: 'Step-up password authentication failed for UPI change' }
        });
        return res.status(403).json({
          success: false,
          message: 'Step-up authentication failed: Valid owner password is required to modify payment configuration.'
        });
      }
    }

    let settings = await Settings.findOne();
    const previousUpiId = settings?.upiId;

    // Exclude currentPassword from being persisted into Settings document
    const { currentPassword, ...settingsToSave } = validatedData;

    if (!settings) {
      settings = new Settings(settingsToSave);
    } else {
      Object.assign(settings, settingsToSave);
    }
    await settings.save();

    // 3. Log Tamper-Resistant Payment Audit Record
    await PaymentAuditLog.create({
      eventType: 'PAYMENT_SETTINGS_CHANGED',
      severity: isChangingPaymentRouting ? 'HIGH' : 'INFO',
      performedBy: req.owner.username,
      ip: clientIp,
      userAgent: req.headers['user-agent'],
      details: {
        changedKeys: Object.keys(settingsToSave),
        previousUpiId,
        newUpiId: validatedData.upiId
      }
    });

    // 4. Send Security Alert to Owner
    if (isChangingPaymentRouting) {
      await EmailService.sendSecurityAlert(
        req.owner.email || resolveOwnerAlertEmail(),
        'SECURITY ALERT: Payment & UPI Settings Updated',
        `Payment configuration was modified by owner "${req.owner.username}" from IP: ${clientIp}. If this was not you, please rotate your password immediately.`
      );
    }

    // Also update room prices if provided in request
    if (req.body.room1Price) {
      await Accommodation.updateOne({ name: /Room 1/i }, { pricePerDay: Number(req.body.room1Price) });
    }
    if (req.body.room2Price) {
      await Accommodation.updateOne({ name: /Room 2/i }, { pricePerDay: Number(req.body.room2Price) });
    }
    if (req.body.room3Price) {
      await Accommodation.updateOne({ name: /Room\s*3|Mini/i }, { pricePerDay: Number(req.body.room3Price) });
    }
    if (req.body.hallBedPrice) {
      await Accommodation.updateOne({ type: 'HALL' }, { pricePerDay: Number(req.body.hallBedPrice) });
      await Bed.updateMany({}, { pricePerDay: Number(req.body.hallBedPrice) });
    }

    res.json({ success: true, message: 'Property settings updated successfully.', data: settings });
  } catch (error: any) {
    handleServerError(res, error);
  }
});

export default router;
