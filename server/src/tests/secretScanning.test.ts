import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { sanitizeForLogging } from '../utils/securityLogger';
import { validateEnvironment } from '../config/envValidator';

// Test assertion helper
let passedCount = 0;
let failedCount = 0;

const assert = (condition: boolean, message: string) => {
  if (condition) {
    console.log(`  ✅ PASS: ${message}`);
    passedCount++;
  } else {
    console.error(`  ❌ FAIL: ${message}`);
    failedCount++;
    throw new Error(`Assertion failed: ${message}`);
  }
};

async function runSecretScanningAudit() {
  console.log('\n🔍 [Secret Scanning Audit] Starting Comprehensive Secrets & Credentials Audit...\n');

  const rootDir = path.resolve(__dirname, '../../..');
  const webSrcDir = path.resolve(rootDir, 'apps/web/src');
  const serverSrcDir = path.resolve(rootDir, 'server/src');

  // =========================================================================
  // Scenario 1: Git Tracked Files Audit (No Secrets Committed to Repo)
  // =========================================================================
  console.log('--- Scenario 1: Git Repository Secrets Audit ---');
  try {
    const trackedFiles = execSync('git ls-files', { cwd: rootDir, encoding: 'utf-8' }).split('\n').filter(Boolean);
    
    const committedEnvFiles = trackedFiles.filter(f => {
      const base = path.basename(f);
      return (base.startsWith('.env') || base.endsWith('.env')) && !base.endsWith('.example');
    });
    assert(committedEnvFiles.length === 0, 'No .env files containing real secrets are committed to git');

    const committedKeyFiles = trackedFiles.filter(f => {
      const ext = path.extname(f);
      return ['.pem', '.key', '.cert', '.crt', '.pfx', '.p12'].includes(ext);
    });
    assert(committedKeyFiles.length === 0, 'No private keys or SSL certificates (.pem, .key) are committed to git');
  } catch (err: any) {
    console.warn('  ⚠️ Note: git command not available or error running git ls-files:', err.message);
  }

  // =========================================================================
  // Scenario 2: Gitignore Enforcement for Secrets
  // =========================================================================
  console.log('\n--- Scenario 2: Gitignore Protection Rules ---');
  const rootGitignore = fs.readFileSync(path.resolve(rootDir, '.gitignore'), 'utf-8');
  assert(rootGitignore.includes('.env'), 'Root .gitignore excludes .env files');
  assert(rootGitignore.includes('*.pem'), 'Root .gitignore excludes private certificates and keys');

  const webGitignorePath = path.resolve(rootDir, 'apps/web/.gitignore');
  assert(fs.existsSync(webGitignorePath), 'Frontend apps/web/.gitignore exists');
  const webGitignore = fs.readFileSync(webGitignorePath, 'utf-8');
  assert(webGitignore.includes('.env'), 'Frontend apps/web/.gitignore explicitly excludes .env files');

  // =========================================================================
  // Scenario 3: Frontend Source Code Audit (apps/web/src)
  // =========================================================================
  console.log('\n--- Scenario 3: Frontend Zero-Secret Verification ---');
  
  const getFilesRecursively = (dir: string): string[] => {
    let results: string[] = [];
    const list = fs.readdirSync(dir);
    list.forEach(file => {
      const fullPath = path.join(dir, file);
      const stat = fs.statSync(fullPath);
      if (stat && stat.isDirectory()) {
        results = results.concat(getFilesRecursively(fullPath));
      } else if (stat.isFile() && (file.endsWith('.ts') || file.endsWith('.tsx') || file.endsWith('.js') || file.endsWith('.html'))) {
        results.push(fullPath);
      }
    });
    return results;
  };

  const webFiles = getFilesRecursively(webSrcDir);
  assert(webFiles.length > 0, `Scanned ${webFiles.length} frontend source files in apps/web/src`);

  let foundMongoInFrontend = false;
  let foundPhonePeSaltInFrontend = false;
  let foundMongooseImport = false;
  let foundBackendSecretEnv = false;

  const mongoPattern = /mongodb(\+srv)?:\/\//i;
  const phonepeSaltPattern = /099eb0cd-02cf-4e2a-8aca-3e6c6aff0399/i;

  for (const filePath of webFiles) {
    const content = fs.readFileSync(filePath, 'utf-8');

    if (mongoPattern.test(content)) {
      foundMongoInFrontend = true;
      console.error(`  ❌ Exposed MongoDB URI in: ${filePath}`);
    }

    if (phonepeSaltPattern.test(content)) {
      foundPhonePeSaltInFrontend = true;
      console.error(`  ❌ Exposed PhonePe Salt Key in: ${filePath}`);
    }

    if (content.includes("from 'mongoose'") || content.includes('require("mongoose")')) {
      foundMongooseImport = true;
      console.error(`  ❌ Direct Mongoose database driver in frontend: ${filePath}`);
    }

    // Check for process.env usage that leaks backend secret names
    if (/process\.env\.(JWT_SECRET|MONGO_URI|ADMIN_PASSWORD|PHONEPE_SALT_KEY)/.test(content)) {
      foundBackendSecretEnv = true;
      console.error(`  ❌ Backend secret accessed via process.env in frontend: ${filePath}`);
    }
  }

  assert(!foundMongoInFrontend, 'Frontend code contains zero hardcoded MongoDB connection strings or database URIs');
  assert(!foundPhonePeSaltInFrontend, 'Frontend code contains zero PhonePe gateway salt keys or payment secret hashes');
  assert(!foundMongooseImport, 'Frontend code never connects directly to database driver (uses REST API only)');
  assert(!foundBackendSecretEnv, 'Frontend code never references backend secret variables');

  // =========================================================================
  // Scenario 4: Frontend Environment Variable Safelist Audit
  // =========================================================================
  console.log('\n--- Scenario 4: Frontend Environment Variable Namespace Check ---');
  let nonViteEnvCount = 0;
  for (const filePath of webFiles) {
    const content = fs.readFileSync(filePath, 'utf-8');
    const matches = content.match(/import\.meta\.env\.([A-Z0-9_]+)/g);
    if (matches) {
      for (const match of matches) {
        const varName = match.replace('import.meta.env.', '');
        const isAllowed = varName.startsWith('VITE_') || ['BASE_URL', 'MODE', 'DEV', 'PROD', 'SSR'].includes(varName);
        if (!isAllowed) {
          console.error(`  ❌ Non-Vite variable in frontend: ${varName} in ${filePath}`);
          nonViteEnvCount++;
        }
      }
    }
  }
  assert(nonViteEnvCount === 0, 'All frontend environment variable lookups strictly use the VITE_ prefix or standard Vite build flags');

  // =========================================================================
  // Scenario 5: Server-Side Secret Validation & Fail-Fast Safeguards
  // =========================================================================
  console.log('\n--- Scenario 5: Server-Side Production Secret Guardrails ---');
  
  // Test that envValidator detects missing or default secrets in production
  const originalEnv = { ...process.env };
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.JWT_SECRET;
    delete process.env.MONGO_URI;
    process.env.ADMIN_PASSWORD = 'Vadapalli@2026'; // Default password

    const result = validateEnvironment();
    assert(!result.isValid, 'Server validation correctly rejects production boot when secrets are missing or default');
    assert(result.errors.some((e: string) => e.includes('JWT_SECRET')), 'Validation requires 256-bit secure JWT_SECRET in production');
    assert(result.errors.some((e: string) => e.includes('MONGO_URI')), 'Validation requires explicit MONGO_URI in production');
    assert(result.errors.some((e: string) => e.includes('ADMIN_PASSWORD')), 'Validation rejects default ADMIN_PASSWORD in production');
  } finally {
    process.env = originalEnv;
  }

  // =========================================================================
  // Scenario 6: Secret Redaction in Telemetry and Logs
  // =========================================================================
  console.log('\n--- Scenario 6: Telemetry Sanitization & Log Leak Prevention ---');
  const payloadWithSecrets = {
    username: 'admin',
    password: 'superSecretPassword123!',
    token: 'jwt.token.here',
    phonepe_salt_key: '099eb0cd-02cf-4e2a-8aca-3e6c6aff0399',
    razorpay_key_secret: 'rzp_secret_example_12345',
    razorpay_webhook_secret: 'whsec_example_67890',
    razorpay_signature: 'sig_hmac_example_abcde',
    authorization: 'Bearer secret_token',
    userNote: 'Devotee accommodation requested'
  };

  const sanitized = sanitizeForLogging(payloadWithSecrets);
  assert(sanitized.password === '[REDACTED_SECRET]', 'password field is redacted');
  assert(sanitized.token === '[REDACTED_SECRET]', 'token field is redacted');
  assert(sanitized.phonepe_salt_key === '[REDACTED_SECRET]', 'phonepe_salt_key is redacted');
  assert(sanitized.razorpay_key_secret === '[REDACTED_SECRET]', 'razorpay_key_secret is redacted');
  assert(sanitized.razorpay_webhook_secret === '[REDACTED_SECRET]', 'razorpay_webhook_secret is redacted');
  assert(sanitized.razorpay_signature === '[REDACTED_SECRET]', 'razorpay_signature is redacted');
  assert(sanitized.authorization === '[REDACTED_SECRET]', 'authorization header is redacted');
  assert(sanitized.userNote === 'Devotee accommodation requested', 'Non-sensitive data is preserved in logs');

  // =========================================================================
  // Scenario 7: Razorpay & Server Secret Hygiene in Frontend Codebase
  // =========================================================================
  console.log('\n--- Scenario 7: Razorpay Secret Leak Prevention Across Frontend ---');
  let foundRazorpaySecretInFrontend = false;
  for (const filePath of webFiles) {
    const content = fs.readFileSync(filePath, 'utf-8');
    if (
      /rzp_live_[A-Za-z0-9]{10,}/i.test(content) ||
      /RAZORPAY_KEY_SECRET|RAZORPAY_WEBHOOK_SECRET|RAZORPAY_LIVE_ENABLED/i.test(content)
    ) {
      console.error(`  ❌ Found Razorpay secret or server-only env reference in frontend: ${filePath}`);
      foundRazorpaySecretInFrontend = true;
    }
  }
  assert(!foundRazorpaySecretInFrontend, 'Frontend source never exposes Razorpay secret keys or server-only env vars');

  // =========================================================================
  // SUMMARY
  // =========================================================================
  console.log('\n======================================================');
  console.log(`SECRET SCANNING AUDIT SUMMARY: ${passedCount} Passed, ${failedCount} Failed`);
  console.log('======================================================\n');

  if (failedCount > 0) {
    process.exit(1);
  }
}

runSecretScanningAudit().catch(err => {
  console.error('Audit execution error:', err);
  process.exit(1);
});
