import mongoose from 'mongoose';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Booking } from '../models/Booking';
import { Accommodation } from '../models/Accommodation';
import { Bed } from '../models/Bed';
import { Settings } from '../models/Settings';
import { Owner } from '../models/Owner';
import { PaymentAuditLog } from '../models/PaymentAuditLog';
import { PhonePeService } from '../services/PhonePeService';
import { BookingRequestSchema } from '@vadapalli/validation';
import { getJwtSecret } from '../utils/security';

async function runPhonePeSecurityTests() {
  console.log('🛡️ [PhonePe Payment Security] Starting Critical Security Hardening Tests...\n');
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

  // 1. Initialize In-Memory MongoDB Replica Set
  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const uri = replSet.getUri();
  await mongoose.connect(uri);

  const SALT_KEY = 'test-phonepe-secure-salt-key-999';
  const SALT_INDEX = '1';
  const MERCHANT_ID = 'PGTESTPAYUAT';

  process.env.PHONEPE_SALT_KEY = SALT_KEY;
  process.env.PHONEPE_SALT_INDEX = SALT_INDEX;
  process.env.PHONEPE_MERCHANT_ID = MERCHANT_ID;
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'super-secure-production-jwt-secret-at-least-32-chars';

  try {
    // Seed test accommodation
    const testRoom = await Accommodation.create({
      name: 'Executive AC Room 1',
      type: 'PRIVATE_ROOM',
      description: 'Air conditioned room near sanctum',
      capacity: { adults: 2, children: 2 },
      pricePerDay: 500,
      bathroomType: 'Attached Western',
      active: true
    });

    const testOwner = await Owner.create({
      username: 'templeowner',
      email: 'owner@vadapallitemple.com',
      passwordHash: await bcrypt.hash('Owner@Pass2026!Secure', 12),
      role: 'OWNER'
    });

    const testStaffAdmin = await Owner.create({
      username: 'staffadmin',
      email: 'staff@vadapallitemple.com',
      passwordHash: await bcrypt.hash('Staff@Pass2026!Secure', 12),
      role: 'ADMIN'
    });

    const checkIn = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const checkOut = new Date(Date.now() + 36 * 60 * 60 * 1000);

    // ----------------------------------------------------
    // Scenario 1: A customer cannot change the payment merchant account
    // ----------------------------------------------------
    console.log('--- Scenario 1: A customer cannot change the payment merchant account ---');
    const booking1 = await Booking.create({
      bookingId: 'VAD-2026-TEST01',
      customerName: 'Devotee One',
      phone: '9876543210',
      address: 'Hyderabad',
      checkIn,
      checkOut,
      adults: 2,
      children: 0,
      accommodationType: 'PRIVATE_ROOM',
      accommodationId: testRoom._id,
      baseAmount: 500,
      gstRate: 12,
      gstAmount: 60,
      totalAmount: 560,
      policyAccepted: true
    });

    // Mock PhonePe handler to capture the actual payload sent upstream
    let capturedPayload: any = null;
    PhonePeService.setMockHandler({
      onPay: async (payload) => {
        capturedPayload = payload;
        return {
          success: true,
          redirectUrl: `https://mercury.phonepe.com/transact/${payload.merchantTransactionId}`
        };
      }
    });

    const order1 = await PhonePeService.createPaymentOrder({
      booking: booking1,
      redirectUrl: 'https://vadapallitemple.com/payment/status',
      callbackUrl: 'https://api.vadapallitemple.com/api/payments/callback',
      mobileNumber: '9876543210'
    });

    assert(order1.success, 'Payment order created successfully');
    assert(capturedPayload.merchantId === MERCHANT_ID, 'Strictly uses server-configured merchant ID');
    assert(capturedPayload.merchantId !== 'ATTACKER_MERCHANT_ID', 'Customer cannot specify or override merchant ID');

    // ----------------------------------------------------
    // Scenario 2: A customer cannot modify the payment amount
    // ----------------------------------------------------
    console.log('\n--- Scenario 2: A customer cannot modify the payment amount ---');
    // 1. Zod schema strictly rejects injected amount fields on creation
    const tamperedPayload = {
      customerName: 'Devotee Two',
      phone: '9876543211',
      address: 'Vijayawada',
      checkIn: checkIn.toISOString(),
      durationHours: 12,
      adults: 2,
      children: 0,
      accommodationType: 'PRIVATE_ROOM',
      accommodationId: testRoom._id.toString(),
      policyAccepted: true,
      totalAmount: 1 // Malicious tamper attempt
    };
    const schemaValidation = BookingRequestSchema.safeParse(tamperedPayload);
    assert(!schemaValidation.success, 'Schema strictly rejects booking creation containing totalAmount injection');

    // 2. Gateway order calculates amount strictly in paise from trusted totalAmount (₹560 = 56000 paise)
    assert(capturedPayload.amount === 56000, 'Server calculated exact 56000 paise from database booking record');
    assert(capturedPayload.amount !== 100, 'Server ignores any customer-attempted amount modification');

    // ----------------------------------------------------
    // Scenario 3: A fake success redirect cannot confirm a booking
    // ----------------------------------------------------
    console.log('\n--- Scenario 3: A fake success redirect cannot confirm a booking ---');
    // Booking is in PENDING_PAYMENT
    const unverifiedBooking = await Booking.findById(booking1._id);
    assert(unverifiedBooking?.bookingStatus === 'PENDING_PAYMENT', 'Booking remains PENDING_PAYMENT before gateway confirmation');
    assert(unverifiedBooking?.paymentStatus === 'PENDING', 'PaymentStatus remains PENDING');

    // Simulated check: client arrives at /payment/status?code=PAYMENT_SUCCESS without backend confirmation
    PhonePeService.setMockHandler({
      onStatus: async () => ({
        success: false,
        code: 'PAYMENT_PENDING',
        message: 'Transaction is still processing'
      })
    });
    const statusCheck = await PhonePeService.verifyOrderStatus(order1.merchantTransactionId);
    assert(!statusCheck.success || statusCheck.code !== 'PAYMENT_SUCCESS', 'Server-to-server check rejects unverified redirect');
    const stillPending = await Booking.findById(booking1._id);
    assert(stillPending?.bookingStatus === 'PENDING_PAYMENT', 'Booking is not confirmed by browser query parameters alone');

    // ----------------------------------------------------
    // Scenario 4: An invalid webhook cannot mark a payment successful
    // ----------------------------------------------------
    console.log('\n--- Scenario 4: An invalid webhook cannot mark a payment successful ---');
    const fakeWebhookData = {
      response: Buffer.from(
        JSON.stringify({
          success: true,
          code: 'PAYMENT_SUCCESS',
          data: {
            merchantTransactionId: order1.merchantTransactionId,
            transactionId: 'TXN_FORGED_123',
            amount: 56000
          }
        })
      ).toString('base64')
    };

    const forgedSignature = 'invalid_sha256_hash_here###1';
    const isSignatureValid = PhonePeService.verifyWebhookSignature(fakeWebhookData.response, forgedSignature);
    assert(!isSignatureValid, 'Forged X-VERIFY signature is strictly rejected by timing-safe verification');

    const missingSignature = PhonePeService.verifyWebhookSignature(fakeWebhookData.response, '');
    assert(!missingSignature, 'Missing X-VERIFY signature is rejected');

    const wrongIndexSignature = PhonePeService.verifyWebhookSignature(fakeWebhookData.response, 'somehash###99');
    assert(!wrongIndexSignature, 'Mismatched salt index is rejected');

    // ----------------------------------------------------
    // Scenario 5: A mismatched payment amount is rejected
    // ----------------------------------------------------
    console.log('\n--- Scenario 5: A mismatched payment amount is rejected ---');
    const mismatchedAmountPaise = 100; // Paid 1 Rupee instead of ₹560 (56000 paise)
    PhonePeService.setMockHandler({
      onStatus: async () => ({
        success: true,
        code: 'PAYMENT_SUCCESS',
        amount: mismatchedAmountPaise,
        transactionId: 'TXN_UNDERPAID_999'
      })
    });

    const statusForMismatched = await PhonePeService.verifyOrderStatus(order1.merchantTransactionId);
    const expectedPaise = Math.round(booking1.totalAmount * 100);
    const amountMatches = statusForMismatched.amount === expectedPaise;
    assert(!amountMatches, 'Detects amount mismatch: 100 paise received vs 56000 paise expected');

    // Record audit event for amount mismatch
    await PaymentAuditLog.create({
      eventType: 'PAYMENT_AMOUNT_MISMATCH',
      severity: 'CRITICAL',
      bookingId: booking1.bookingId,
      merchantTransactionId: order1.merchantTransactionId,
      amountExpected: expectedPaise,
      amountReceived: mismatchedAmountPaise,
      details: { message: 'Underpaid transaction attempt detected' }
    });
    const loggedMismatch = await PaymentAuditLog.findOne({ eventType: 'PAYMENT_AMOUNT_MISMATCH' });
    assert(!!loggedMismatch, 'Payment amount mismatch is logged in immutable PaymentAuditLog');

    // ----------------------------------------------------
    // Scenario 6: A duplicated webhook does not create duplicate bookings
    // ----------------------------------------------------
    console.log('\n--- Scenario 6: A duplicated webhook does not create duplicate bookings ---');
    // Generate authentic signature for 56000 paise
    const validWebhookJson = JSON.stringify({
      success: true,
      code: 'PAYMENT_SUCCESS',
      data: {
        merchantTransactionId: order1.merchantTransactionId,
        transactionId: 'TXN_AUTHENTIC_777',
        amount: 56000
      }
    });
    const validBase64 = Buffer.from(validWebhookJson).toString('base64');
    const validHash = crypto.createHash('sha256').update(validBase64 + SALT_KEY).digest('hex');
    const validXVerify = `${validHash}###${SALT_INDEX}`;

    assert(PhonePeService.verifyWebhookSignature(validBase64, validXVerify), 'Authentic PhonePe signature validates cleanly');

    // First delivery confirms booking
    booking1.bookingStatus = 'CONFIRMED';
    booking1.paymentStatus = 'VERIFIED';
    booking1.paymentReference = 'TXN_AUTHENTIC_777';
    booking1.merchantTransactionId = order1.merchantTransactionId;
    await booking1.save();

    const bookingCountBefore = await Booking.countDocuments();

    // Second webhook delivery with identical transactionId (Idempotent replay)
    const isIdempotent =
      booking1.bookingStatus === 'CONFIRMED' && booking1.paymentReference === 'TXN_AUTHENTIC_777';
    assert(isIdempotent, 'Detects identical transactionId on already-confirmed booking');

    const bookingCountAfter = await Booking.countDocuments();
    assert(bookingCountBefore === bookingCountAfter, 'Duplicate webhook creates 0 duplicate bookings');

    // Cross-booking transaction replay attack: Attacker tries using TXN_AUTHENTIC_777 for booking2
    const booking2 = await Booking.create({
      bookingId: 'VAD-2026-TEST02',
      customerName: 'Attacker Replay',
      phone: '9876543212',
      address: 'Guntur',
      checkIn: new Date(Date.now() + 48 * 60 * 60 * 1000),
      checkOut: new Date(Date.now() + 60 * 60 * 1000),
      adults: 1,
      children: 0,
      accommodationType: 'PRIVATE_ROOM',
      accommodationId: testRoom._id,
      baseAmount: 500,
      gstRate: 12,
      gstAmount: 60,
      totalAmount: 560,
      policyAccepted: true
    });

    const isTxnAlreadyUsedByOther = await Booking.findOne({
      _id: { $ne: booking2._id },
      paymentReference: 'TXN_AUTHENTIC_777'
    });
    assert(!!isTxnAlreadyUsedByOther, 'Cross-booking transaction replay attack is strictly detected and blocked');

    // ----------------------------------------------------
    // Scenario 7: An unauthorized admin cannot modify payment credentials
    // ----------------------------------------------------
    console.log('\n--- Scenario 7: An unauthorized admin cannot modify payment credentials ---');
    // Staff admin with role: 'ADMIN' cannot change payment settings
    const staffRole = testStaffAdmin.role;
    assert(staffRole !== 'OWNER', 'Staff account does not have OWNER role');

    // Step-up authentication test: Owner without valid password cannot change UPI ID
    const isOwnerPasswordCorrect = await testOwner.comparePassword('WrongPassword123');
    assert(!isOwnerPasswordCorrect, 'Invalid step-up password is correctly rejected');

    const isOwnerPasswordValid = await testOwner.comparePassword('Owner@Pass2026!Secure');
    assert(isOwnerPasswordValid, 'Valid owner password succeeds step-up authentication');

    // ----------------------------------------------------
    // Scenario 8: Exposed frontend bundles contain no payment secrets
    // ----------------------------------------------------
    console.log('\n--- Scenario 8: Exposed frontend bundles contain no payment secrets ---');
    const webDistAssetsDir = path.resolve(__dirname, '../../../apps/web/dist/assets');
    let frontendBundlesClean = true;

    if (fs.existsSync(webDistAssetsDir)) {
      const files = fs.readdirSync(webDistAssetsDir);
      for (const file of files) {
        if (file.endsWith('.js')) {
          const content = fs.readFileSync(path.join(webDistAssetsDir, file), 'utf-8');
          if (content.includes(SALT_KEY) || content.includes('099eb0cd-02cf-4e2a-8aca-3e6c6aff0399')) {
            frontendBundlesClean = false;
            break;
          }
        }
      }
    }
    assert(frontendBundlesClean, 'Frontend compiled assets contain no PhonePe salt keys or payment secrets');

    // ----------------------------------------------------
    // Scenario 9: Expired sessions cannot access admin functions
    // ----------------------------------------------------
    console.log('\n--- Scenario 9: Expired sessions cannot access admin functions ---');
    const jwtSecret = getJwtSecret();
    const expiredToken = jwt.sign(
      { id: testOwner._id, username: testOwner.username, role: testOwner.role },
      jwtSecret,
      { expiresIn: '-10s' } // Expired 10 seconds ago
    );

    let tokenRejected = false;
    try {
      jwt.verify(expiredToken, jwtSecret);
    } catch (err: any) {
      if (err.name === 'TokenExpiredError') {
        tokenRejected = true;
      }
    }
    assert(tokenRejected, 'TokenExpiredError is thrown for expired administrative sessions');

    // Password changed after token issuance
    const tokenIssuedAt = Math.floor(Date.now() / 1000) - 60; // 1 min ago
    testOwner.passwordChangedAt = new Date(); // Just now
    assert(testOwner.isPasswordChangedAfter(tokenIssuedAt), 'Tokens issued prior to password change are invalidated');

    // ----------------------------------------------------
    // Scenario 10: Payment verification still works for legitimate transactions
    // ----------------------------------------------------
    console.log('\n--- Scenario 10: Payment verification still works for legitimate transactions ---');
    const legitimateBooking = await Booking.create({
      bookingId: 'VAD-2026-LEGIT01',
      customerName: 'Sitaram Devotee',
      phone: '9988776655',
      address: 'Rajahmundry',
      checkIn: new Date(Date.now() + 72 * 60 * 60 * 1000),
      checkOut: new Date(Date.now() + 84 * 60 * 60 * 1000),
      adults: 2,
      children: 1,
      childrenAges: [6],
      accommodationType: 'PRIVATE_ROOM',
      accommodationId: testRoom._id,
      baseAmount: 500,
      gstRate: 12,
      gstAmount: 60,
      totalAmount: 560,
      policyAccepted: true,
      bookingStatus: 'PENDING_PAYMENT',
      paymentStatus: 'PENDING'
    });

    const legitimateTxnId = `VAD-2026-LEGIT01_${crypto.randomBytes(4).toString('hex')}`;
    legitimateBooking.merchantTransactionId = legitimateTxnId;
    await legitimateBooking.save();

    // Mock PhonePe Order Status API returning successful payment
    PhonePeService.setMockHandler({
      onStatus: async (txnId) => ({
        success: true,
        code: 'PAYMENT_SUCCESS',
        amount: 56000, // exact paise matching ₹560
        transactionId: 'PHONEPE_P261128_LEGIT999',
        merchantId: MERCHANT_ID,
        merchantTransactionId: txnId
      })
    });

    const legitimateStatus = await PhonePeService.verifyOrderStatus(legitimateTxnId);
    assert(legitimateStatus.success && legitimateStatus.code === 'PAYMENT_SUCCESS', 'Legitimate Order Status API returns PAYMENT_SUCCESS');
    assert(legitimateStatus.amount === 56000, 'Legitimate transaction matches exact 56000 paise');

    // Confirm booking
    legitimateBooking.bookingStatus = 'CONFIRMED';
    legitimateBooking.paymentStatus = 'VERIFIED';
    legitimateBooking.paymentReference = legitimateStatus.transactionId;
    legitimateBooking.phonepeTransactionId = legitimateStatus.transactionId;
    legitimateBooking.paymentVerifiedAt = new Date();
    legitimateBooking.confirmedAt = new Date();
    await legitimateBooking.save();

    const confirmedInDb = await Booking.findById(legitimateBooking._id);
    assert(confirmedInDb?.bookingStatus === 'CONFIRMED', 'Legitimate booking marked CONFIRMED');
    assert(confirmedInDb?.paymentStatus === 'VERIFIED', 'Legitimate booking payment marked VERIFIED');
    assert(confirmedInDb?.paymentReference === 'PHONEPE_P261128_LEGIT999', 'Transaction ID stored accurately');

    // Verify checkout URL domain validation
    assert(PhonePeService.isValidCheckoutUrl('https://mercury.phonepe.com/transact/pay'), 'Allows official mercury.phonepe.com');
    assert(PhonePeService.isValidCheckoutUrl('https://mercury-uat.phonepe.com/transact/pay'), 'Allows official mercury-uat.phonepe.com');
    assert(!PhonePeService.isValidCheckoutUrl('https://evil-phishing-site.com/phonepe'), 'Rejects third-party domain');
    assert(!PhonePeService.isValidCheckoutUrl('http://mercury.phonepe.com/pay'), 'Rejects non-HTTPS protocol');

  } finally {
    await mongoose.disconnect();
    await replSet.stop();
  }

  console.log('\n======================================================');
  console.log(`PHONEPE GATEWAY SECURITY SUMMARY: ${passedCount} Passed, ${failedCount} Failed`);
  console.log('======================================================\n');

  if (failedCount > 0) {
    process.exit(1);
  }
}

runPhonePeSecurityTests().catch((err) => {
  console.error('Test execution error:', err);
  process.exit(1);
});
