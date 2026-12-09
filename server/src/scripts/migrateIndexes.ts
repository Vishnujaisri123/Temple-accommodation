import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { Accommodation } from '../models/Accommodation';
import { Bed } from '../models/Bed';
import { Booking } from '../models/Booking';
import { Counter } from '../models/Counter';
import { WebhookEvent } from '../models/WebhookEvent';
import { Owner } from '../models/Owner';
import { PaymentAuditLog } from '../models/PaymentAuditLog';
import { Settings } from '../models/Settings';

dotenv.config();

const runIndexMigration = async () => {
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    throw new Error('MONGO_URI is required to synchronize MongoDB indexes.');
  }

  console.log('[MigrateIndexes] Connecting to MongoDB...');
  await mongoose.connect(mongoUri);

  const models = [
    { name: 'Accommodation', model: Accommodation },
    { name: 'Bed', model: Bed },
    { name: 'Booking', model: Booking },
    { name: 'Counter', model: Counter },
    { name: 'WebhookEvent', model: WebhookEvent },
    { name: 'Owner', model: Owner },
    { name: 'PaymentAuditLog', model: PaymentAuditLog },
    { name: 'Settings', model: Settings }
  ];

  for (const entry of models) {
    const synced = await entry.model.syncIndexes();
    console.log(`[MigrateIndexes] Synchronized ${entry.name} indexes:`, synced);
  }

  await mongoose.disconnect();
  console.log('[MigrateIndexes] Done.');
};

runIndexMigration().catch((err) => {
  console.error('[MigrateIndexes] Failed:', err);
  process.exit(1);
});
