import dotenv from 'dotenv';
dotenv.config();

import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { Owner } from '../models/Owner';
import { getSecureMongooseOptions } from '../config/db';

async function resetOwner() {
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    console.error('❌ MONGO_URI is not defined in server/.env');
    process.exit(1);
  }

  const username = (process.env.ADMIN_USERNAME || 'owner').toLowerCase().trim();
  const email = (process.env.ADMIN_EMAIL || 'owner@vadapallitemple.com').toLowerCase().trim();
  const password = process.env.ADMIN_PASSWORD || 'Vadapalli@2026Secure!';

  console.log(`Connecting to database to synchronize owner credentials for: "${username}"...`);

  const options = getSecureMongooseOptions(mongoUri);
  await mongoose.connect(mongoUri, options);

  const passwordHash = await bcrypt.hash(password, 12);

  let owner = await Owner.findOne({
    $or: [{ username }, { email }]
  }).select('+passwordHash');

  if (!owner) {
    console.log(`Owner account not found. Creating fresh owner account for "${username}"...`);
    owner = await Owner.create({
      username,
      email,
      passwordHash,
      role: 'OWNER',
      isEmailVerified: true,
      failedLoginAttempts: 0
    });
  } else {
    owner.username = username;
    owner.email = email;
    owner.passwordHash = passwordHash;
    owner.failedLoginAttempts = 0;
    owner.lockUntil = undefined;
    owner.isEmailVerified = true;
    await owner.save();
  }

  console.log('========================================================');
  console.log('✅ OWNER CREDENTIALS SUCCESSFULLY SYNCHRONIZED & RESET!');
  console.log(`   Username: ${owner.username}`);
  console.log(`   Email:    ${owner.email}`);
  console.log(`   Password: (matches ADMIN_PASSWORD in server/.env)`);
  console.log('   Lockout:  Cleared (0 failed attempts)');
  console.log('========================================================');

  await mongoose.disconnect();
}

resetOwner().catch((err) => {
  console.error('❌ Error resetting owner credentials:', err.message);
  process.exit(1);
});
