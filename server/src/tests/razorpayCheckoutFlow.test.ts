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
import { Settings } from '../models/Settings';
import { WebhookEvent } from '../models/WebhookEvent';
import { BookingService } from '../services/BookingService';
import { EmailService } from '../services/emailService';
import { RazorpayService } from '../services/RazorpayService';
import {
  ensureRoom3MiniSeeded,
  getPrasadamInclusionText,
  resolveTargetOwnerRecord,
  syncLegacyOwnerAndContacts
} from '../utils/accommodationOrder';
import {
  DEFAULT_OWNER_EMAIL,
  LEGACY_DEFAULT_OWNER_EMAIL,
  PROPERTY_WHATSAPP,
  SETTINGS_DEFAULT_PHONE_STRING
} from '../config/propertyContacts';
import { buildQrVerificationUrl } from '../services/BookingPdfService';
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

const binaryRequest = async (
  baseUrl: string,
  route: string,
  headers: Record<string, string> = {}
) => {
  const res = await fetch(`${baseUrl}${route}`, { method: 'GET', headers });
  const arr = await res.arrayBuffer();
  return { status: res.status, headers: res.headers, buffer: Buffer.from(arr) };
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
    const room3First = await ensureRoom3MiniSeeded();
    const room3Second = await ensureRoom3MiniSeeded();
    assert(room3First.created && !room3Second.created, 'Room 3 (Mini) migration is non-destructive and idempotent');
    const room3 = await Accommodation.findById(room3First.accommodationId);
    assert(Boolean(room3 && room3.pricePerDay === 700), 'Room 3 (Mini) seeded at ₹700/12h');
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

    // Out-of-order payment.failed webhook must NEVER downgrade an already verified/captured payment
    const outOfOrderFailPayload = JSON.stringify({
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: paymentId,
            order_id: storedOrderId,
            error_description: 'Delayed network failure event'
          }
        }
      }
    });
    const outOfOrderFailSig = crypto
      .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET!)
      .update(outOfOrderFailPayload)
      .digest('hex');
    const outOfOrderFailRes = await jsonRequest(baseUrl, 'POST', '/api/payments/razorpay/webhook', outOfOrderFailPayload, {
      'Content-Type': 'application/json',
      'x-razorpay-signature': outOfOrderFailSig,
      'x-razorpay-event-id': 'evt_ooo_fail_001'
    });
    const afterOooBooking = await Booking.findOne({ razorpayOrderId: storedOrderId });
    assert(
      outOfOrderFailRes.status === 200 && afterOooBooking?.paymentStatus === 'VERIFIED',
      'Out-of-order payment.failed webhook does not downgrade captured/verified payment'
    );

    // Refund webhook records refund status & INR amount without deleting booking history
    const refundPayload = JSON.stringify({
      event: 'refund.processed',
      payload: {
        refund: {
          entity: {
            id: 'rfnd_test_001',
            payment_id: paymentId,
            amount: expectedRoom1Paise,
            currency: 'INR',
            status: 'processed'
          }
        }
      }
    });
    const refundSig = crypto
      .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET!)
      .update(refundPayload)
      .digest('hex');
    const refundRes = await jsonRequest(baseUrl, 'POST', '/api/payments/razorpay/webhook', refundPayload, {
      'Content-Type': 'application/json',
      'x-razorpay-signature': refundSig,
      'x-razorpay-event-id': 'evt_refund_001'
    });
    const afterRefundBooking = await Booking.findOne({ razorpayOrderId: storedOrderId });
    assert(
      refundRes.status === 200 &&
        refundRes.body.recordedRefund === true &&
        Boolean(afterRefundBooking?.reconciliationNotes?.includes('rfnd_test_001')),
      'refund.processed webhook records refund reference and preserves booking record'
    );

    // Production fail-closed check: if upstream Razorpay payment fetch returns null, return 502 for retry
    const prevNodeEnvForWh = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    const prevKeyId = process.env.RAZORPAY_KEY_ID;
    const prevKeySecret = process.env.RAZORPAY_KEY_SECRET;
    process.env.RAZORPAY_KEY_ID = 'rzp_test_failclosedcheck';
    process.env.RAZORPAY_KEY_SECRET = 'test_secret_failclosedcheck';
    RazorpayService.setMockHandler({
      onCreateOrder: async (payload) => {
        const id = `order_test_${String(orderCounter++).padStart(4, '0')}`;
        return { id, amount: payload.amount, currency: payload.currency, status: 'created' };
      },
      onFetchPayment: async () => null
    });
    const unfetchablePayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_missing_upstream_999',
            order_id: storedOrderId,
            amount: expectedRoom1Paise,
            currency: 'INR',
            status: 'captured'
          }
        }
      }
    });
    const unfetchableSig = crypto
      .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET!)
      .update(unfetchablePayload)
      .digest('hex');
    const failClosedRes = await jsonRequest(baseUrl, 'POST', '/api/payments/razorpay/webhook', unfetchablePayload, {
      'Content-Type': 'application/json',
      'x-forwarded-proto': 'https',
      'x-razorpay-signature': unfetchableSig,
      'x-razorpay-event-id': 'evt_failclosed_001'
    });
    RazorpayService.setMockHandler({
      onCreateOrder: async (payload) => {
        const id = `order_test_${String(orderCounter++).padStart(4, '0')}`;
        return { id, amount: payload.amount, currency: payload.currency, status: 'created' };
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
    process.env.NODE_ENV = prevNodeEnvForWh;
    if (prevKeyId === undefined) delete process.env.RAZORPAY_KEY_ID;
    else process.env.RAZORPAY_KEY_ID = prevKeyId;
    if (prevKeySecret === undefined) delete process.env.RAZORPAY_KEY_SECRET;
    else process.env.RAZORPAY_KEY_SECRET = prevKeySecret;
    assert(
      failClosedRes.status === 502 && failClosedRes.body.success === false,
      'Production webhook fails closed (HTTP 502 retryable) when upstream payment fetch returns null'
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

    // Verify Room 3 (Mini) order & independent ₹700 / 12h booking quote + concurrency
    const listRes = await jsonRequest(baseUrl, 'GET', '/api/accommodations');
    const orderedNames = Array.isArray(listRes.body.data)
      ? (listRes.body.data as Array<{ name: string }>).map((d) => d.name)
      : [];
    assert(
      orderedNames.length === 4 &&
        orderedNames[0] === 'Room 1' &&
        orderedNames[1] === 'Room 2' &&
        orderedNames[2] === 'Room 3 (Mini)' &&
        orderedNames[3].toLowerCase().includes('hall'),
      'Accommodations API returns exact order: Room 1, Room 2, Room 3 (Mini), Devotee Hall'
    );

    const [room3RaceA, room3RaceB] = await Promise.allSettled([
      BookingService.createBookingHold({
        customerName: 'Pilgrim Three Alpha',
        phone: '9876543219',
        address: 'Kakinada, Andhra Pradesh',
        accommodationType: 'PRIVATE_ROOM',
        accommodationId: room3!._id.toString(),
        checkIn: checkInIso,
        checkOut: checkOutIso,
        adults: 2,
        children: 0,
        childrenAges: [],
        policyAccepted: true
      }),
      BookingService.createBookingHold({
        customerName: 'Pilgrim Three Beta',
        phone: '9876543220',
        address: 'Rajahmundry, Andhra Pradesh',
        accommodationType: 'PRIVATE_ROOM',
        accommodationId: room3!._id.toString(),
        checkIn: checkInIso,
        checkOut: checkOutIso,
        adults: 1,
        children: 0,
        childrenAges: [],
        policyAccepted: true
      })
    ]);
    const room3Success = [room3RaceA, room3RaceB].filter((r) => r.status === 'fulfilled');
    const room3Fail = [room3RaceA, room3RaceB].filter((r) => r.status === 'rejected');
    assert(
      room3Success.length === 1 && room3Fail.length === 1,
      'Room 3 (Mini) prevents concurrent double-booking while remaining independent of Room 1/2'
    );
    const heldRoom3 = (
      room3Success[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof BookingService.createBookingHold>>>
    ).value;
    assert(heldRoom3.baseAmount === 700, 'Room 3 (Mini) 12-hour base tariff is strictly ₹700');
    assert(
      heldRoom3.expectedAmountPaise === heldRoom3.totalAmount * 100,
      `Room 3 (Mini) backend quote converts to INR paise (${heldRoom3.expectedAmountPaise})`
    );
    await jsonRequest(baseUrl, 'POST', '/api/payments/razorpay/failed', {
      bookingId: heldRoom3.booking.bookingId,
      token: heldRoom3.bookingAccessToken,
      releaseHold: true
    });

    // Verify exact ₹700 (70000 paise) payable total when GST is disabled in Settings
    const prevSettings = await Settings.findOne().lean();
    await Settings.updateOne({}, { $set: { gstEnabled: false } }, { upsert: true });
    try {
      const noGstHold = await BookingService.createBookingHold({
        customerName: 'Pilgrim Three Quote',
        phone: '9876543221',
        address: 'Vadapalli, Andhra Pradesh',
        accommodationType: 'PRIVATE_ROOM',
        accommodationId: room3!._id.toString(),
        checkIn: checkInIso,
        checkOut: checkOutIso,
        adults: 2,
        children: 0,
        childrenAges: [],
        policyAccepted: true
      });
      assert(
        noGstHold.totalAmount === 700 && noGstHold.expectedAmountPaise === 70000,
        'Room 3 (Mini) 12h booking returns exact ₹700 (70000 paise) total when GST is disabled'
      );
      await jsonRequest(baseUrl, 'POST', '/api/payments/razorpay/failed', {
        bookingId: noGstHold.booking.bookingId,
        token: noGstHold.bookingAccessToken,
        releaseHold: true
      });
    } finally {
      if (prevSettings) {
        await Settings.updateOne({}, { $set: { gstEnabled: prevSettings.gstEnabled } });
      }
    }

    // ------------------------------------------------------------------
    // 8. Prerendered SEO, Favicons, Room 3 & Room Images Build Outputs
    // ------------------------------------------------------------------
    console.log('\n--- 8. SEO Prerender, Favicons & Asset Build Outputs ---');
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
      const room3DetailHtml = fs.readFileSync(path.join(webDistDir, 'rooms/room-3.html'), 'utf-8');
      assert(
        fs.existsSync(path.join(webDistDir, 'rooms/room-1.html')) &&
          fs.existsSync(path.join(webDistDir, 'rooms/room-2.html')) &&
          fs.existsSync(path.join(webDistDir, 'rooms/hall.html')) &&
          room3DetailHtml.includes('Room 3 (Mini)') &&
          room3DetailHtml.includes('700') &&
          room3DetailHtml.includes('/book/room-3'),
        'Prerendered /rooms/* detail HTML pages exist for all units including Room 3 (Mini)'
      );
      const rootVercelConfig = JSON.parse(
        fs.readFileSync(path.resolve(__dirname, '../../../vercel.json'), 'utf-8')
      );
      assert(
        Array.isArray(rootVercelConfig.rewrites) &&
          rootVercelConfig.rewrites.some((r: any) => r.source === '/book' && r.destination === '/') &&
          rootVercelConfig.rewrites.some((r: any) => r.source === '/book/:path*' && r.destination === '/') &&
          rootVercelConfig.rewrites.some((r: any) => r.source === '/status' && r.destination === '/') &&
          !rootVercelConfig.rewrites.some((r: any) => r.destination === '/index.html') &&
          !rootVercelConfig.rewrites.some((r: any) => String(r.source || '').startsWith('/api')),
        'vercel.json uses scoped client rewrites to "/" compatible with cleanUrls without capturing /api routes'
      );
      assert(
        homeHtml.includes('Room 3 (Mini)') &&
          homeHtml.includes('/book/room-3') &&
          homeHtml.includes('700'),
        'Prerendered homepage includes Room 3 (Mini) markup, ₹700 rate, and /book/room-3 link'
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
        robotsTxt.includes('Sitemap:') &&
          robotsTxt.includes('Disallow: /book') &&
          robotsTxt.includes('Disallow: /verify') &&
          robotsTxt.includes('Disallow: /reset-password'),
        'robots.txt guides crawlers and disallows transactional, reset, and QR verification routes'
      );
      assert(
        sitemapXml.includes('/rooms') &&
          sitemapXml.includes('/rooms/room-3') &&
          sitemapXml.includes('/contact') &&
          !sitemapXml.includes('/verify'),
        'sitemap.xml lists public canonical routes and excludes /verify'
      );

      const requiredDistAssets = [
        'favicon.ico',
        'favicon.svg',
        'favicon-48x48.png',
        'favicon-96x96.png',
        'favicon-192x192.png',
        'favicon-512x512.png',
        'apple-touch-icon.png',
        'site.webmanifest',
        'images/rooms/room-1-1200.webp',
        'images/rooms/room-2-1200.webp',
        'images/rooms/room-3-1200.webp',
        'images/rooms/hall-1200.webp',
        'images/rooms/shared-bath-1200.webp'
      ];
      for (const relPath of requiredDistAssets) {
        const full = path.join(webDistDir, relPath);
        assert(fs.existsSync(full) && fs.statSync(full).size > 400, `Built dist contains valid asset ${relPath}`);
      }
    } else {
      console.log('  (Skipped dist assertion because apps/web/dist was not present)');
    }

    // ------------------------------------------------------------------
    // 9. Owner Email Sync, Prasadam Inclusions, Confirmed PDF & QR Verify
    // ------------------------------------------------------------------
    console.log('\n--- 9. Owner Sync, Prasadam, Confirmed Booking PDF & QR Verification ---');

    // Verify prasadam calculations across all 4 room/hall units (no price change)
    assert(
      getPrasadamInclusionText({ name: 'Room 1', type: 'PRIVATE_ROOM' }).cardText ===
        '3 free laddus' &&
        getPrasadamInclusionText({ name: 'Room 1', type: 'PRIVATE_ROOM' }).cardRows.length === 1 &&
        getPrasadamInclusionText({ name: 'Room 2', type: 'PRIVATE_ROOM' }).cardText ===
          '3 free laddus' &&
        getPrasadamInclusionText({ name: 'Room 2', type: 'PRIVATE_ROOM' }).cardRows.length === 1,
      'Room 1 and Room 2 prasadam inclusions show "3 free laddus" with 1 laddu row'
    );
    assert(
      getPrasadamInclusionText({ name: 'Room 3 (Mini)', type: 'PRIVATE_ROOM' }).cardText ===
        '2 free laddus' &&
        getPrasadamInclusionText({ name: 'Room 3 (Mini)', type: 'PRIVATE_ROOM' }).cardRows.length === 1,
      'Room 3 (Mini) prasadam inclusion shows "2 free laddus" with 1 laddu row'
    );
    assert(
      getPrasadamInclusionText({ name: 'Hall', type: 'HALL' }).cardText ===
        '1 free laddu per booked bed' &&
        getPrasadamInclusionText({ name: 'Hall', type: 'HALL' }, 3).stayText === '3 free laddus',
      'Hall offers "1 free laddu per booked bed" and 3-bed booking shows "3 free laddus"'
    );

    // Owner email migration & legacy settings phone/WhatsApp sync
    const stagingHash = await bcrypt.hash('Staging@Vdr2026!', 12);
    const legacyOwner = await Owner.create({
      username: 'legacy_owner_sync',
      email: LEGACY_DEFAULT_OWNER_EMAIL,
      passwordHash: stagingHash,
      role: 'OWNER',
      isEmailVerified: true
    });
    await Settings.updateOne(
      {},
      { $set: { phone: '+91 8555085539', whatsapp: '+91 8555085539' } },
      { upsert: true }
    );
    const syncOutcome = await syncLegacyOwnerAndContacts(DEFAULT_OWNER_EMAIL);
    const syncedOwner = await Owner.findById(legacyOwner._id).select('+passwordHash');
    const syncedSettings = await Settings.findOne().lean();
    assert(
      syncOutcome.ownerEmailUpdated === true &&
        syncedOwner?.email === 'vishnuketa999@gmail.com' &&
        syncedOwner?.role === 'OWNER' &&
        syncedOwner?.passwordHash === stagingHash,
      'Legacy owner email updates to vishnuketa999@gmail.com without losing role or password hash'
    );
    assert(
      syncOutcome.settingsUpdated === true &&
        syncedSettings?.phone === SETTINGS_DEFAULT_PHONE_STRING &&
        syncedSettings?.whatsapp === PROPERTY_WHATSAPP.display,
      'Property contacts migrate to verified desk numbers & +91 72072 02844 WhatsApp'
    );

    // Staging account forgot-password -> reset-password -> change-password flow
    const stagingOwner = await Owner.create({
      username: 'staging_owner',
      email: 'staging-reset@vadapallitemple.example',
      passwordHash: await bcrypt.hash('StageInit@2026!', 12),
      role: 'OWNER',
      isEmailVerified: true
    });
    const rawResetToken = stagingOwner.createPasswordResetToken();
    await stagingOwner.save();
    const resetRes = await jsonRequest(baseUrl, 'POST', '/api/admin/reset-password', {
      token: rawResetToken,
      newPassword: 'StageReset@2026!'
    });
    assert(resetRes.status === 200 && resetRes.body.success === true, 'Staging owner password reset token succeeds');
    const stagingLoginRes = await jsonRequest(baseUrl, 'POST', '/api/admin/login', {
      username: 'staging_owner',
      password: 'StageReset@2026!'
    });
    const stagingJwt = String(stagingLoginRes.body.token || '');
    assert(stagingLoginRes.status === 200 && Boolean(stagingJwt), 'Staging owner authenticates with reset password');
    const changePwRes = await jsonRequest(
      baseUrl,
      'POST',
      '/api/admin/change-password',
      {
        currentPassword: 'StageReset@2026!',
        newPassword: 'StageFinal@2026!'
      },
      { Authorization: `Bearer ${stagingJwt}` }
    );
    assert(changePwRes.status === 200 && changePwRes.body.success === true, 'Authenticated owner change-password succeeds');

    // Multi-bed (3-bed) Devotee Hall booking lifecycle: Unpaid -> Paid/Pending -> Confirmed PDF & QR -> Cancelled QR
    const hallBedsAll = await Bed.find().sort({ bedNumber: 1 });
    const threeHallBedIds = hallBedsAll.slice(0, 3).map((b) => b._id.toString());
    const futureCheckIn = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
    const futureCheckOut = new Date(Date.now() + 84 * 60 * 60 * 1000).toISOString();
    const hallDoc = await Accommodation.findOne({ type: 'HALL' });

    const hall3Hold = await BookingService.createBookingHold({
      customerName: 'Pilgrim Multi Bed',
      phone: '9876543288',
      address: 'Amalapuram, Andhra Pradesh',
      accommodationType: 'HALL',
      accommodationId: hallDoc!._id.toString(),
      bedIds: threeHallBedIds,
      checkIn: futureCheckIn,
      checkOut: futureCheckOut,
      adults: 3,
      children: 0,
      childrenAges: [],
      policyAccepted: true
    });

    // Unpaid booking must never yield confirmed PDF or paid state
    const unpaidPdfRes = await binaryRequest(
      baseUrl,
      `/api/bookings/${encodeURIComponent(hall3Hold.bookingId)}/pdf`,
      { 'X-Booking-Token': hall3Hold.bookingAccessToken }
    );
    const unpaidStatusRes = await jsonRequest(
      baseUrl,
      'GET',
      `/api/bookings/status/${encodeURIComponent(hall3Hold.bookingId)}`,
      undefined,
      { 'X-Booking-Token': hall3Hold.bookingAccessToken }
    );
    assert(
      unpaidPdfRes.status === 403 &&
        (unpaidStatusRes.body.data as any)?.paymentStatus === 'PENDING' &&
        !(unpaidStatusRes.body.data as any)?.verificationToken,
      'Unpaid stay is rejected from PDF download (403) and never shows as paid or leaks QR token'
    );

    // Record verified Razorpay settlement via server-to-server service (Paid — awaiting owner confirmation)
    await Booking.updateOne(
      { bookingId: hall3Hold.bookingId },
      {
        $set: {
          paymentProvider: 'RAZORPAY',
          paymentStatus: 'VERIFIED',
          bookingStatus: 'CONFIRMATION_PENDING',
          paymentVerifiedAt: new Date(),
          razorpayOrderId: 'order_test_hall3beds',
          razorpayPaymentId: 'pay_test_hall3beds_001',
          paymentReference: 'pay_test_hall3beds_001'
        }
      }
    );

    // While CONFIRMATION_PENDING (Paid — awaiting owner confirmation), PDF MUST still be blocked with exact status message
    const pendingConfirmPdfRes = await binaryRequest(
      baseUrl,
      `/api/bookings/${encodeURIComponent(hall3Hold.bookingId)}/pdf`,
      { 'X-Booking-Token': hall3Hold.bookingAccessToken }
    );
    const pendingConfirmJson = JSON.parse(pendingConfirmPdfRes.buffer.toString('utf-8') || '{}');
    assert(
      pendingConfirmPdfRes.status === 403 &&
        String(pendingConfirmJson.message || '').includes('Paid — awaiting owner confirmation'),
      'Paid booking awaiting owner confirmation returns 403 with "Paid — awaiting owner confirmation" message'
    );

    // Owner authenticates cleanly and confirms the 3-bed Hall booking
    const freshOwnerToken = (
      await jsonRequest(baseUrl, 'POST', '/api/admin/login', {
        username: 'staging_owner',
        password: 'StageFinal@2026!'
      })
    ).body.token as string;
    const ownerConfirmHallRes = await jsonRequest(
      baseUrl,
      'PATCH',
      `/api/admin/bookings/${encodeURIComponent(hall3Hold.bookingId)}/confirm`,
      {},
      { Authorization: `Bearer ${freshOwnerToken}` }
    );
    assert(ownerConfirmHallRes.status === 200, 'Owner confirms 3-bed Hall reservation');

    const confirmedHallBooking = await Booking.findOne({ bookingId: hall3Hold.bookingId });
    const qrToken = confirmedHallBooking?.verificationToken || '';
    const qrUrl = buildQrVerificationUrl(qrToken);
    assert(
      qrToken.length >= 24 &&
        qrUrl.startsWith('https://') &&
        !qrUrl.includes('Pilgrim') &&
        !qrUrl.includes('9876543288') &&
        !qrUrl.includes(hall3Hold.bookingId),
      'QR verification URL is HTTPS with random unguessable token and excludes all guest PII & booking ID'
    );

    // Unauthenticated PDF download must fail (403)
    const anonPdfRes = await binaryRequest(
      baseUrl,
      `/api/bookings/${encodeURIComponent(hall3Hold.bookingId)}/pdf`
    );
    assert(anonPdfRes.status === 403, 'Unauthenticated PDF download request is blocked (403)');

    // Verified guest PDF download succeeds
    const guestPdfRes = await binaryRequest(
      baseUrl,
      `/api/bookings/${encodeURIComponent(hall3Hold.bookingId)}/pdf`,
      { 'X-Booking-Token': hall3Hold.bookingAccessToken }
    );
    assert(
      guestPdfRes.status === 200 &&
        (guestPdfRes.headers.get('content-type') || '').includes('application/pdf') &&
        (guestPdfRes.headers.get('cache-control') || '').includes('no-store') &&
        (guestPdfRes.headers.get('x-robots-tag') || '').includes('noindex') &&
        guestPdfRes.buffer.subarray(0, 5).toString('utf-8') === '%PDF-',
      'Verified guest receives valid PDF with no-store & noindex headers'
    );

    // Owner PDF download succeeds
    const ownerPdfRes = await binaryRequest(
      baseUrl,
      `/api/bookings/${encodeURIComponent(hall3Hold.bookingId)}/pdf`,
      { Authorization: `Bearer ${freshOwnerToken}` }
    );
    assert(
      ownerPdfRes.status === 200 && ownerPdfRes.buffer.subarray(0, 5).toString('utf-8') === '%PDF-',
      'Owner session can also download confirmed booking PDF'
    );

    // QR Scan verification returns minimum non-PII public fields + no-store + noindex
    const verifyValidRes = await jsonRequest(
      baseUrl,
      'GET',
      `/api/bookings/verify/${encodeURIComponent(qrToken)}`
    );
    const verifyData = (verifyValidRes.body.data || {}) as Record<string, unknown>;
    assert(
      verifyValidRes.status === 200 &&
        verifyValidRes.body.valid === true &&
        verifyValidRes.body.status === 'VALID' &&
        (verifyValidRes.headers.get('cache-control') || '').includes('no-store') &&
        (verifyValidRes.headers.get('x-robots-tag') || '').includes('noindex') &&
        Array.isArray(verifyData.bedNumbers) &&
        verifyData.bedNumbers.length === 3 &&
        verifyData.prasadamHeading === 'Free prasadam with your stay' &&
        verifyData.prasadamText === '3 free laddus' &&
        verifyData.customerName === undefined &&
        verifyData.phone === undefined &&
        verifyData.address === undefined,
      'QR verification returns Valid 3-bed reservation & prasadam with zero guest PII'
    );

    // Invalid token returns 404 & valid: false
    const verifyInvalidRes = await jsonRequest(
      baseUrl,
      'GET',
      '/api/bookings/verify/invalid_nonexistent_token_123456'
    );
    assert(
      verifyInvalidRes.status === 404 && verifyInvalidRes.body.valid === false,
      'Invalid QR verification token is rejected (HTTP 404, valid: false)'
    );

    // Cancel / invalidate booking -> existing QR token must no longer verify as valid
    await jsonRequest(
      baseUrl,
      'PATCH',
      `/api/admin/bookings/${encodeURIComponent(hall3Hold.bookingId)}/reject`,
      { reason: 'Test cancellation invalidation check' },
      { Authorization: `Bearer ${freshOwnerToken}` }
    );
    const verifyCancelledRes = await jsonRequest(
      baseUrl,
      'GET',
      `/api/bookings/verify/${encodeURIComponent(qrToken)}`
    );
    assert(
      verifyCancelledRes.body.valid === false && verifyCancelledRes.body.status === 'CANCELLED',
      'Cancelled/rejected booking QR scan immediately reports invalid/cancelled'
    );

    // ---------------------------------------------------------
    // 10. ROOM 3 (MINI) QUOTE & AVAILABILITY, OWNER MEDIA UPLOAD & ROOM EDIT, PASSWORD RESET RECOVERY
    // ---------------------------------------------------------
    await Settings.updateOne({}, { $set: { gstEnabled: true, gstPercent: 12 } }, { upsert: true });
    const room3Doc = await Accommodation.findOne({ $or: [{ slug: 'room-3' }, { name: /room\s*3|mini/i }] });
    assert(Boolean(room3Doc), 'Room 3 (Mini) exists in database with canonical record');
    const room3Id = room3Doc!._id.toString();

    const quote12CheckIn = new Date(Date.now() + 96 * 60 * 60 * 1000).toISOString();
    const quote12CheckOut = new Date(Date.now() + 108 * 60 * 60 * 1000).toISOString();
    const quote24CheckOut = new Date(Date.now() + 120 * 60 * 60 * 1000).toISOString();

    const quote12Res = await jsonRequest(
      baseUrl,
      'GET',
      `/api/bookings/quote?accommodationId=${encodeURIComponent(room3Id)}&checkIn=${encodeURIComponent(quote12CheckIn)}&checkOut=${encodeURIComponent(quote12CheckOut)}`
    );
    const quote12Data = (quote12Res.body.data || {}) as Record<string, unknown>;
    assert(
      quote12Res.status === 200 &&
        quote12Data.slug === 'room-3' &&
        quote12Data.baseAmount === 700 &&
        quote12Data.gstAmount === 84 &&
        quote12Data.totalAmount === 784 &&
        quote12Data.expectedAmountPaise === 78400,
      'GET /api/bookings/quote returns exact Room 3 12-hour server quote (Rs 700 + Rs 84 GST = Rs 784)'
    );

    const quote24Res = await jsonRequest(
      baseUrl,
      'GET',
      `/api/bookings/quote?accommodationId=${encodeURIComponent(room3Id)}&checkIn=${encodeURIComponent(quote12CheckIn)}&checkOut=${encodeURIComponent(quote24CheckOut)}`
    );
    const quote24Data = (quote24Res.body.data || {}) as Record<string, unknown>;
    assert(
      quote24Res.status === 200 &&
        quote24Data.baseAmount === 1400 &&
        quote24Data.gstAmount === 168 &&
        quote24Data.totalAmount === 1568 &&
        quote24Data.expectedAmountPaise === 156800,
      'GET /api/bookings/quote returns exact Room 3 24-hour server quote (Rs 1,400 + Rs 168 GST = Rs 1,568)'
    );

    // Booked Room 3 slot -> unavailable, open Room 3 slot -> available, total privateRooms === 3
    const openAvailRes = await jsonRequest(
      baseUrl,
      'GET',
      `/api/bookings/availability?checkIn=${encodeURIComponent(quote12CheckIn)}&checkOut=${encodeURIComponent(quote12CheckOut)}`
    );
    const openSummary = (openAvailRes.body.summary as Record<string, Record<string, number>>) || {};
    const openAccomms = (openAvailRes.body.accommodations as Array<Record<string, unknown>>) || [];
    const openRoom3Avail = openAccomms.find((a) => a.slug === 'room-3');
    assert(
      openAvailRes.status === 200 &&
        openSummary.privateRooms?.total === 3 &&
        openRoom3Avail?.available === true,
      'Availability API reflects all 3 private rooms and marks unbooked Room 3 slot available'
    );

    await BookingService.createBookingHold({
      customerName: 'Room Three Test Guest',
      phone: '9951783995',
      address: 'Vadapalli, AP',
      accommodationType: 'PRIVATE_ROOM',
      accommodationId: room3Id,
      bedIds: [],
      checkIn: quote12CheckIn,
      checkOut: quote12CheckOut,
      adults: 2,
      children: 0,
      childrenAges: [],
      policyAccepted: true
    });

    const bookedAvailRes = await jsonRequest(
      baseUrl,
      'GET',
      `/api/bookings/availability?checkIn=${encodeURIComponent(quote12CheckIn)}&checkOut=${encodeURIComponent(quote12CheckOut)}`
    );
    const bookedAccomms = (bookedAvailRes.body.accommodations as Array<Record<string, unknown>>) || [];
    const bookedRoom3Avail = bookedAccomms.find((a) => a.slug === 'room-3');
    assert(
      bookedAvailRes.status === 200 &&
        bookedRoom3Avail?.available === false &&
        (bookedAvailRes.body.summary as Record<string, Record<string, number>>)?.privateRooms?.available === 2,
      'Booked Room 3 slot reports available: false while preserving total privateRooms = 3'
    );

    // Unauthenticated requests cannot upload room images or edit accommodations
    const tinyPngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
    const unauthUploadRes = await jsonRequest(baseUrl, 'POST', '/api/admin/uploads/room-image', {
      filename: 'unauth.png',
      mimeType: 'image/png',
      dataBase64: tinyPngBase64
    });
    const unauthEditRes = await jsonRequest(baseUrl, 'PUT', `/api/admin/accommodations/${room3Id}`, {
      description: 'Unauthorized attempt should fail cleanly'
    });
    assert(
      unauthUploadRes.status === 401 && unauthEditRes.status === 401,
      'Unauthenticated owner room upload and accommodation edits are rejected (HTTP 401)'
    );

    // Non-image spoofed payload fails magic-byte verification
    const badMagicUploadRes = await jsonRequest(
      baseUrl,
      'POST',
      '/api/admin/uploads/room-image',
      {
        filename: 'fake.png',
        mimeType: 'image/png',
        dataBase64: Buffer.from('not-a-real-png-binary-header-here').toString('base64')
      },
      { Authorization: `Bearer ${freshOwnerToken}` }
    );
    assert(
      badMagicUploadRes.status === 400 &&
        String(badMagicUploadRes.body.message || '').includes('magic') === false &&
        String(badMagicUploadRes.body.message || '').includes('signature'),
      'Spoofed non-image upload fails server-side magic byte check (HTTP 400)'
    );

    // Authenticated owner uploads persistent PNG -> served at /api/accommodations/media/:id + saved on Room 3
    const validUploadRes = await jsonRequest(
      baseUrl,
      'POST',
      '/api/admin/uploads/room-image',
      {
        filename: 'room3-custom-cover.png',
        mimeType: 'image/png',
        dataBase64: tinyPngBase64
      },
      { Authorization: `Bearer ${freshOwnerToken}` }
    );
    const uploadedImageUrl = String((validUploadRes.body.data as Record<string, unknown> | undefined)?.url || '');
    assert(
      validUploadRes.status === 201 && uploadedImageUrl.startsWith('/api/accommodations/media/'),
      'Authenticated owner upload stores persistent MediaAsset and returns canonical media URL'
    );

    const mediaFetchRes = await binaryRequest(baseUrl, uploadedImageUrl);
    assert(
      mediaFetchRes.status === 200 &&
        (mediaFetchRes.headers.get('content-type') || '').includes('image/png') &&
        (mediaFetchRes.headers.get('x-content-type-options') || '').toLowerCase() === 'nosniff' &&
        mediaFetchRes.buffer.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])),
      'Public media endpoint serves persisted PNG bytes with strict MIME and nosniff headers'
    );

    const updatedDescription = 'Cozy newly verified ground-floor sanctuary suite for pilgrims.';
    const updatedAmenities = ['Air Conditioning', 'Attached Bath', 'Geyser'];
    const updateRoom3Res = await jsonRequest(
      baseUrl,
      'PUT',
      `/api/admin/accommodations/${room3Id}`,
      {
        description: updatedDescription,
        amenities: updatedAmenities,
        coverImage: uploadedImageUrl,
        images: [uploadedImageUrl]
      },
      { Authorization: `Bearer ${freshOwnerToken}` }
    );
    assert(updateRoom3Res.status === 200 && updateRoom3Res.body.success === true, 'Owner room edit PUT succeeds');

    const publicListRes = await jsonRequest(baseUrl, 'GET', '/api/accommodations');
    const publicRoom3 = ((publicListRes.body.data as Array<Record<string, unknown>>) || []).find(
      (item) => item.slug === 'room-3'
    );
    assert(
      publicListRes.status === 200 &&
        publicRoom3?.description === updatedDescription &&
        publicRoom3?.coverImage === uploadedImageUrl &&
        Array.isArray(publicRoom3?.images) &&
        (publicRoom3.images as string[]).includes(uploadedImageUrl),
      'Public /api/accommodations returns persisted owner description, amenities, coverImage, and gallery'
    );

    // Owner forgot-password -> generic non-enumerating response -> EmailService token delivery -> single-use reset
    let capturedResetUrl = '';
    EmailService.setTestObserver((msg) => {
      if (msg.kind === 'PASSWORD_RESET' && msg.actionUrl) {
        capturedResetUrl = msg.actionUrl;
      }
    });
    const forgotRealRes = await jsonRequest(
      baseUrl,
      'POST',
      '/api/admin/forgot-password',
      { email: 'staging-reset@vadapallitemple.example' },
      { 'X-Forwarded-For': '198.51.100.77' }
    );
    const forgotUnknownRes = await jsonRequest(
      baseUrl,
      'POST',
      '/api/admin/forgot-password',
      { email: 'does-not-exist@vadapallitemple.example' },
      { 'X-Forwarded-For': '198.51.100.77' }
    );
    assert(
      forgotRealRes.status === 200 &&
        forgotUnknownRes.status === 200 &&
        forgotRealRes.body.message === forgotUnknownRes.body.message,
      'POST /api/admin/forgot-password returns identical generic response regardless of email existence'
    );

    const parsedResetToken = new URL(capturedResetUrl).searchParams.get('token') || '';
    assert(Boolean(parsedResetToken), 'Password reset email delivers reset URL containing single-use token');

    const ephemeralResetPw = `Ephemeral_${crypto.randomBytes(6).toString('hex')}!9`;
    const completeResetRes = await jsonRequest(
      baseUrl,
      'POST',
      '/api/admin/reset-password',
      {
        token: parsedResetToken,
        newPassword: ephemeralResetPw
      },
      { 'X-Forwarded-For': '198.51.100.77' }
    );
    assert(completeResetRes.status === 200 && completeResetRes.body.success === true, 'Reset link completes password update');

    const reuseResetRes = await jsonRequest(
      baseUrl,
      'POST',
      '/api/admin/reset-password',
      {
        token: parsedResetToken,
        newPassword: `${ephemeralResetPw}_retry`
      },
      { 'X-Forwarded-For': '198.51.100.78' }
    );
    assert(reuseResetRes.status === 400, 'Used password reset token is rejected on replay (HTTP 400)');

    const postResetLoginRes = await jsonRequest(
      baseUrl,
      'POST',
      '/api/admin/login',
      {
        username: 'staging-reset@vadapallitemple.example',
        password: ephemeralResetPw
      },
      { 'X-Forwarded-For': '198.51.100.78' }
    );
    assert(
      postResetLoginRes.status === 200 && Boolean(postResetLoginRes.body.token),
      'Owner can sign in using owner email alias and newly reset password'
    );

    // Owner username migration ("owner" -> "vishnusara") reuses record cleanly with zero duplicates
    await Owner.updateOne({ _id: legacyOwner._id }, { $set: { username: 'owner' } });
    const countBeforeUsernameSync = await Owner.countDocuments();
    const renamedSync = await syncLegacyOwnerAndContacts(DEFAULT_OWNER_EMAIL, 'VishnuSara');
    const resolvedRenamed = await resolveTargetOwnerRecord({
      targetUsername: 'VishnuSara',
      targetEmail: DEFAULT_OWNER_EMAIL
    });
    const countAfterUsernameSync = await Owner.countDocuments();
    assert(
      renamedSync.ownerUsernameUpdated === true &&
        resolvedRenamed?._id.toString() === legacyOwner._id.toString() &&
        resolvedRenamed?.username === 'vishnusara' &&
        resolvedRenamed?.email === 'vishnuketa999@gmail.com' &&
        resolvedRenamed?.role === 'OWNER' &&
        resolvedRenamed?.passwordHash === stagingHash &&
        countAfterUsernameSync === countBeforeUsernameSync,
      'Renaming ADMIN_USERNAME to VishnuSara reuses existing owner record without creating duplicates or losing role'
    );

    // Verify root and workspace vercel.json rewrites include /reset-password & preserve /book, /rooms, /status
    for (const vjPath of [
      path.resolve(__dirname, '../../../vercel.json'),
      path.resolve(__dirname, '../../../apps/web/vercel.json')
    ]) {
      const cfg = JSON.parse(fs.readFileSync(vjPath, 'utf-8')) as {
        rewrites?: Array<{ source: string; destination: string }>;
      };
      const sources = new Set((cfg.rewrites || []).map((r) => `${r.source}->${r.destination}`));
      assert(
        sources.has('/reset-password->/') &&
          sources.has('/reset-password/:path*->/') &&
          sources.has('/verify-email->/') &&
          sources.has('/book->/') &&
          sources.has('/rooms/:path*->/') &&
          sources.has('/status->/'),
        `${path.relative(path.resolve(__dirname, '../../..'), vjPath)} includes scoped /reset-password and core booking rewrites`
      );
    }

    // Rate limiting check on QR verification endpoint (30 req / 5 min) — run after functional checks
    let hitRateLimit = false;
    for (let i = 0; i < 32; i++) {
      const r = await jsonRequest(baseUrl, 'GET', '/api/bookings/verify/ratelimit_probe_token_00000');
      if (r.status === 429) {
        hitRateLimit = true;
        break;
      }
    }
    assert(hitRateLimit, 'QR verification endpoint enforces rate limiting (HTTP 429)');
  } finally {
    EmailService.setTestObserver(null);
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
