import dotenv from 'dotenv';
dotenv.config();

import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { Owner } from '../models/Owner';
import { getSecureMongooseOptions } from '../config/db';
import { DEFAULT_OWNER_EMAIL } from '../config/propertyContacts';
import { resolveTargetOwnerRecord } from '../utils/accommodationOrder';
import { validatePasswordStrength } from '../utils/security';

async function resetOwner() {
  const isCheckOnly =
    process.argv.includes('--check') || process.argv.includes('--dry-run');

  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    console.error('❌ MONGO_URI is not defined in environment or server/.env');
    process.exit(1);
  }

  const username = (process.env.ADMIN_USERNAME || 'owner').toLowerCase().trim();
  const email = (process.env.ADMIN_EMAIL || DEFAULT_OWNER_EMAIL).toLowerCase().trim();
  const password = (process.env.ADMIN_PASSWORD || '').trim();

  if (!isCheckOnly) {
    if (!password) {
      console.error('❌ ADMIN_PASSWORD must be provided via environment variables (never hardcoded in scripts).');
      process.exit(1);
    }

    const pwCheck = validatePasswordStrength(password);
    if (!pwCheck.valid) {
      console.error(`❌ ADMIN_PASSWORD does not meet complexity requirements: ${pwCheck.message}`);
      process.exit(1);
    }
  }

  console.log(
    isCheckOnly
      ? `Inspecting owner account in database (read-only check) for target username "${username}" / email "${email}"...`
      : `Connecting to database to synchronize owner credentials for "${email}"...`
  );

  const options = getSecureMongooseOptions(mongoUri);
  await mongoose.connect(mongoUri, options);

  const owner = await resolveTargetOwnerRecord({
    targetUsername: username,
    targetEmail: email
  });

  if (isCheckOnly) {
    console.log('========================================================');
    console.log('🔍 DRY-RUN CHECK (NO DATABASE CHANGES MADE):');
    if (!owner) {
      console.log('   Action:   Would CREATE new OWNER account (none found)');
      console.log(`   Username: ${username}`);
      console.log(`   Email:    ${email}`);
      console.log('   Role:     OWNER');
    } else {
      console.log(`   Action:   Would UPDATE existing record ID: ${owner._id.toString()}`);
      console.log(`   Current:  username="${owner.username}", email="${owner.email}", role="${owner.role}"`);
      console.log(`   Target:   username="${username}", email="${email}", role="${owner.role || 'OWNER'}" (preserved)`);
      console.log(`   Locked:   ${owner.isLocked() ? 'YES' : 'NO'} (failed attempts: ${owner.failedLoginAttempts || 0})`);
    }
    console.log('========================================================');
    await mongoose.disconnect();
    return;
  }

  const passwordHash = await bcrypt.hash(password, 12);

  let savedOwner = owner;
  if (!savedOwner) {
    console.log(`Owner account not found. Creating fresh owner account for "${username}"...`);
    savedOwner = await Owner.create({
      username,
      email,
      passwordHash,
      role: 'OWNER',
      isEmailVerified: true,
      failedLoginAttempts: 0
    });
  } else {
    console.log(`Updating existing account ID ${savedOwner._id.toString()} (previous username="${savedOwner.username}", email="${savedOwner.email}", role="${savedOwner.role}")...`);
    savedOwner.username = username;
    savedOwner.email = email;
    savedOwner.passwordHash = passwordHash;
    savedOwner.passwordChangedAt = new Date();
    savedOwner.failedLoginAttempts = 0;
    savedOwner.lockUntil = undefined;
    savedOwner.isEmailVerified = true;
    await savedOwner.save();
  }

  console.log('========================================================');
  console.log('✅ OWNER CREDENTIALS SUCCESSFULLY SYNCHRONIZED & RESET!');
  console.log(`   Account ID: ${savedOwner._id.toString()}`);
  console.log(`   Username:   ${savedOwner.username}`);
  console.log(`   Email:      ${savedOwner.email}`);
  console.log(`   Role:       ${savedOwner.role}`);
  console.log('   Password:   (updated from ADMIN_PASSWORD; never logged)');
  console.log('   Lockout:    Cleared (0 failed attempts)');
  console.log('========================================================');

  await mongoose.disconnect();
}

resetOwner().catch((err) => {
  console.error('❌ Error resetting owner credentials:', err.message);
  process.exit(1);
});
