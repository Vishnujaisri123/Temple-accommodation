import { securityLogger } from '../utils/securityLogger';
import { validatePasswordStrength } from '../utils/security';

export interface EnvValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
}

export const validateEnvironment = (): EnvValidationResult => {
  const isProduction = process.env.NODE_ENV === 'production';
  const errors: string[] = [];
  const warnings: string[] = [];

  // 1. JWT_SECRET Validation
  const jwtSecret = process.env.JWT_SECRET;
  const INSECURE_DEFAULT_JWT = 'vadapalli-temple-secure-secret-key-2026';

  if (!jwtSecret) {
    if (isProduction) {
      errors.push('CRITICAL: JWT_SECRET environment variable is missing in production. Application will not start without a cryptographically secure 256-bit secret.');
    } else {
      warnings.push('NOTICE: JWT_SECRET is not set; using an ephemeral 256-bit runtime random key.');
    }
  } else if (jwtSecret.trim() === INSECURE_DEFAULT_JWT) {
    if (isProduction) {
      errors.push('CRITICAL: JWT_SECRET is using the known default insecure repository placeholder key in production.');
    } else {
      warnings.push('WARNING: JWT_SECRET is using the default placeholder secret.');
    }
  } else if (jwtSecret.trim().length < 32) {
    if (isProduction) {
      errors.push(`CRITICAL: JWT_SECRET must be at least 32 characters long (256 bits) for cryptographic security. Provided secret length: ${jwtSecret.trim().length}.`);
    } else {
      warnings.push('WARNING: JWT_SECRET is shorter than 32 characters.');
    }
  }

  // 2. MONGO_URI Validation
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    if (isProduction) {
      errors.push('CRITICAL: MONGO_URI environment variable is missing in production. Direct database configuration is required.');
    } else {
      warnings.push('NOTICE: MONGO_URI is not set; running local in-memory MongoDB replica set.');
    }
  } else {
    const isSrv = mongoUri.startsWith('mongodb+srv://');
    const hasTls = mongoUri.includes('ssl=true') || mongoUri.includes('tls=true') || isSrv;
    if (isProduction && !hasTls) {
      warnings.push('SECURITY WARNING: MONGO_URI does not explicitly enforce TLS/SSL encryption over the wire.');
    }
  }

  // 3. ADMIN_PASSWORD Validation
  const adminPassword = process.env.ADMIN_PASSWORD;
  const DEFAULT_ADMIN_PASSWORD = 'Vadapalli@2026';
  if (isProduction) {
    if (!adminPassword || adminPassword === DEFAULT_ADMIN_PASSWORD) {
      errors.push('CRITICAL: Default ADMIN_PASSWORD ("Vadapalli@2026") cannot be used in production. A strong custom administrative password must be configured in secrets.');
    } else {
      const passwordCheck = validatePasswordStrength(adminPassword);
      if (!passwordCheck.valid) {
        errors.push(`CRITICAL: ADMIN_PASSWORD fails complexity requirements: ${passwordCheck.message}`);
      }
    }
  }

  // 4. FRONTEND_URL & BACKEND_URL (HTTPS Enforcement)
  const frontendUrl = process.env.FRONTEND_URL;
  if (isProduction && frontendUrl && !frontendUrl.startsWith('https://')) {
    warnings.push(`SECURITY WARNING: FRONTEND_URL (${frontendUrl}) does not use HTTPS. Production traffic must be served over HTTPS.`);
  }

  const backendUrl = process.env.BACKEND_URL;
  if (isProduction && backendUrl && !backendUrl.startsWith('https://')) {
    warnings.push(`SECURITY WARNING: BACKEND_URL (${backendUrl}) does not use HTTPS.`);
  }

  // 5. PhonePe Gateway Secret Integrity
  const phonepeEnv = process.env.PHONEPE_ENV;
  const merchantId = process.env.PHONEPE_MERCHANT_ID;
  const saltKey = process.env.PHONEPE_SALT_KEY;
  if (phonepeEnv === 'PROD') {
    if (!merchantId || merchantId === 'PGTESTPAYUAT') {
      errors.push('CRITICAL: Production PhonePe merchant ID is missing or set to the UAT test ID (PGTESTPAYUAT).');
    }
    if (!saltKey || saltKey === '099eb0cd-02cf-4e2a-8aca-3e6c6aff0399') {
      errors.push('CRITICAL: Production PhonePe salt key is missing or set to the public sandbox key.');
    }
  }

  // 6. Razorpay Gateway Mode, Test-Only Lock & Preview/Production Separation
  const appEnv = (process.env.APP_ENV || process.env.VERCEL_ENV || process.env.NODE_ENV || 'development').toLowerCase();
  const razorpayMode = (process.env.RAZORPAY_MODE || 'TEST').toUpperCase();
  const razorpayLiveEnabled = process.env.RAZORPAY_LIVE_ENABLED === 'true';
  const rzpKeyId = process.env.RAZORPAY_KEY_ID || '';

  if (razorpayMode === 'LIVE' && !razorpayLiveEnabled) {
    errors.push('CRITICAL: RAZORPAY_MODE=LIVE is disallowed while RAZORPAY_LIVE_ENABLED is not explicitly set to true.');
  }
  if (appEnv === 'preview') {
    if (razorpayLiveEnabled || razorpayMode === 'LIVE' || rzpKeyId.startsWith('rzp_live_')) {
      errors.push('CRITICAL: Preview deployments must never use live Razorpay keys or enable live charges.');
    }
    if (mongoUri && mongoUri.includes('vadapalli_prod')) {
      errors.push('CRITICAL: Preview environment must use a separate preview database, never the production database (vadapalli_prod).');
    }
  }
  if (razorpayMode === 'TEST' && rzpKeyId.startsWith('rzp_live_')) {
    errors.push('CRITICAL: Live Razorpay key ID (rzp_live_*) cannot be configured when RAZORPAY_MODE=TEST.');
  }

  const isValid = errors.length === 0;

  return { isValid, errors, warnings };
};

/**
 * Asserts environment health on server startup.
 * Halts execution immediately if critical security invariants are violated in production.
 */
export const enforceEnvironmentSecurity = () => {
  const { isValid, errors, warnings } = validateEnvironment();

  for (const warning of warnings) {
    securityLogger.warn('SECURITY_CONFIG_WARNING', { details: { message: warning } });
  }

  if (!isValid) {
    for (const error of errors) {
      securityLogger.error('SECURITY_CONFIG_WARNING', { details: { error } });
    }
    console.error('\n🛑 SERVER HALTED: Environment security validation failed with critical errors. Please resolve secrets configuration before deploying.');
    if (process.env.NODE_ENV === 'production') {
      process.exit(1);
    }
  }
};
