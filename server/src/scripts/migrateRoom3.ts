import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { ensureRoom3MiniSeeded } from '../utils/accommodationOrder';

dotenv.config();

const runRoom3Migration = async () => {
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    throw new Error('MONGO_URI is required to run Room 3 (Mini) migration.');
  }

  console.log('[MigrateRoom3] Connecting to MongoDB...');
  await mongoose.connect(mongoUri);

  const result = await ensureRoom3MiniSeeded();
  if (result.created) {
    console.log(`[MigrateRoom3] Inserted "Room 3 (Mini)" (ID: ${result.accommodationId}) at ₹700/12h.`);
  } else {
    console.log(`[MigrateRoom3] "Room 3 (Mini)" already exists (ID: ${result.accommodationId}); no changes made.`);
  }

  await mongoose.disconnect();
  console.log('[MigrateRoom3] Done.');
};

runRoom3Migration().catch((err) => {
  console.error('[MigrateRoom3] Failed:', err);
  process.exit(1);
});
