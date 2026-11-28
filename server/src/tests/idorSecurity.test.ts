import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Booking } from '../models/Booking';
import { Accommodation } from '../models/Accommodation';
import { Owner } from '../models/Owner';
import {
  generateBookingAccessToken,
  verifyBookingAccessToken,
  maskCustomerPII,
  getJwtSecret
} from '../utils/security';
import {
  requireBookingOwnership,
  BookingAuthorizedRequest
} from '../middleware/ownershipMiddleware';

async function runIdorSecurityTests() {
  console.log('🔒 [Vadapalli Security] Starting Comprehensive IDOR & Resource Ownership Tests...\n');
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

  // 1. In-Memory Mongo Replica Set
  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const uri = replSet.getUri();
  await mongoose.connect(uri);

  try {
    // Seed test accommodation
    const room = await Accommodation.create({
      name: 'Room 1',
      type: 'PRIVATE_ROOM',
      description: 'Large private room with attached bathroom. Maximum 2 adults and up to 2 children.',
      pricePerDay: 1000,
      capacity: { adults: 2, children: 2 },
      bathroomType: 'Attached',
      active: true
    });

    // Seed test Owner account
    const ownerPassword = await bcrypt.hash('Vadapalli@Admin2026!', 12);
    const owner = await Owner.create({
      username: 'templeowner',
      email: 'owner@vadapallitemple.com',
      passwordHash: ownerPassword,
      role: 'OWNER',
      isEmailVerified: true
    });

    // Seed devotee bookings: Devotee A and Devotee B
    const bookingA = await Booking.create({
      bookingId: 'VAD-2026-00001',
      customerName: 'Ruthish Devotee',
      phone: '9876543210',
      address: 'Hyderabad, Telangana',
      checkIn: new Date('2026-11-20T10:00:00.000Z'),
      checkOut: new Date('2026-11-20T22:00:00.000Z'),
      adults: 2,
      children: 0,
      accommodationType: 'PRIVATE_ROOM',
      accommodationId: room._id,
      baseAmount: 1000,
      gstRate: 12,
      gstAmount: 120,
      totalAmount: 1120,
      bookingStatus: 'PENDING_PAYMENT',
      paymentStatus: 'PENDING',
      policyAccepted: true,
      adminNotes: 'Confidential: VIP devotee from Hyderabad'
    });

    const bookingB = await Booking.create({
      bookingId: 'VAD-2026-00002',
      customerName: 'Srikanth Sharma',
      phone: '9123456780',
      address: 'Vijayawada, AP',
      checkIn: new Date('2026-11-21T10:00:00.000Z'),
      checkOut: new Date('2026-11-21T22:00:00.000Z'),
      adults: 2,
      children: 1,
      accommodationType: 'PRIVATE_ROOM',
      accommodationId: room._id,
      baseAmount: 1000,
      gstRate: 12,
      gstAmount: 120,
      totalAmount: 1120,
      bookingStatus: 'CONFIRMED',
      paymentStatus: 'VERIFIED',
      policyAccepted: true,
      adminNotes: 'Room 1 allotted'
    });

    // ----------------------------------------------------
    // Scenario 1: PII Masking on Public/Unauthenticated Lookup
    // ----------------------------------------------------
    console.log('--- Scenario 1: PII Masking on Unauthenticated Status Lookup ---');
    const maskedA = maskCustomerPII(bookingA);
    assert(maskedA.isPIIMasked === true, 'Masked booking flags isPIIMasked as true');
    assert(maskedA.customerName !== 'Ruthish Devotee', 'Full customer name is not exposed in cleartext');
    assert(maskedA.customerName.includes('*'), 'Customer name contains redaction asterisks');
    assert(maskedA.phone === '98******10', 'Phone number is masked leaving only boundary digits (98******10)');
    assert(maskedA.address === 'Hyd*****', 'Address is masked leaving only prefix (Hyd*****)');
    assert(maskedA.adminNotes === undefined, 'Confidential adminNotes are completely stripped');
    assert(maskedA.totalAmount === 1120, 'Non-sensitive totalAmount remains visible to devotee');

    // ----------------------------------------------------
    // Scenario 2: Cryptographic Capability Token Generation & Verification
    // ----------------------------------------------------
    console.log('\n--- Scenario 2: Cryptographic Capability Token Workflow ---');
    const tokenA = generateBookingAccessToken(bookingA.bookingId, bookingA.phone);
    assert(typeof tokenA === 'string' && tokenA.length > 50, 'Generates high-entropy signed capability token');

    const verifiedA = verifyBookingAccessToken(tokenA);
    assert(verifiedA !== null, 'Valid capability token successfully verifies');
    assert(verifiedA?.bookingId === bookingA.bookingId, 'Decoded token matches target bookingId');
    assert(verifiedA?.phone === bookingA.phone, 'Decoded token matches registered customer phone');

    // Tampered token test
    const tamperedToken = tokenA.slice(0, -6) + 'abcdef';
    assert(verifyBookingAccessToken(tamperedToken) === null, 'Tampered token is strictly rejected');

    // Mismatched secret test
    const foreignToken = jwt.sign({ bookingId: 'VAD-2026-00001', type: 'BOOKING_ACCESS' }, 'attacker-fake-secret');
    assert(verifyBookingAccessToken(foreignToken) === null, 'Forged token with arbitrary secret is rejected');

    // ----------------------------------------------------
    // Scenario 3: IDOR Attack Prevention on Booking Modification / Cancellation
    // Attacker tries to cancel Booking A without authorization
    // ----------------------------------------------------
    console.log('\n--- Scenario 3: IDOR Defense on Booking Cancellation ---');

    const createMockRes = () => {
      const res: any = {};
      res.statusCode = 200;
      res.status = (code: number) => {
        res.statusCode = code;
        return res;
      };
      res.json = (data: any) => {
        res.body = data;
        return res;
      };
      return res;
    };

    // 3a: Unauthenticated attacker provides only bookingId
    let mockReq: any = {
      params: { id: bookingA.bookingId },
      headers: {},
      body: {}
    };
    let mockRes = createMockRes();
    let nextCalled = false;

    await requireBookingOwnership(mockReq, mockRes, () => { nextCalled = true; });
    assert(!nextCalled, 'Attacker without credentials is blocked before handler execution');
    assert(mockRes.statusCode === 403, 'Returns 403 Forbidden on unauthorized cancellation attempt');
    assert(mockRes.body.success === false, 'Response body indicates operation failure');

    // 3b: Attacker provides Devotee B token while targeting Booking A (IDOR attempt)
    const tokenB = generateBookingAccessToken(bookingB.bookingId, bookingB.phone);
    mockReq = {
      params: { id: bookingA.bookingId },
      headers: { 'x-booking-token': tokenB },
      body: {}
    };
    mockRes = createMockRes();
    nextCalled = false;

    await requireBookingOwnership(mockReq, mockRes, () => { nextCalled = true; });
    assert(!nextCalled, 'Attacker using another customer token is blocked from accessing target booking');
    assert(mockRes.statusCode === 403, 'Returns 403 Forbidden for cross-booking token mismatch');

    // 3c: Legitimate Devotee A provides valid capability token
    mockReq = {
      params: { id: bookingA.bookingId },
      headers: { 'x-booking-token': tokenA },
      body: {}
    };
    mockRes = createMockRes();
    nextCalled = false;

    await requireBookingOwnership(mockReq, mockRes, () => { nextCalled = true; });
    assert(nextCalled, 'Legitimate customer with valid token is authorized');
    assert(mockReq.bookingAuth.isDevotee === true, 'Request correctly flagged as verified Devotee');
    assert(mockReq.booking.bookingId === bookingA.bookingId, 'Attached booking matches target record');

    // 3d: Legitimate Devotee A provides registered phone number verification
    mockReq = {
      params: { id: bookingA.bookingId },
      headers: { 'x-booking-phone': '9876543210' },
      body: {}
    };
    mockRes = createMockRes();
    nextCalled = false;

    await requireBookingOwnership(mockReq, mockRes, () => { nextCalled = true; });
    assert(nextCalled, 'Legitimate customer with matching phone number is authorized');
    assert(mockReq.bookingAuth.verifiedPhone === '9876543210', 'Attached phone matches registered devotee phone');

    // ----------------------------------------------------
    // Scenario 4: IDOR Defense on Payment UTR Submission
    // ----------------------------------------------------
    console.log('\n--- Scenario 4: IDOR Defense on Payment UTR Submission ---');

    // Attacker tries to submit payment reference for someone else's booking
    mockReq = {
      params: { id: bookingA.bookingId },
      headers: {},
      body: { paymentReference: 'ATTACKER_FAKE_UTR_123456' }
    };
    mockRes = createMockRes();
    nextCalled = false;

    await requireBookingOwnership(mockReq, mockRes, () => { nextCalled = true; });
    assert(!nextCalled, 'Attacker cannot submit payment UTR without ownership proof');
    assert(mockRes.statusCode === 403, 'Rejects unauthorized payment modification with 403 Forbidden');

    // ----------------------------------------------------
    // Scenario 5: IDOR Defense on Payment Initiation
    // ----------------------------------------------------
    console.log('\n--- Scenario 5: IDOR Defense on Payment Initiation ---');

    // Attacker tries to initiate payment on an arbitrary booking
    mockReq = {
      body: { bookingId: bookingA.bookingId },
      params: {},
      headers: {}
    };
    mockRes = createMockRes();
    nextCalled = false;

    await requireBookingOwnership(mockReq, mockRes, () => { nextCalled = true; });
    assert(!nextCalled, 'Attacker cannot initiate gateway payment on someone else\'s booking');
    assert(mockRes.statusCode === 403, 'Returns 403 Forbidden on unauthorized payment initiation');

    // Authorized initiation with token
    mockReq = {
      body: { bookingId: bookingA.bookingId, token: tokenA },
      params: {},
      headers: {}
    };
    mockRes = createMockRes();
    nextCalled = false;

    await requireBookingOwnership(mockReq, mockRes, () => { nextCalled = true; });
    assert(nextCalled, 'Payment initiation permitted with valid capability token');

    // ----------------------------------------------------
    // Scenario 6: Temple Owner Administrative Authorization
    // ----------------------------------------------------
    console.log('\n--- Scenario 6: Owner Administrative Access to Resources ---');

    const ownerToken = jwt.sign(
      { id: owner._id, username: owner.username, role: owner.role },
      getJwtSecret(),
      { expiresIn: '4h' }
    );

    mockReq = {
      params: { id: bookingA.bookingId },
      headers: { authorization: `Bearer ${ownerToken}` },
      body: {}
    };
    mockRes = createMockRes();
    nextCalled = false;

    await requireBookingOwnership(mockReq, mockRes, () => { nextCalled = true; });
    assert(nextCalled, 'Temple Owner is authorized across all bookings without needing customer token');
    assert(mockReq.bookingAuth.isOwner === true, 'Request correctly flagged as verified Owner');
    assert(mockReq.owner.username === 'templeowner', 'Owner document correctly resolved');

    // ----------------------------------------------------
    // Scenario 7: Resilient ID Validation (No CastErrors)
    // ----------------------------------------------------
    console.log('\n--- Scenario 7: Resilient ID Lookup & CastError Prevention ---');

    // Lookup with malformed non-ObjectId string
    mockReq = {
      params: { id: 'invalid-non-object-id-1234' },
      headers: { 'x-booking-token': tokenA },
      body: {}
    };
    mockRes = createMockRes();
    nextCalled = false;

    await requireBookingOwnership(mockReq, mockRes, () => { nextCalled = true; });
    assert(!nextCalled, 'Non-existent booking ID safely halts without throwing CastError');
    assert(mockRes.statusCode === 404, 'Returns clean 404 Booking not found');

    console.log('\n======================================================');
    console.log(`IDOR SECURITY TEST SUMMARY: ${passedCount} Passed, ${failedCount} Failed`);
    console.log('======================================================\n');

    if (failedCount > 0) {
      process.exit(1);
    }
  } catch (error) {
    console.error('Test execution error:', error);
    process.exit(1);
  } finally {
    await mongoose.disconnect();
    await replSet.stop();
  }
}

runIdorSecurityTests();
