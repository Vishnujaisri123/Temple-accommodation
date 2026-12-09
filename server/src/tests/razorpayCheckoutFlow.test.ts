/**
 * Comprehensive Integration Tests for:
 * - Server INR Paise Pricing & Atomic 15-Minute Hold Transactions
 * - Concurrent Overlapping Reservations (Rooms & Individual Hall Beds)
 * - Razorpay Standard Checkout (Test Mode Guards, Checkout Signature, Raw Webhook, Idempotency)
 * - Late Payment Reconciliation Without Double-Booking
 * - Verified-Access Reservation Status & Aligned Cancellation Policy
 * - Owner TOTP MFA Login Challenge
 * - SEO Prerender Artifacts Verification
 */

process.env.NODE_ENV = 'test';
process.env.RAZORPAY_MODE = 'TEST';
process.env.RAZORPAY_LIVE_ENABLED = 'false';
process.env.RAZORPAY_KEY_ID = 'rzp_test_VadapalliSanctuary';
process.env.RAZORPAY_KEY_SECRET = 'test_secret_vadapalli_only';
process.env.RAZORPAY_WEBHOOK_SECRET = 'test_webhook_secret_vadapalli';

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import http from 'http';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../app';
import { Accommodation } from '../models/Accommodation';
import { Bed } from '../models/Bed';
import { Booking } from '../models/Booking';
import { Owner } from '../models/Owner';
import { PaymentAuditLog } from '../models/PaymentAuditLog';
import { WebhookEvent } from '../models/WebhookEvent';
import { BookingService } from '../services/BookingService';
import { RazorpayService } from '../services/RazorpayService';
import { generateBase32Secret, generateTotpCode } from '../utils/totp';

let passedCount = 0;
let failedCount = 0;

const assert = (condition: boolean, description: string) => {
  if (condition) {
    console.log(`  ✅ PASS: ${description}`);
    passedCount++;
  } else {
    console.error(`  ❌ FAIL: ${description}`);
    failedCount++;
  }
};

const jsonRequest = async (
  baseUrl: string,
  method: string,
  route: string,
  body?: unknown,
  headers: Record<string, string> = {}
) => {
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers
    },
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined
  });
  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { raw: text };
  }
  return { status: res.status, headers: res.headers, body: parsed };
};

