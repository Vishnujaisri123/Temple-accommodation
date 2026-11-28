import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { Owner, IOwner } from '../models/Owner';
import { getJwtSecret } from '../utils/security';

export interface AuthenticatedRequest extends Request {
  owner?: IOwner;
}

interface JwtPayload {
  id: string;
  username: string;
  role: string;
  iat: number;
  exp: number;
}

export const requireOwnerAuth = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    let token: string | undefined;

    // 1. Check HTTP-Only secure cookie first
    if (req.cookies && req.cookies.auth_token) {
      token = req.cookies.auth_token;
    }
    // 2. Check Authorization Bearer header
    else if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
      token = req.headers.authorization.split(' ')[1];
    }

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required. No authorization session found.'
      });
    }

    // Verify token cryptographic signature and expiration
    const secret = getJwtSecret();
    const decoded = jwt.verify(token, secret) as JwtPayload;

    if (!decoded || (decoded.role !== 'OWNER' && decoded.role !== 'ADMIN')) {
      return res.status(403).json({
        success: false,
        message: 'Access forbidden: Insufficient administrative privileges.'
      });
    }

    // Retrieve owner from database
    const owner = await Owner.findById(decoded.id);
    if (!owner) {
      return res.status(401).json({
        success: false,
        message: 'Authorized owner account no longer exists or has been deactivated.'
      });
    }

    // Check account lockout
    if (owner.isLocked()) {
      return res.status(403).json({
        success: false,
        message: 'Account is temporarily locked due to repeated failed logins. Access denied.'
      });
    }

    // Verify token was not issued before a password change or reset (token invalidation)
    if (owner.isPasswordChangedAfter(decoded.iat)) {
      // Clear invalid cookie
      res.clearCookie('auth_token', {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'strict',
        path: '/'
      });
      return res.status(401).json({
        success: false,
        message: 'Your password was recently updated. Previous session invalidated. Please log in again.'
      });
    }

    req.owner = owner;
    next();
  } catch (error: any) {
    if (error.name === 'TokenExpiredError') {
      res.clearCookie('auth_token', {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'strict',
        path: '/'
      });
      return res.status(401).json({
        success: false,
        message: 'Your session has expired. Please sign in again.'
      });
    }
    return res.status(401).json({
      success: false,
      message: 'Invalid or malformed authorization token.'
    });
  }
};

/**
 * Strict Owner Authorization: Requires strictly role === 'OWNER'.
 * Ordinary 'ADMIN' or 'STAFF' accounts cannot access routes protected by this middleware.
 */
export const requireStrictOwner = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  if (!req.owner || req.owner.role !== 'OWNER') {
    return res.status(403).json({
      success: false,
      message: 'Access forbidden: Only the primary property owner has authorization for this sensitive operation.'
    });
  }
  next();
};
