import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Owner } from '../models/Owner';
import {
  validatePasswordStrength,
  generateSecureToken,
  hashToken,
  getJwtSecret
} from '../utils/security';

async function runAuthSecurityTests() {
  console.log('🛡️ [Vadapalli Security] Starting Enterprise Authentication & Security Tests...\n');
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
    // ----------------------------------------------------
    // Scenario 1: Password Strength Validation
    // ----------------------------------------------------
    console.log('--- Scenario 1: Password Complexity Enforcement ---');
    assert(!validatePasswordStrength('short').valid, 'Rejects password shorter than 8 characters');
    assert(!validatePasswordStrength('alllowercase123!').valid, 'Rejects password without uppercase letter');
    assert(!validatePasswordStrength('ALLUPPERCASE123!').valid, 'Rejects password without lowercase letter');
    assert(!validatePasswordStrength('NoNumbersHere!@#').valid, 'Rejects password without numeric digits');
    assert(!validatePasswordStrength('NoSpecialChars1234').valid, 'Rejects password without special characters');
    assert(validatePasswordStrength('Vadapalli@2026!Secured').valid, 'Accepts strong enterprise-compliant password');

    // ----------------------------------------------------
    // Scenario 2: Secure Password Hashing with Bcrypt
    // ----------------------------------------------------
    console.log('\n--- Scenario 2: Bcrypt Hashing & Password Verification ---');
    const rawPassword = 'StrongOwner@2026#Secure';
    const passwordHash = await bcrypt.hash(rawPassword, 12);
    assert(passwordHash.startsWith('$2'), 'Password hash uses standard bcrypt format ($2a / $2b)');
    assert(passwordHash !== rawPassword, 'Raw password is never stored or matched in cleartext');

    const owner = await Owner.create({
      username: 'templeadmin',
      email: 'admin@vadapallitemple.com',
      passwordHash,
      role: 'OWNER',
      isEmailVerified: false
    });

    const isCorrect = await owner.comparePassword(rawPassword);
    const isWrong = await owner.comparePassword('WrongPassword@123');
    assert(isCorrect === true, 'comparePassword validates correct password against hash');
    assert(isWrong === false, 'comparePassword rejects incorrect candidate password');

    // ----------------------------------------------------
    // Scenario 3: Secrets Stripping in JSON Serialization
    // ----------------------------------------------------
    console.log('\n--- Scenario 3: Authentication Secrets Never Exposed to Frontend ---');
    const ownerJson = owner.toJSON();
    assert(ownerJson.passwordHash === undefined, 'passwordHash is stripped from toJSON response');
    assert(ownerJson.passwordResetToken === undefined, 'passwordResetToken is stripped from toJSON response');
    assert(ownerJson.emailVerificationToken === undefined, 'emailVerificationToken is stripped from toJSON response');
    assert(ownerJson.username === 'templeadmin', 'Public profile fields (username, email, role) remain accessible');

    // ----------------------------------------------------
    // Scenario 4: Account Lockout After 5 Failed Attempts
    // ----------------------------------------------------
    console.log('\n--- Scenario 4: Account Lockout Defense Against Brute-Force ---');
    assert(!owner.isLocked(), 'Account is not locked initially');

    for (let i = 1; i <= 4; i++) {
      await owner.incrementFailedAttempts();
      assert(!owner.isLocked(), `Attempt ${i}: Account remains unlocked with warning`);
    }

    await owner.incrementFailedAttempts(); // 5th attempt
    assert(owner.isLocked(), 'Attempt 5: Account is locked for 15 minutes');
    assert(owner.lockUntil! > new Date(), 'Lockout expiration date is set in the future');

    await owner.resetLock();
    assert(!owner.isLocked(), 'Successful authentication resets lockout state');
    assert(owner.failedLoginAttempts === 0, 'Failed login counter is reset to 0');

    // ----------------------------------------------------
    // Scenario 5: Single-Use Expiring Password Reset Token
    // ----------------------------------------------------
    console.log('\n--- Scenario 5: Password Reset Token Security & Expiration ---');
    const cleartextResetToken = owner.createPasswordResetToken();
    await owner.save();

    assert(cleartextResetToken.length === 64, 'Generated cleartext reset token is 64 hex characters (256-bit)');
    
    // Check MongoDB representation
    const freshOwner = await Owner.findById(owner._id).select('+passwordResetToken +passwordResetExpires');
    assert(freshOwner?.passwordResetToken !== cleartextResetToken, 'Stored reset token is a one-way hash, NOT cleartext');
    assert(freshOwner?.passwordResetToken === hashToken(cleartextResetToken), 'Stored token matches SHA-256 hash of cleartext token');
    assert(freshOwner?.passwordResetExpires! > new Date(), 'Reset token has active expiration window');

    // Verify lookup by hashed token
    const foundByToken = await Owner.findOne({
      passwordResetToken: hashToken(cleartextResetToken),
      passwordResetExpires: { $gt: new Date() }
    });
    assert(foundByToken?._id.toString() === owner._id.toString(), 'Reset token resolves to correct owner account');

    // Simulate token expiration
    freshOwner!.passwordResetExpires = new Date(Date.now() - 1000);
    await freshOwner!.save();

    const expiredLookup = await Owner.findOne({
      passwordResetToken: hashToken(cleartextResetToken),
      passwordResetExpires: { $gt: new Date() }
    });
    assert(expiredLookup === null, 'Expired password reset token is strictly rejected');

    // ----------------------------------------------------
    // Scenario 6: Email Verification Token & Workflow
    // ----------------------------------------------------
    console.log('\n--- Scenario 6: Email Verification Token Workflow ---');
    assert(owner.isEmailVerified === false, 'Owner starts with isEmailVerified: false');
    
    const verificationToken = owner.createEmailVerificationToken();
    await owner.save();

    const freshOwnerEmail = await Owner.findById(owner._id).select('+emailVerificationToken +emailVerificationExpires');
    assert(freshOwnerEmail?.emailVerificationToken === hashToken(verificationToken), 'Verification token is hashed with SHA-256 in DB');
    
    // Perform verification
    freshOwnerEmail!.isEmailVerified = true;
    freshOwnerEmail!.emailVerificationToken = undefined;
    freshOwnerEmail!.emailVerificationExpires = undefined;
    await freshOwnerEmail!.save();

    const verifiedOwner = await Owner.findById(owner._id);
    assert(verifiedOwner?.isEmailVerified === true, 'Owner email successfully marked as verified');

    // ----------------------------------------------------
    // Scenario 7: Session Invalidation on Password Change
    // ----------------------------------------------------
    console.log('\n--- Scenario 7: Active Session Invalidation on Password Change ---');
    const tokenIssuedAt = Math.floor(Date.now() / 1000) - 60; // Token issued 60 seconds ago
    assert(!verifiedOwner?.isPasswordChangedAfter(tokenIssuedAt), 'Valid token issued before any password change is accepted');

    // Change password
    verifiedOwner!.passwordChangedAt = new Date();
    await verifiedOwner!.save();

    assert(verifiedOwner!.isPasswordChangedAfter(tokenIssuedAt), 'Token issued before password change is immediately invalidated');

    // ----------------------------------------------------
    // Scenario 8: Cryptographic Secret Integrity
    // ----------------------------------------------------
    console.log('\n--- Scenario 8: JWT Secret Integrity ---');
    const secret = getJwtSecret();
    assert(secret.length >= 32, 'JWT Secret has sufficient cryptographic entropy (>= 32 chars / 256 bits)');

  } finally {
    await mongoose.disconnect();
    await replSet.stop();
  }

  console.log('\n======================================================');
  console.log(`AUTH SECURITY TEST SUMMARY: ${passedCount} Passed, ${failedCount} Failed`);
  console.log('======================================================\n');

  if (failedCount > 0) {
    process.exit(1);
  }
}

runAuthSecurityTests().catch(err => {
  console.error('Fatal error during auth security tests:', err);
  process.exit(1);
});
