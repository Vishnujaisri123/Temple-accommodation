import { sanitizeData, escapeRegex, isValidObjectId, isValidBookingId, sanitizationMiddleware } from '../middleware/sanitizationMiddleware';
import { fileUploadSecurityMiddleware, isSafeFilename, DANGEROUS_FILE_EXTENSIONS } from '../middleware/fileUploadSecurity';
import {
  BookingRequestSchema,
  AdminLoginSchema,
  AdminRegisterSchema,
  SettingsUpdateSchema,
  PaymentSubmissionSchema
} from '@vadapalli/validation';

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

const createMockResponse = () => {
  const res: any = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: null as any,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(data: any) {
      this.body = data;
      return this;
    },
    setHeader(key: string, val: string) {
      this.headers[key] = val;
      return this;
    }
  };
  return res;
};

async function runInputValidationSecurityTests() {
  console.log('\n🛡️ [Input Validation & Sanitization] Starting Comprehensive Security Audit...\n');

  // =========================================================================
  // Scenario 1: NoSQL & Query Injection Defense
  // =========================================================================
  console.log('--- Scenario 1: NoSQL / Query Injection Defense ---');

  // 1.1: Reject '$where' injection
  const wherePayload = { username: 'admin', query: { $where: 'sleep(5000)' } };
  const whereResult = sanitizeData(wherePayload);
  assert(!!whereResult.error && whereResult.error.includes('$where'), 'Strictly rejects $where operator injection');

  // 1.2: Reject '$gt' injection in authentication payload
  const gtPayload = { username: { $gt: '' }, password: { $gt: '' } };
  const gtResult = sanitizeData(gtPayload);
  assert(!!gtResult.error && gtResult.error.includes('$gt'), 'Strictly rejects $gt operator injection in auth body');

  // 1.3: Reject '$ne' operator injection
  const nePayload = { bookingId: { $ne: null } };
  const neResult = sanitizeData(nePayload);
  assert(!!neResult.error && neResult.error.includes('$ne'), 'Strictly rejects $ne operator injection in body');

  // 1.4: Reject dotted keys (field path traversal / object injection)
  const dottedPayload = { 'profile.role': 'SUPER_ADMIN' };
  const dottedResult = sanitizeData(dottedPayload);
  assert(!!dottedResult.error && dottedResult.error.includes('.'), 'Strictly rejects dotted key injection');

  // 1.5: Middleware rejects nested object query parameter injection
  const mockReqNoSql: any = {
    query: { bookingId: { $ne: 'VAD-2026-00001' } },
    params: {},
    body: {}
  };
  const mockResNoSql = createMockResponse();
  let nextCalledNoSql = false;
  sanitizationMiddleware(mockReqNoSql, mockResNoSql, () => { nextCalledNoSql = true; });
  assert(!nextCalledNoSql && mockResNoSql.statusCode === 400, 'Middleware blocks query parameter object injection (?bookingId[$ne]=...) with HTTP 400');

  // =========================================================================
  // Scenario 2: Command Injection Defense
  // =========================================================================
  console.log('\n--- Scenario 2: Command Injection Defense ---');

  // 2.1: Semicolon command execution
  const cmdSemi = { search: 'pilgrim; rm -rf /' };
  const resSemi = sanitizeData(cmdSemi);
  assert(!!resSemi.error && resSemi.error.includes('command injection'), 'Detects and blocks semicolon command chaining ("; rm -rf /")');

  // 2.2: Pipe command execution
  const cmdPipe = { name: 'Devotee | cat /etc/passwd' };
  const resPipe = sanitizeData(cmdPipe);
  assert(!!resPipe.error && resPipe.error.includes('command injection'), 'Detects and blocks piped command injection ("| cat /etc/passwd")');

  // 2.3: Subshell command substitution
  const cmdSub = { note: '$(whoami)' };
  const resSub = sanitizeData(cmdSub);
  assert(!!resSub.error && resSub.error.includes('command injection'), 'Detects and blocks subshell substitution ("$(whoami)")');

  // 2.4: Backtick command substitution
  const cmdBacktick = { note: '`id`' };
  const resBacktick = sanitizeData(cmdBacktick);
  assert(!!resBacktick.error && resBacktick.error.includes('command injection'), 'Detects and blocks backtick command substitution ("`id`")');

  // 2.5: Redirection to /dev
  const cmdDev = { output: 'payload > /dev/null' };
  const resDev = sanitizeData(cmdDev);
  assert(!!resDev.error && resDev.error.includes('command injection'), 'Detects and blocks output redirection to /dev');

  // =========================================================================
  // Scenario 3: Script Injection (XSS & HTML Injection) Defense
  // =========================================================================
  console.log('\n--- Scenario 3: Script Injection (XSS & HTML) Defense ---');

  // 3.1: <script> tag injection
  const xssScript = { name: 'John <script>alert("XSS")</script>' };
  const resScript = sanitizeData(xssScript);
  assert(!!resScript.error && resScript.error.includes('script injection'), 'Detects and blocks <script> tag injection');

  // 3.2: <iframe> tag injection
  const xssIframe = { address: '<iframe src="http://attacker.com/evil"></iframe>' };
  const resIframe = sanitizeData(xssIframe);
  assert(!!resIframe.error && resIframe.error.includes('script injection'), 'Detects and blocks <iframe> tag injection');

  // 3.3: Inline event handler injection (onerror=)
  const xssHandler = { note: '<img src=x onerror=fetch("http://attacker.com")>' };
  const resHandler = sanitizeData(xssHandler);
  assert(!!resHandler.error && resHandler.error.includes('script injection'), 'Detects and blocks inline event handler (onerror=) injection');

  // 3.4: javascript: pseudo-protocol URI
  const xssJsUri = { mapUrl: 'javascript:alert(document.cookie)' };
  const resJsUri = sanitizeData(xssJsUri);
  assert(!!resJsUri.error && resJsUri.error.includes('script injection'), 'Detects and blocks javascript: URI pseudo-protocol');

  // 3.5: data:text/html protocol
  const xssDataUri = { link: 'data:text/html,<script>alert(1)</script>' };
  const resDataUri = sanitizeData(xssDataUri);
  assert(!!resDataUri.error && resDataUri.error.includes('script injection'), 'Detects and blocks data:text/html URI injection');

  // 3.6: HTML tag stripping on benign text
  const textWithTags = { note: '<b>Vadapalli</b> Temple <i>Visit</i>' };
  const resClean = sanitizeData(textWithTags);
  assert(!resClean.error && resClean.sanitized.note === 'Vadapalli Temple Visit', 'Cleanly strips HTML tags from user text input');

  // =========================================================================
  // Scenario 4: Path Traversal Defense
  // =========================================================================
  console.log('\n--- Scenario 4: Path Traversal Defense ---');

  // 4.1: UNIX path traversal
  const pathUnix = { file: '../../../etc/shadow' };
  const resUnix = sanitizeData(pathUnix);
  assert(!!resUnix.error && resUnix.error.includes('Path traversal'), 'Detects and blocks UNIX path traversal ("../../../")');

  // 4.2: Windows path traversal
  const pathWin = { file: '..\\..\\windows\\system32\\cmd.exe' };
  const resWin = sanitizeData(pathWin);
  assert(!!resWin.error && resWin.error.includes('Path traversal'), 'Detects and blocks Windows path traversal ("..\\..\\")');

  // 4.3: URL-encoded path traversal
  const pathEncoded = { file: '%2e%2e%2f%2e%2e%2fconfig.json' };
  const resEncoded = sanitizeData(pathEncoded);
  assert(!!resEncoded.error && resEncoded.error.includes('Path traversal'), 'Detects and blocks URL-encoded path traversal ("%2e%2e%2f")');

  // =========================================================================
  // Scenario 5: ReDoS Defense (Regular Expression Sanitization)
  // =========================================================================
  console.log('\n--- Scenario 5: ReDoS Prevention ---');

  const dangerousPattern = '((a+)+)+$';
  const escapedPattern = escapeRegex(dangerousPattern);
  assert(escapedPattern === '\\(\\(a\\+\\)\\+\\)\\+\\$', 'escapeRegex safely escapes nested quantifier metacharacters');

  const start = Date.now();
  const safeRegex = new RegExp(escapedPattern);
  safeRegex.test('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!');
  const elapsed = Date.now() - start;
  assert(elapsed < 10, 'ReDoS search pattern executes in under 10ms without catastrophic backtracking');

  // =========================================================================
  // Scenario 6: Unsafe File Upload Security
  // =========================================================================
  console.log('\n--- Scenario 6: Unsafe File Upload Security ---');

  // 6.1: Reject multipart upload on non-upload route
  const mockUploadReq: any = {
    headers: { 'content-type': 'multipart/form-data; boundary=---------------------------974767299852498929531610575' },
    originalUrl: '/api/bookings',
    ip: '198.51.100.5'
  };
  const mockUploadRes = createMockResponse();
  let uploadNextCalled = false;

  fileUploadSecurityMiddleware(mockUploadReq, mockUploadRes, () => { uploadNextCalled = true; });
  assert(!uploadNextCalled && mockUploadRes.statusCode === 415, 'Rejects unexpected multipart/form-data with HTTP 415 Unsupported Media Type');

  // 6.2: Detect dangerous executable extensions
  assert(!isSafeFilename('webshell.php').safe, 'isSafeFilename blocks PHP webshell');
  assert(!isSafeFilename('payload.exe').safe, 'isSafeFilename blocks Windows executable');
  assert(!isSafeFilename('exploit.sh').safe, 'isSafeFilename blocks Linux shell script');
  assert(!isSafeFilename('malicious.svg').safe, 'isSafeFilename blocks SVG with embedded XML scripts');
  assert(!isSafeFilename('phishing.html').safe, 'isSafeFilename blocks HTML upload');

  // 6.3: Detect path traversal in filename
  assert(!isSafeFilename('../../secret.jpg').safe, 'isSafeFilename blocks path traversal in filenames');

  // 6.4: Detect null byte injection in filename
  assert(!isSafeFilename('shell.php\0.jpg').safe, 'isSafeFilename blocks null byte extension bypass');

  // 6.5: Allow clean image filename
  assert(isSafeFilename('devotee_id.jpg').safe, 'isSafeFilename permits legitimate image filename');

  // =========================================================================
  // Scenario 7: Strict Input Types & Schema Enforcement
  // =========================================================================
  console.log('\n--- Scenario 7: Strict Schema Validation & Type Enforcement ---');

  // 7.1: Rejects booking with special characters in customerName
  const invalidNameBooking = {
    customerName: 'Devotee <script>alert(1)</script>',
    phone: '9876543210',
    address: 'Near Temple Vadapalli',
    checkIn: new Date(Date.now() + 86400000).toISOString(),
    checkOut: new Date(Date.now() + 172800000).toISOString(),
    adults: 2,
    children: 0,
    childrenAges: [],
    accommodationType: 'PRIVATE_ROOM',
    accommodationId: '507f1f77bcf86cd799439011',
    policyAccepted: true
  };
  const nameParseResult = BookingRequestSchema.safeParse(invalidNameBooking);
  assert(!nameParseResult.success, 'Rejects booking request when customerName contains script markup');

  // 7.2: Rejects booking with HTML in address
  const invalidAddressBooking = {
    ...invalidNameBooking,
    customerName: 'Suresh Kumar',
    address: 'Street <style>body{display:none}</style>'
  };
  const addressParseResult = BookingRequestSchema.safeParse(invalidAddressBooking);
  assert(!addressParseResult.success, 'Rejects booking request when address contains HTML markup');

  // 7.3: Rejects invalid accommodationId (not a 24-char ObjectId)
  const invalidAccIdBooking = {
    ...invalidNameBooking,
    customerName: 'Suresh Kumar',
    address: 'Temple Road, Vadapalli',
    accommodationId: 'invalid-non-hex-id-123'
  };
  const accIdParseResult = BookingRequestSchema.safeParse(invalidAccIdBooking);
  assert(!accIdParseResult.success, 'Rejects booking request when accommodationId is not a valid 24-character ObjectId');

  // 7.4: Strict schema rejects extra undeclared fields (.strict())
  const extraFieldsBooking = {
    ...invalidNameBooking,
    customerName: 'Suresh Kumar',
    address: 'Temple Road, Vadapalli',
    accommodationId: '507f1f77bcf86cd799439011',
    adminRole: 'SUPER_ADMIN', // Injected extra property!
    bookingStatus: 'CONFIRMED'  // Injected extra property!
  };
  const strictParseResult = BookingRequestSchema.safeParse(extraFieldsBooking);
  assert(!strictParseResult.success, 'Zod .strict() rejects requests containing unexpected or injected fields');

  // 7.5: Rejects invalid phone numbers (e.g. 8 digits or letters)
  const invalidPhoneBooking = {
    ...invalidNameBooking,
    customerName: 'Suresh Kumar',
    address: 'Temple Road, Vadapalli',
    phone: '98765' // Only 5 digits
  };
  const phoneParseResult = BookingRequestSchema.safeParse(invalidPhoneBooking);
  assert(!phoneParseResult.success, 'Rejects booking with malformed phone number');

  // 7.6: Valid booking passes strict validation
  const validBooking = {
    customerName: 'Suresh Kumar',
    phone: '9876543210',
    address: 'Near Sri Venkateswara Swamy Temple, Vadapalli',
    checkIn: new Date(Date.now() + 86400000).toISOString(),
    checkOut: new Date(Date.now() + 172800000).toISOString(),
    adults: 2,
    children: 0,
    childrenAges: [],
    accommodationType: 'PRIVATE_ROOM',
    accommodationId: '507f1f77bcf86cd799439011',
    policyAccepted: true
  };
  const validParseResult = BookingRequestSchema.safeParse(validBooking);
  assert(validParseResult.success, 'Clean legitimate booking payload passes strict schema validation');

  // 7.7: Settings update rejects javascript: in mapUrl
  const invalidSettings = {
    propertyName: 'Temple Inn',
    mapUrl: 'javascript:alert(1)' // Malicious protocol
  };
  const settingsResult = SettingsUpdateSchema.safeParse(invalidSettings);
  assert(!settingsResult.success, 'SettingsUpdateSchema strictly rejects javascript: protocol in mapUrl');

  // 7.8: Payment UTR submission validates alphanumeric format
  assert(PaymentSubmissionSchema.safeParse({ paymentReference: 'UPI-REF-123456789' }).success, 'Valid payment UTR reference is accepted');
  assert(PaymentSubmissionSchema.safeParse({ paymentReference: 'TEST-UTR-12345', token: 'sample-token-abc' }).success, 'Payment reference with ownership token is accepted');
  assert(PaymentSubmissionSchema.safeParse({ utrReference: 'UTR12345678', verifyPhone: '9876543210' }).success, 'UTR reference with devotee phone is accepted');
  assert(!PaymentSubmissionSchema.safeParse({ paymentReference: 'REF<script>123</script>' }).success, 'Payment UTR with script injection is rejected');

  // 7.9: ID format validators
  assert(isValidObjectId('507f1f77bcf86cd799439011'), 'isValidObjectId correctly validates 24-character hexadecimal ObjectId');
  assert(!isValidObjectId('not-an-object-id'), 'isValidObjectId rejects non-hexadecimal identifier');
  assert(isValidBookingId('VAD-2026-00001'), 'isValidBookingId correctly validates Vadapalli booking ID format');
  assert(!isValidBookingId('MALICIOUS_ID'), 'isValidBookingId rejects malformed booking identifier');

  // =========================================================================
  // SUMMARY
  // =========================================================================
  console.log('\n======================================================');
  console.log(`INPUT VALIDATION TEST SUMMARY: ${passedCount} Passed, ${failedCount} Failed`);
  console.log('======================================================\n');

  if (failedCount > 0) {
    process.exit(1);
  }
}

runInputValidationSecurityTests().catch(err => {
  console.error('Test suite error:', err);
  process.exit(1);
});
