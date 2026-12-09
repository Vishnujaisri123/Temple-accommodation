import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import { connectDB } from './config/db';
import { enforceEnvironmentSecurity } from './config/envValidator';
import { httpsEnforcer, noCachePrivateMiddleware } from './middleware/httpsEnforcer';
import { securityAuditMiddleware } from './middleware/securityAuditMiddleware';
import { generalApiRateLimiter } from './middleware/rateLimiter';
import { securityLogger } from './utils/securityLogger';
import bookingRoutes from './routes/bookingRoutes';
import adminRoutes from './routes/adminRoutes';
import accommodationRoutes from './routes/accommodationRoutes';
import paymentRoutes from './routes/paymentRoutes';
import aiRoutes from './routes/aiRoutes';
import { quarantineMiddleware } from './middleware/abuseProtection';
import { sanitizationMiddleware } from './middleware/sanitizationMiddleware';
import { fileUploadSecurityMiddleware } from './middleware/fileUploadSecurity';
import { Accommodation } from './models/Accommodation';
import { Bed } from './models/Bed';
import { Owner } from './models/Owner';
import { Settings } from './models/Settings';

// 1. Enforce environment security invariants before server boots
enforceEnvironmentSecurity();

const app = express();

// 2. Trust first proxy (Reverse proxies like NGINX, Cloudflare, AWS ALB, Render, Vercel)
// Ensures req.secure and req.headers['x-forwarded-for'] are accurately resolved
app.set('trust proxy', 1);

// 3. Enforce HTTPS Redirection, HSTS Preload & Comprehensive Security Headers
app.use(httpsEnforcer);

// 4. IP Quarantine & Abuse Shield (Drops banned abusive IPs before processing)
app.use(quarantineMiddleware);

// 5. Security Audit & Anomaly Detection Telemetry Middleware
app.use(securityAuditMiddleware);

// 5. Strict CORS Policy
const allowedOrigins = [
  process.env.FRONTEND_URL,
  'https://temple-accommodation.vercel.app',
  'http://localhost:5173',
  'http://localhost:3000',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:3000'
].filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.indexOf(origin) !== -1 || process.env.NODE_ENV !== 'production') {
      callback(null, true);
    } else {
      securityLogger.warn('SECURITY_CONFIG_WARNING', {
        details: { message: `CORS origin blocked: ${origin}` }
      });
      callback(new Error('Blocked by CORS policy'));
    }
  },
  credentials: true
}));

app.use(cookieParser());
app.use(
  express.json({
    limit: '1mb',
    verify: (req: any, _res, buf) => {
      // Preserve exact raw payload buffer for Razorpay webhook HMAC-SHA256 verification
      req.rawBody = buf;
    }
  })
); // Defend against oversized JSON payloads

// 6. Strict File Upload & Path Traversal Guard
app.use(fileUploadSecurityMiddleware);

// 7. Strict Input Sanitization & Anti-Injection Defense (NoSQL, SQL, XSS, Command Injection)
app.use(sanitizationMiddleware);

// 8. General API Rate Limiter on all /api routes (100 req/min per IP)
app.use('/api', generalApiRateLimiter);