async function runTests() {
  console.log('\n💳 [Razorpay & Booking Flow] Starting Integration Tests...\n');

  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const mongoUri = replSet.getUri();
  await mongoose.connect(mongoUri);

  // Sync indexes for Counter, WebhookEvent, Booking, etc.
  await Promise.all([
    Accommodation.syncIndexes(),
    Bed.syncIndexes(),
    Booking.syncIndexes(),
    Owner.syncIndexes(),
    WebhookEvent.syncIndexes()
  ]);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // Seed Accommodations & 5 Hall Beds
    const room1 = await Accommodation.create({
      name: 'Room 1',
      type: 'PRIVATE_ROOM',
      description: 'Private suite near temple',
      capacity: { adults: 2, children: 2 },
      pricePerDay: 1000,
      bathroomType: 'Attached Western',
      active: true
    });
    const room2 = await Accommodation.create({
      name: 'Room 2',
      type: 'PRIVATE_ROOM',
      description: 'Second private suite near temple',
      capacity: { adults: 2, children: 2 },
      pricePerDay: 1000,
      bathroomType: 'Attached Western',
      active: true
    });
    const hall = await Accommodation.create({
      name: 'Devotee Community Hall',
      type: 'HALL',
      description: '5-bed shared hall',
      capacity: { adults: 5, children: 0 },
      pricePerDay: 300,
      bathroomType: 'Shared Bath & Toilets',
      active: true
    });

    const beds = await Promise.all(
      [1, 2, 3, 4, 5].map((bedNumber) =>
        Bed.create({
          accommodationId: hall._id,
          bedNumber,
          pricePerDay: 300,
          active: true
        })
      )
    );

    const passwordHash = await bcrypt.hash('Sanctuary@2026!Secure', 10);
    const mfaSecret = generateBase32Secret();
    await Owner.create({
      username: 'owner_test',
      passwordHash,
      name: 'Sanctuary Owner',
      email: 'owner@example.com',
      isEmailVerified: true,
      role: 'OWNER',
      mfaEnabled: true,
      mfaSecret
    });

    // Future check-in window (tomorrow 10:00 AM IST -> 22:00 PM IST)
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const yyyy = tomorrow.getUTCFullYear();
    const mm = String(tomorrow.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(tomorrow.getUTCDate()).padStart(2, '0');
    const checkInIso = `${yyyy}-${mm}-${dd}T10:00:00+05:30`;
    const checkOutIso = `${yyyy}-${mm}-${dd}T22:00:00+05:30`;

    // Configure deterministic Razorpay mock handler for server-to-server calls
    const capturedPayments = new Map<
      string,
      { order_id: string; amount: number; currency: string; status: 'captured' }
    >();
    let orderCounter = 1;
    RazorpayService.setMockHandler({
      onCreateOrder: async (payload) => {
        const id = `order_test_${String(orderCounter++).padStart(4, '0')}`;
        return {
          id,
          amount: payload.amount,
          currency: payload.currency,
          status: 'created'
        };
      },
      onFetchPayment: async (paymentId) => {
        const rec = capturedPayments.get(paymentId);
        if (!rec) {
          throw new Error(`Mock payment ${paymentId} not found`);
        }
        return {
          id: paymentId,
          order_id: rec.order_id,
          amount: rec.amount,
          currency: rec.currency,
          status: rec.status
        };
      }
    });

    // ------------------------------------------------------------------
    // 1. Live Charge Guard & Test Key Safety
    // ------------------------------------------------------------------
    console.log('--- 1. Razorpay Test-Mode Guards ---');
    process.env.RAZORPAY_MODE = 'LIVE';
    process.env.RAZORPAY_LIVE_ENABLED = 'false';
    let liveBlocked = false;
    try {
      RazorpayService.getConfig();
    } catch {
      liveBlocked = true;
    }
    assert(liveBlocked, 'Live mode strictly blocked unless RAZORPAY_LIVE_ENABLED=true');

    process.env.RAZORPAY_MODE = 'TEST';
    process.env.RAZORPAY_KEY_ID = 'rzp_live_ShouldBlock';
    let liveKeyInTestBlocked = false;
    try {
      RazorpayService.getConfig();
    } catch {
      liveKeyInTestBlocked = true;
    }
    assert(liveKeyInTestBlocked, 'Rejects rzp_live_ key when test mode is enforced');
    process.env.RAZORPAY_KEY_ID = 'rzp_test_VadapalliSanctuary';

    // ------------------------------------------------------------------
    // 2. Booking Hold Creation (INR Paise) & Concurrent Double-Booking Lock
    // ------------------------------------------------------------------
    console.log('\n--- 2. Concurrent Overlapping Booking Serialization ---');
    const [raceA, raceB] = await Promise.allSettled([
      BookingService.createBookingHold({
        customerName: 'Devotee Alpha',
        phone: '9876543210',
        address: 'Rajahmundry, Andhra Pradesh',
        accommodationType: 'PRIVATE_ROOM',
        accommodationId: room1._id.toString(),
        checkIn: checkInIso,
        checkOut: checkOutIso,
        adults: 2,
        children: 0,
        childrenAges: [],
        policyAccepted: true
      }),
      BookingService.createBookingHold({
        customerName: 'Devotee Beta',
        phone: '9876543211',
        address: 'Kakinada, Andhra Pradesh',
        accommodationType: 'PRIVATE_ROOM',
        accommodationId: room1._id.toString(),
        checkIn: checkInIso,
        checkOut: checkOutIso,
        adults: 1,
        children: 0,
        childrenAges: [],
        policyAccepted: true
      })
    ]);

    const successes = [raceA, raceB].filter((r) => r.status === 'fulfilled');
    const rejections = [raceA, raceB].filter((r) => r.status === 'rejected');
    assert(
      successes.length === 1 && rejections.length === 1,
      'Exactly one concurrent overlapping Room 1 reservation succeeds while second aborts'
    );

    const heldRoom1 = (
      successes[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof BookingService.createBookingHold>>>
    ).value;
    const expectedRoom1Paise = heldRoom1.booking.totalAmount * 100;
    assert(
      heldRoom1.booking.expectedAmountPaise === expectedRoom1Paise && expectedRoom1Paise > 0,
      `Expected amount computed in INR paise (${expectedRoom1Paise})`
    );
    assert(heldRoom1.booking.currency === 'INR', 'Currency set to INR');
    assert(heldRoom1.booking.bookingStatus === 'PENDING_PAYMENT', 'Initial hold bookingStatus is PENDING_PAYMENT');
    assert(
      Boolean(heldRoom1.booking.holdExpiresAt && heldRoom1.booking.holdExpiresAt.getTime() > Date.now()),
      '15-minute holdExpiresAt set'
    );

    // Individual Hall Bed Concurrency (#1 conflicts concurrently, #2 remains independent)
    const [bed1RaceA, bed1RaceB, bed2Res] = await Promise.allSettled([
      BookingService.createBookingHold({
        customerName: 'Pilgrim Bed OneA',
        phone: '9876543212',
        address: 'Vadapalli Street, AP',
        accommodationType: 'HALL',
        accommodationId: hall._id.toString(),
        bedIds: [beds[0]._id.toString()],
        checkIn: checkInIso,
        checkOut: checkOutIso,
        adults: 1,
        children: 0,
        childrenAges: [],
        policyAccepted: true
      }),
      BookingService.createBookingHold({
        customerName: 'Pilgrim Bed OneB',
        phone: '9876543213',
        address: 'Amalapuram, AP',
        accommodationType: 'HALL',
        accommodationId: hall._id.toString(),
        bedIds: [beds[0]._id.toString()],
        checkIn: checkInIso,
        checkOut: checkOutIso,
        adults: 1,
        children: 0,
        childrenAges: [],
        policyAccepted: true
      }),
      BookingService.createBookingHold({
        customerName: 'Pilgrim Bed Two',
        phone: '9876543214',
        address: 'Vijayawada, AP',
        accommodationType: 'HALL',
        accommodationId: hall._id.toString(),
        bedIds: [beds[1]._id.toString()],
        checkIn: checkInIso,
        checkOut: checkOutIso,
        adults: 1,
        children: 0,
        childrenAges: [],
        policyAccepted: true
      })
    ]);

    assert(
      [bed1RaceA, bed1RaceB].filter((r) => r.status === 'fulfilled').length === 1 &&
        bed2Res.status === 'fulfilled',
      'Hall Bed #1 blocks concurrent double-booking while Hall Bed #2 stays independently bookable'
    );

    // ------------------------------------------------------------------
    // 3. Razorpay Order Creation, Checkout Signature & Owner Separation
    // ------------------------------------------------------------------
    console.log('\n--- 3. Razorpay Standard Checkout Verification ---');
    const bookingId = heldRoom1.booking.bookingId;
    const accessToken = heldRoom1.bookingAccessToken;

    const orderRes = await jsonRequest(baseUrl, 'POST', '/api/payments/razorpay/create-order', {
      bookingId,
      token: accessToken
    });
    assert(orderRes.status === 200 && orderRes.body.success === true, 'Server creates Razorpay test order');
    assert(
      orderRes.body.amount === expectedRoom1Paise && orderRes.body.currency === 'INR',
      'Order uses server INR paise amount'
    );
    assert(orderRes.body.mode === 'TEST', 'Order reports TEST mode');
    assert(!JSON.stringify(orderRes.body).includes('test_secret'), 'Key secret is never returned to client');

    const storedOrderId = String(orderRes.body.orderId);
    const paymentId = 'pay_test_0001';
    capturedPayments.set(paymentId, {
      order_id: storedOrderId,
      amount: expectedRoom1Paise,
      currency: 'INR',
      status: 'captured'
    });

    // Reject forged signature
    const badSigRes = await jsonRequest(baseUrl, 'POST', '/api/payments/razorpay/verify', {
      bookingId,
      token: accessToken,
      razorpay_order_id: storedOrderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: '0'.repeat(64)
    });
    assert(badSigRes.status === 401 && badSigRes.body.success === false, 'Tampered checkout signature rejected (HTTP 401)');

    // Reject spoofed order ID even if signature signed for spoofed ID
    const spoofOrderId = 'order_spoofed_999';
    const spoofSig = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET!)
      .update(`${spoofOrderId}|${paymentId}`)
      .digest('hex');
    const spoofRes = await jsonRequest(baseUrl, 'POST', '/api/payments/razorpay/verify', {
      bookingId,
      token: accessToken,
      razorpay_order_id: spoofOrderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: spoofSig
    });
    assert(spoofRes.status === 400 && spoofRes.body.success === false, 'Mismatched order ID rejected against stored razorpayOrderId');

    // Verify valid checkout signature
    const validSig = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET!)
      .update(`${storedOrderId}|${paymentId}`)
      .digest('hex');
    const verifyRes = await jsonRequest(baseUrl, 'POST', '/api/payments/razorpay/verify', {
      bookingId,
      token: accessToken,
      razorpay_order_id: storedOrderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: validSig
    });
    assert(verifyRes.status === 200 && verifyRes.body.success === true, 'Valid checkout signature verified via server API');
    assert(verifyRes.body.paymentStatus === 'VERIFIED', 'Payment marked VERIFIED');
    assert(
      verifyRes.body.bookingStatus === 'CONFIRMATION_PENDING',
      'Paid booking remains CONFIRMATION_PENDING (separating payment verification from owner confirmation)'
    );

    // ------------------------------------------------------------------
    // 4. Raw-Body Webhook Signature, Amount Mismatch & Idempotency
    // ------------------------------------------------------------------
    console.log('\n--- 4. Webhook Verification & Idempotency ---');
    const webhookPayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: paymentId,
            order_id: storedOrderId,
            amount: expectedRoom1Paise,
            currency: 'INR',
            status: 'captured'
          }
        }
      }
    });

    const badWebhookRes = await jsonRequest(baseUrl, 'POST', '/api/payments/razorpay/webhook', webhookPayload, {
      'Content-Type': 'application/json',
      'x-razorpay-signature': 'f'.repeat(64),
      'x-razorpay-event-id': 'evt_dup_001'
    });
    assert(badWebhookRes.status === 401, 'Invalid webhook signature rejected (HTTP 401)');

    const validWebhookSig = crypto
      .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET!)
      .update(webhookPayload)
      .digest('hex');

    const whRes1 = await jsonRequest(baseUrl, 'POST', '/api/payments/razorpay/webhook', webhookPayload, {
      'Content-Type': 'application/json',
      'x-razorpay-signature': validWebhookSig,
      'x-razorpay-event-id': 'evt_dup_001'
    });
    assert(
      whRes1.status === 200 && whRes1.body.alreadyProcessed === true,
      'Verified webhook processes idempotently when already paid'
    );

    const whRes2 = await jsonRequest(baseUrl, 'POST', '/api/payments/razorpay/webhook', webhookPayload, {
      'Content-Type': 'application/json',
      'x-razorpay-signature': validWebhookSig,
      'x-razorpay-event-id': 'evt_dup_001'
    });
    assert(
      whRes2.status === 200 && (whRes2.body.duplicate === true || whRes2.body.alreadyProcessed === true),
      'Duplicate x-razorpay-event-id ignored idempotently'
    );

    // Amount mismatch check
    const mismatchHold = await BookingService.createBookingHold({
      customerName: 'Mismatch Guest',
      phone: '9876543215',
      address: 'Guntur, Andhra Pradesh',
      accommodationType: 'PRIVATE_ROOM',
      accommodationId: room2._id.toString(),
      checkIn: checkInIso,
      checkOut: checkOutIso,
      adults: 1,
      children: 0,
      childrenAges: [],
      policyAccepted: true
    });
    const mismatchOrder = await jsonRequest(baseUrl, 'POST', '/api/payments/razorpay/create-order', {
      bookingId: mismatchHold.booking.bookingId,
      token: mismatchHold.bookingAccessToken
    });
    capturedPayments.set('pay_mismatch_01', {
      order_id: String(mismatchOrder.body.orderId),
      amount: 500, // INR 5 instead of 1000
      currency: 'INR',
      status: 'captured'
    });
    const mismatchVerify = await jsonRequest(baseUrl, 'POST', '/api/payments/razorpay/verify', {
      bookingId: mismatchHold.booking.bookingId,
      token: mismatchHold.bookingAccessToken,
      razorpay_order_id: String(mismatchOrder.body.orderId),
      razorpay_payment_id: 'pay_mismatch_01',
      razorpay_signature: crypto
        .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET!)
        .update(`${mismatchOrder.body.orderId}|pay_mismatch_01`)
        .digest('hex')
    });
    assert(mismatchVerify.status === 400, 'Amount mismatch strictly rejected');
    const mismatchAudit = await PaymentAuditLog.findOne({ eventType: 'PAYMENT_AMOUNT_MISMATCH' });
    assert(Boolean(mismatchAudit), 'Amount mismatch recorded in immutable PaymentAuditLog');

    // ------------------------------------------------------------------
    // 5. Checkout Abandonment / Failed Payment Hold Release
    // ------------------------------------------------------------------
    console.log('\n--- 5. Failed Payment & Hold Release ---');
    const releaseRes = await jsonRequest(baseUrl, 'POST', '/api/payments/razorpay/failed', {
      bookingId: mismatchHold.booking.bookingId,
      token: mismatchHold.bookingAccessToken,
      reason: 'User dismissed checkout',
      releaseHold: true
    });
    assert(
      releaseRes.status === 200 &&
        (releaseRes.body.bookingStatus === 'REJECTED' || releaseRes.body.bookingStatus === 'CANCELLED'),
      'Abandoning checkout with releaseHold releases Room 2'
    );

    // Verify Room 2 is immediately bookable again
    const rebookRoom2 = await BookingService.createBookingHold({
      customerName: 'Rebook Guest',
      phone: '9876543216',
      address: 'Kovvur, Andhra Pradesh',
      accommodationType: 'PRIVATE_ROOM',
      accommodationId: room2._id.toString(),
      checkIn: checkInIso,
      checkOut: checkOutIso,
      adults: 1,
      children: 0,
      childrenAges: [],
      policyAccepted: true
    });
    assert(Boolean(rebookRoom2.booking.bookingId), 'Room 2 rebookable immediately after hold release');
    await jsonRequest(baseUrl, 'POST', '/api/payments/razorpay/failed', {
      bookingId: rebookRoom2.booking.bookingId,
      token: rebookRoom2.bookingAccessToken,
      releaseHold: true
    });

    // ------------------------------------------------------------------
    // 6. Late Payment After Hold Expiry -> Reconciliation Without Double-Booking
    // ------------------------------------------------------------------
    console.log('\n--- 6. Late Payment Reconciliation Without Double-Booking ---');
    const lateHoldA = await BookingService.createBookingHold({
      customerName: 'Late Payer',
      phone: '9876543217',
      address: 'Tirupati, Andhra Pradesh',
      accommodationType: 'HALL',
      accommodationId: hall._id.toString(),
      bedIds: [beds[2]._id.toString()],
      checkIn: checkInIso,
      checkOut: checkOutIso,
      adults: 1,
      children: 0,
      childrenAges: [],
      policyAccepted: true
    });
    const lateOrderRes = await jsonRequest(baseUrl, 'POST', '/api/payments/razorpay/create-order', {
      bookingId: lateHoldA.booking.bookingId,
      token: lateHoldA.bookingAccessToken
    });
    const lateOrderId = String(lateOrderRes.body.orderId);
    assert(lateOrderRes.status === 200 && Boolean(lateOrderId), 'Created Razorpay order for Booking A');

    // Expire hold A past 15-min TTL
    await Booking.updateOne(
      { bookingId: lateHoldA.booking.bookingId },
      { $set: { holdExpiresAt: new Date(Date.now() - 120_000) } }
    );

    // Another pilgrim reserves Hall Bed #3 cleanly while A is expired
    const concurrentHoldB = await BookingService.createBookingHold({
      customerName: 'New Pilgrim Bed Three',
      phone: '9876543218',
      address: 'Eluru, Andhra Pradesh',
      accommodationType: 'HALL',
      accommodationId: hall._id.toString(),
      bedIds: [beds[2]._id.toString()],
      checkIn: checkInIso,
      checkOut: checkOutIso,
      adults: 1,
      children: 0,
      childrenAges: [],
      policyAccepted: true
    });
    assert(Boolean(concurrentHoldB.booking.bookingId), 'Expired hold allows next guest to reserve Hall Bed #3');

    // Late webhook arrives for Booking A
    const latePayId = 'pay_late_003';
    capturedPayments.set(latePayId, {
      order_id: lateOrderId,
      amount: Number(lateOrderRes.body.amount),
      currency: 'INR',
      status: 'captured'
    });
    const lateProcess = await RazorpayService.processCapturedPayment({
      bookingId: lateHoldA.booking.bookingId,
      orderId: lateOrderId,
      paymentId: latePayId,
      paymentRecord: { id: latePayId, ...capturedPayments.get(latePayId)! },
      source: 'WEBHOOK',
      eventId: 'evt_late_003'
    });
    assert(
      lateProcess.reconciliationRequired === true &&
        lateProcess.bookingStatus === 'RECONCILIATION_REQUIRED' &&
        lateProcess.reconciliationStatus === 'NEEDS_RECONCILIATION',
      'Late payment enters RECONCILIATION_REQUIRED without double-booking Bed #3'
    );

    // ------------------------------------------------------------------
    // 7. Verified Status Lookup & Owner MFA Flow
    // ------------------------------------------------------------------
    console.log('\n--- 7. Verified Status Lookup & Owner MFA Flow ---');
    const unverifiedStatus = await jsonRequest(baseUrl, 'GET', `/api/bookings/status/${bookingId}`);
    assert(
      unverifiedStatus.status === 403 && unverifiedStatus.body.requiresVerification === true,
      'Unverified status lookup blocked (403) before returning guest details'
    );
    assert(
      !JSON.stringify(unverifiedStatus.body).includes('Devotee'),
      'Unverified status response leaks zero guest PII'
    );
    assert(
      (unverifiedStatus.headers.get('cache-control') || '').includes('no-store'),
      'Status response sets Cache-Control: no-store'
    );

    const verifiedStatus = await jsonRequest(
      baseUrl,
      'GET',
      `/api/bookings/status/${bookingId}?phone=${encodeURIComponent(heldRoom1.booking.phone)}`
    );
    assert(verifiedStatus.status === 200 && verifiedStatus.body.isAuthorized === true, 'Verified phone lookup succeeds');

    // Owner MFA Login
    const mfaStep1 = await jsonRequest(baseUrl, 'POST', '/api/admin/login', {
      username: 'owner_test',
      password: 'Sanctuary@2026!Secure'
    });
    assert(
      mfaStep1.status === 200 &&
        mfaStep1.body.mfaRequired === true &&
        Boolean(mfaStep1.body.mfaChallengeToken),
      'MFA-enabled owner login issues challenge token without granting direct session'
    );

    const validTotp = generateTotpCode(mfaSecret);
    const mfaStep2 = await jsonRequest(baseUrl, 'POST', '/api/admin/login/mfa', {
      mfaChallengeToken: mfaStep1.body.mfaChallengeToken,
      totpCode: validTotp
    });
    assert(mfaStep2.status === 200 && Boolean(mfaStep2.body.token), 'Valid TOTP completes owner login');
    const ownerJwt = String(mfaStep2.body.token);

    // Owner confirms paid booking & tests post-confirmation cancel block
    const confirmRes = await jsonRequest(
      baseUrl,
      'PATCH',
      `/api/admin/bookings/${heldRoom1.booking._id.toString()}/confirm`,
      {},
      { Authorization: `Bearer ${ownerJwt}` }
    );
    assert(confirmRes.status === 200 && confirmRes.body.success === true, 'Owner confirms paid booking');

    const postConfirmCancel = await jsonRequest(
      baseUrl,
      'POST',
      `/api/bookings/${bookingId}/cancel`,
      { token: accessToken }
    );
    assert(
      postConfirmCancel.status === 403 && postConfirmCancel.body.success === false,
      'Confirmed booking cannot be cancelled or refunded by guest (HTTP 403)'
    );

    // ------------------------------------------------------------------
    // 8. Prerendered SEO & Robots/Sitemap Verification
    // ------------------------------------------------------------------
    console.log('\n--- 8. SEO Prerender Build Outputs ---');
    const webDistDir = path.resolve(__dirname, '../../../apps/web/dist');
    if (fs.existsSync(webDistDir)) {
      const homeHtml = fs.readFileSync(path.join(webDistDir, 'index.html'), 'utf-8');
      const roomsHtml = fs.readFileSync(path.join(webDistDir, 'rooms.html'), 'utf-8');
      const robotsTxt = fs.readFileSync(path.join(webDistDir, 'robots.txt'), 'utf-8');
      const sitemapXml = fs.readFileSync(path.join(webDistDir, 'sitemap.xml'), 'utf-8');

      assert(
        homeHtml.includes('<title>Vadapalli Temple Accommodation | VDR — Venkata Durga Rooms</title>'),
        'Prerendered homepage has VDR — Venkata Durga Rooms SEO title'
      );
      assert(
        roomsHtml.includes('<title>Vadapalli Rooms Near Sri Venkateswara Swamy Temple | VDR</title>'),
        'Prerendered /rooms page has VDR SEO title'
      );
      assert(
        homeHtml.includes('og:site_name') &&
          homeHtml.includes('VDR — Venkata Durga Rooms') &&
          homeHtml.includes('WebSite') &&
          homeHtml.includes('LodgingBusiness') &&
          homeHtml.includes('HotelRoom'),
        'Prerendered HTML embeds WebSite + LodgingBusiness + HotelRoom JSON-LD and VDR site_name'
      );
      assert(
        robotsTxt.includes('Sitemap:') && robotsTxt.includes('Disallow: /book'),
        'robots.txt guides crawlers and disallows transactional routes'
      );
      assert(sitemapXml.includes('/rooms') && sitemapXml.includes('/contact'), 'sitemap.xml lists public canonical routes');
    } else {
      console.log('  (Skipped dist assertion because apps/web/dist was not present)');
    }
  } finally {
    RazorpayService.setMockHandler(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await mongoose.disconnect();
    await replSet.stop();
  }

  console.log('\n======================================================');
  console.log(`RAZORPAY & FLOW TEST SUMMARY: ${passedCount} Passed, ${failedCount} Failed`);
  console.log('======================================================\n');

  if (failedCount > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
