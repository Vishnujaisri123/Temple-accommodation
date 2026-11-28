import { httpsEnforcer } from '../middleware/httpsEnforcer';
import { validateEnvironment } from '../config/envValidator';
import { getSecureMongooseOptions } from '../config/db';
import { sanitizeForLogging, securityLogger } from '../utils/securityLogger';
import {
  securityAuditMiddleware,
  getIpTrafficStats,
  clearIpTrafficStats
} from '../middleware/securityAuditMiddleware';

async function runDeploymentSecurityTests() {
  console.log('🚀 [Vadapalli Security] Starting Secure Deployment & Logging Tests...\n');
  let passedCount = 0;
  let failedCount = 0;

  function assert(condition: boolean, message: string) {
    if (condition) {
      console.log(`  ✅ PASS: ${message}`);
      passedCount++;
    } else {
      console.error(`  ❌ FAIL: ${message}`);
      failedCount++;
    }
  }

  const createMockResponse = () => {
    const res: any = {
      headers: {} as Record<string, string>,
      statusCode: 200,
      redirectUrl: null as string | null,
      redirectCode: null as number | null,
      listeners: {} as Record<string, Function[]>,
      setHeader(key: string, value: string) {
        this.headers[key.toLowerCase()] = value;
      },
      getHeader(key: string) {
        return this.headers[key.toLowerCase()];
      },
      redirect(codeOrUrl: number | string, url?: string) {
        if (typeof codeOrUrl === 'number') {
          this.redirectCode = codeOrUrl;
          this.redirectUrl = url || '';
        } else {
          this.redirectCode = 302;
          this.redirectUrl = codeOrUrl;
        }
      },
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(data: any) {
        this.body = data;
        return this;
      },
      on(event: string, callback: Function) {
        if (!this.listeners[event]) this.listeners[event] = [];
        this.listeners[event].push(callback);
      },
      emit(event: string) {
        if (this.listeners[event]) {
          for (const cb of this.listeners[event]) cb();
        }
      }
    };
    return res;
  };

  try {
    // ----------------------------------------------------
    // Scenario 1: HTTPS Enforcer & Security Headers
    // ----------------------------------------------------
    console.log('--- Scenario 1: HTTPS Enforcement & Transport Security ---');
    const originalEnv = process.env.NODE_ENV;

    // 1a: Test HTTP to HTTPS 301 permanent redirect in production
    process.env.NODE_ENV = 'production';
    const mockReqHttp: any = {
      headers: { host: 'api.vadapallitemple.com', 'x-forwarded-proto': 'http' },
      url: '/api/bookings/status/VAD-2026-00001',
      originalUrl: '/api/bookings/status/VAD-2026-00001',
      secure: false
    };
    const mockResHttp = createMockResponse();
    let nextCalled = false;

    httpsEnforcer(mockReqHttp, mockResHttp, () => { nextCalled = true; });
    assert(!nextCalled, 'Unencrypted HTTP request is halted before executing route handlers');
    assert(mockResHttp.redirectCode === 301, 'Issues permanent redirect (HTTP 301) to HTTPS');
    assert(
      mockResHttp.redirectUrl === 'https://api.vadapallitemple.com/api/bookings/status/VAD-2026-00001',
      'Redirect URL accurately targets HTTPS scheme and path'
    );

    // 1b: Test HTTPS request passes through and receives security headers
    const mockReqHttps: any = {
      headers: { host: 'api.vadapallitemple.com', 'x-forwarded-proto': 'https' },
      url: '/api/health',
      originalUrl: '/api/health',
      secure: true
    };
    const mockResHttps = createMockResponse();
    nextCalled = false;

    httpsEnforcer(mockReqHttps, mockResHttps, () => { nextCalled = true; });
    assert(nextCalled, 'Encrypted HTTPS traffic passes through successfully');

    // Verify HSTS (HTTP Strict Transport Security)
    const hsts = mockResHttps.getHeader('Strict-Transport-Security');
    assert(hsts && hsts.includes('max-age=63072000'), 'HSTS header enforces 2-year duration (63072000s)');
    assert(hsts && hsts.includes('includeSubDomains'), 'HSTS header applies to all subdomains');
    assert(hsts && hsts.includes('preload'), 'HSTS header includes preload directive for browser submission');

    // Verify MIME sniffing, Clickjacking, and XSS headers
    assert(mockResHttps.getHeader('X-Content-Type-Options') === 'nosniff', 'X-Content-Type-Options is nosniff');
    assert(mockResHttps.getHeader('X-Frame-Options') === 'DENY', 'X-Frame-Options is set to DENY');
    assert(mockResHttps.getHeader('X-XSS-Protection') === '1; mode=block', 'X-XSS-Protection enabled');
    assert(mockResHttps.getHeader('Referrer-Policy') === 'strict-origin-when-cross-origin', 'Referrer-Policy set to strict-origin');
    assert(mockResHttps.getHeader('Permissions-Policy') !== undefined, 'Permissions-Policy header is configured');
    assert(mockResHttps.getHeader('Content-Security-Policy') !== undefined, 'Content-Security-Policy header is configured');

    process.env.NODE_ENV = originalEnv;

    // ----------------------------------------------------
    // Scenario 2: Environment Security & Secret Invariant Validation
    // ----------------------------------------------------
    console.log('\n--- Scenario 2: Environment Secret Validation ---');
    const backupJwt = process.env.JWT_SECRET;
    const backupAdminPass = process.env.ADMIN_PASSWORD;
    const backupMongo = process.env.MONGO_URI;

    process.env.NODE_ENV = 'production';

    // 2a: Missing JWT_SECRET in production
    delete process.env.JWT_SECRET;
    process.env.ADMIN_PASSWORD = 'StrongCustomAdmin@2026!';
    process.env.MONGO_URI = 'mongodb+srv://user:pass@cluster.mongodb.net/prod?tls=true';
    let valResult = validateEnvironment();
    assert(!valResult.isValid, 'Fails validation when JWT_SECRET is missing in production');

    // 2b: Default placeholder JWT_SECRET in production
    process.env.JWT_SECRET = 'vadapalli-temple-secure-secret-key-2026';
    valResult = validateEnvironment();
    assert(!valResult.isValid, 'Fails validation when JWT_SECRET uses repository default placeholder');

    // 2c: Weak / short JWT_SECRET in production
    process.env.JWT_SECRET = 'too-short-secret';
    valResult = validateEnvironment();
    assert(!valResult.isValid, 'Fails validation when JWT_SECRET is less than 32 characters');

    // 2d: Default ADMIN_PASSWORD in production
    process.env.JWT_SECRET = 'a'.repeat(64);
    process.env.ADMIN_PASSWORD = 'Vadapalli@2026';
    valResult = validateEnvironment();
    assert(!valResult.isValid, 'Fails validation when ADMIN_PASSWORD uses default "Vadapalli@2026" in production');

    // 2e: Valid enterprise production configuration
    process.env.JWT_SECRET = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
    process.env.ADMIN_PASSWORD = 'StrongEnterpriseAdmin@2026#Secure!';
    process.env.MONGO_URI = 'mongodb+srv://db_admin:strong_pass@vadapalli.cluster.mongodb.net/prod?tls=true';
    valResult = validateEnvironment();
    assert(valResult.isValid, 'Accepts compliant 256-bit secrets and strong credentials in production');

    // Restore environment
    process.env.NODE_ENV = originalEnv;
    process.env.JWT_SECRET = backupJwt;
    process.env.ADMIN_PASSWORD = backupAdminPass;
    process.env.MONGO_URI = backupMongo;

    // ----------------------------------------------------
    // Scenario 3: Database Connection TLS/SSL Enforcement
    // ----------------------------------------------------
    console.log('\n--- Scenario 3: Database Connection Security Options ---');
    const atlasUri = 'mongodb+srv://vadapalli_admin:pass@cluster.mongodb.net/vadapalli?retryWrites=true';
    const srvOptions = getSecureMongooseOptions(atlasUri);
    assert(srvOptions.tls === true, 'Enforces TLS/SSL wire encryption for SRV connections');
    assert(srvOptions.tlsAllowInvalidCertificates === false, 'Strictly enforces valid TLS CA certificates');
    assert(srvOptions.maxPoolSize === 50, 'Sets connection pool maxPoolSize to 50');
    assert(srvOptions.serverSelectionTimeoutMS === 5000, 'Sets server selection timeout to 5000ms');

    // ----------------------------------------------------
    // Scenario 4: Security Logging & Sensitive Secret Redaction
    // ----------------------------------------------------
    console.log('\n--- Scenario 4: Structured Security Logging & Redaction ---');
    const unredactedPayload = {
      customerName: 'Sita Rama',
      phone: '9876543210',
      password: 'PlainSecretPassword123!',
      passwordHash: '$2b$12$abcdef...',
      token: 'jwt.token.here',
      authToken: 'cookie_token_here',
      phonepe_salt_key: '099eb0cd-02cf...',
      nested: {
        authorization: 'Bearer secret_token',
        publicField: 'safe_info'
      }
    };

    const sanitized = sanitizeForLogging(unredactedPayload);
    assert(sanitized.password === '[REDACTED_SECRET]', 'Redacts cleartext password field');
    assert(sanitized.passwordHash === '[REDACTED_SECRET]', 'Redacts password hash field');
    assert(sanitized.token === '[REDACTED_SECRET]', 'Redacts token field');
    assert(sanitized.phonepe_salt_key === '[REDACTED_SECRET]', 'Redacts payment gateway salt key');
    assert(sanitized.nested.authorization === '[REDACTED_SECRET]', 'Redacts nested authorization header');
    assert(sanitized.nested.publicField === 'safe_info', 'Preserves non-sensitive contextual metadata');

    // ----------------------------------------------------
    // Scenario 5: Anomaly Detection Telemetry
    // ----------------------------------------------------
    console.log('\n--- Scenario 5: Anomaly Detection & Suspicious Pattern Monitoring ---');
    clearIpTrafficStats();
    const testScannerIp = '203.0.113.45';

    // 5a: Endpoint Scanning (5 consecutive 404s)
    for (let i = 0; i < 5; i++) {
      const mockScanReq: any = {
        headers: { 'x-forwarded-for': testScannerIp, 'user-agent': 'VulnerabilityScanner/1.0' },
        originalUrl: `/probe-${i}.php`,
        path: `/probe-${i}.php`,
        method: 'GET'
      };
      const mockScanRes = createMockResponse();
      mockScanRes.statusCode = 404;

      securityAuditMiddleware(mockScanReq, mockScanRes, () => {});
      mockScanRes.emit('finish');
    }

    const scannerStats = getIpTrafficStats(testScannerIp);
    assert(scannerStats !== undefined, 'Records traffic statistics for requesting IP');
    assert(scannerStats?.notFoundTimestamps.length === 5, 'Tracks consecutive 404 error occurrences');
    assert(scannerStats?.hasAlertedScanner === true, 'Emits alert for endpoint scanning after threshold is reached');

    // 5b: Repeated IDOR / 403 Forbidden Detection
    const testIdorIp = '203.0.113.88';
    for (let i = 0; i < 3; i++) {
      const mockIdorReq: any = {
        headers: { 'x-forwarded-for': testIdorIp, 'user-agent': 'Mozilla/5.0' },
        originalUrl: `/api/bookings/VAD-2026-0000${i}/cancel`,
        path: `/api/bookings/VAD-2026-0000${i}/cancel`,
        method: 'POST'
      };
      const mockIdorRes = createMockResponse();
      mockIdorRes.statusCode = 403;

      securityAuditMiddleware(mockIdorReq, mockIdorRes, () => {});
      mockIdorRes.emit('finish');
    }

    const idorStats = getIpTrafficStats(testIdorIp);
    assert(idorStats?.forbiddenTimestamps.length === 3, 'Tracks 403 Forbidden occurrences');
    assert(idorStats?.hasAlertedIdor === true, 'Emits alert for suspicious IDOR enumeration behavior');

    clearIpTrafficStats();

    console.log('\n======================================================');
    console.log(`DEPLOYMENT SECURITY TEST SUMMARY: ${passedCount} Passed, ${failedCount} Failed`);
    console.log('======================================================\n');

    if (failedCount > 0) {
      process.exit(1);
    }
  } catch (error) {
    console.error('Test execution error:', error);
    process.exit(1);
  }
}

runDeploymentSecurityTests();