// 7. Seed Database if empty
const seedDB = async () => {
  const count = await Accommodation.countDocuments();
  if (count === 0) {
    console.log('Seeding initial accommodations...');
    const room1 = await Accommodation.create({ name: 'Room 1', type: 'PRIVATE_ROOM', description: 'Large private room with attached bathroom. Maximum 2 adults and up to 2 children below 15.', capacity: { adults: 2, children: 2 }, pricePerDay: 1000, bathroomType: 'Attached', active: true });
    const room2 = await Accommodation.create({ name: 'Room 2', type: 'PRIVATE_ROOM', description: 'Large private room with attached bathroom. Maximum 2 adults and up to 2 children below 15.', capacity: { adults: 2, children: 2 }, pricePerDay: 1000, bathroomType: 'Attached', active: true });
    const hall = await Accommodation.create({ name: 'Hall', type: 'HALL', description: 'Clean shared hall with normal/shared bathroom. 5 independent single beds.', capacity: { adults: 5, children: 0 }, pricePerDay: 300, bathroomType: 'Shared', active: true });
    
    // Seed beds for the hall
    for (let i = 1; i <= 5; i++) {
      await Bed.create({ accommodationId: hall._id, bedNumber: i, pricePerDay: 300, active: true });
    }
    console.log('Accommodations seeding complete.');
  }

  // Seed default Owner account or synchronize in development mode
  const targetUsername = (process.env.ADMIN_USERNAME || 'owner').toLowerCase();
  const targetEmail = (process.env.ADMIN_EMAIL || 'owner@vadapallitemple.com').toLowerCase();
  const configuredPassword = process.env.ADMIN_PASSWORD || (process.env.NODE_ENV === 'production' ? '' : 'Vadapalli@2026Secure!');

  const existingOwner = await Owner.findOne({
    $or: [{ username: targetUsername }, { email: targetEmail }]
  }).select('+passwordHash');

  if (!existingOwner) {
    console.log('Seeding initial default Owner account...');
    if (!configuredPassword) {
      console.error('CRITICAL: Cannot seed initial owner without ADMIN_PASSWORD configured in production environment variables.');
      return;
    }
    const passwordHash = await bcrypt.hash(configuredPassword, 12);
    await Owner.create({
      username: targetUsername,
      email: targetEmail,
      passwordHash,
      role: 'OWNER',
      isEmailVerified: true,
      failedLoginAttempts: 0
    });
    console.log(`Default owner created: username="${targetUsername}"`);
  } else {
    // Ensure existing owner has email verified
    if (!existingOwner.isEmailVerified) {
      existingOwner.isEmailVerified = true;
    }

    // In development mode, synchronize the owner password with server/.env and clear any failed attempt lockouts
    if (process.env.NODE_ENV !== 'production' && configuredPassword) {
      const isMatch = await bcrypt.compare(configuredPassword, existingOwner.passwordHash);
      if (!isMatch || (existingOwner.failedLoginAttempts && existingOwner.failedLoginAttempts > 0) || existingOwner.lockUntil) {
        existingOwner.passwordHash = await bcrypt.hash(configuredPassword, 12);
        existingOwner.failedLoginAttempts = 0;
        existingOwner.lockUntil = undefined;
        await existingOwner.save();
        console.log(`✅ Owner credentials synchronized with server/.env and failed attempt counter reset (username: "${existingOwner.username}").`);
      }
    }
  }

  // Seed default Settings if not existing
  const settingsCount = await Settings.countDocuments();
  if (settingsCount === 0) {
    await Settings.create({
      propertyName: 'Vadapalli Sri Venkateswara Swamy Accommodation',
      phone: '+91 8555085539',
      whatsapp: '+91 8555085539',
      address: 'Near Sri Venkateswara Swamy Temple, Vadapalli, Dr. B.R. Ambedkar Konaseema District, Andhra Pradesh 533237',
      mapUrl: 'https://maps.google.com/?q=Vadapalli+Venkateswara+Swamy+Temple',
      gstEnabled: true,
      gstPercent: 12,
      upiId: 'vadapalli@upi',
      upiName: 'Vadapalli Temple Accommodation'
    });
    console.log('Default settings seeded with 12% GST enabled.');
  } else {
    // Ensure active settings enforce GST enabled
    await Settings.updateOne(
      { $or: [{ gstEnabled: false }, { gstPercent: 0 }, { gstPercent: { $exists: false } }] },
      { $set: { gstEnabled: true, gstPercent: 12 } }
    );
  }
};

// 8. Connect to MongoDB and seed (only if not running under a unit test worker)
if (process.env.NODE_ENV !== 'test') {
  connectDB().then(() => seedDB());
}

// 9. API Routes
app.use('/api/accommodations', accommodationRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/admin', noCachePrivateMiddleware, adminRoutes);
app.use('/api/payments', noCachePrivateMiddleware, paymentRoutes);
app.use('/api/ai', aiRoutes);

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV || 'development'
  });
});

// 10. Handle unknown API endpoints (404)
app.use('/api/*', (req, res) => {
  res.status(404).json({
    success: false,
    message: `API endpoint '${req.originalUrl}' does not exist.`
  });
});

// 11. Centralized Error Handling Middleware (Sanitizes stack traces in production)
app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
  const statusCode = err.status || err.statusCode || 500;
  securityLogger.logApiError(req, statusCode, err);

  const isProduction = process.env.NODE_ENV === 'production';
  res.status(statusCode).json({
    success: false,
    message: isProduction && statusCode >= 500 
      ? 'An internal server error occurred. Please try again later.' 
      : err.message || 'Internal server error'
  });
});

const PORT = process.env.PORT || 5000;

if (process.env.NODE_ENV !== 'test') {
  app.listen(PORT, () => {
    console.log(`🔒 Vadapalli Accommodation server running securely on port ${PORT}`);
  });
}

export default app;
