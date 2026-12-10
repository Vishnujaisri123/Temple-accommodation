import mongoose, { ConnectOptions } from 'mongoose';
import dotenv from 'dotenv';
import { securityLogger } from '../utils/securityLogger';

dotenv.config();

export const getSecureMongooseOptions = (uri?: string): ConnectOptions => {
  const isProduction = process.env.NODE_ENV === 'production';
  const isSrv = uri ? uri.startsWith('mongodb+srv://') : false;

  const options: ConnectOptions = {
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: 45000,
    maxPoolSize: 50,
    minPoolSize: 5
  };

  // Enforce TLS/SSL encryption for production or Atlas SRV connections
  if (isProduction || isSrv) {
    options.tls = true;
    options.tlsAllowInvalidCertificates = false;
  }

  return options;
};

export const connectDB = async () => {
  const isProduction = process.env.NODE_ENV === 'production';
  let mongoUri = process.env.MONGO_URI;

  try {
    if (mongoUri) {
      try {
        console.log('Connecting to remote MongoDB database with TLS/SSL encryption...');
        const options = getSecureMongooseOptions(mongoUri);
        const conn = await mongoose.connect(mongoUri, options);
        console.log(`✅ MongoDB Connected securely: ${conn.connection.host}`);
        return;
      } catch (connErr: any) {
        if (isProduction) {
          securityLogger.error('API_SERVER_ERROR', {
            error: `CRITICAL: Failed to connect to production MongoDB (${connErr.message}). Halting process to prevent data loss.`
          });
          console.error(`❌ CRITICAL: Production database connection failed: ${connErr.message}`);
          process.exit(1);
        }
        console.warn(`Could not connect to configured database (${connErr.message}). Falling back to local in-memory database for development...`);
      }
    }

    if (isProduction) {
      console.error('❌ CRITICAL: MONGO_URI must be configured in production. In-memory fallback is disabled in production.');
      process.exit(1);
    }

    console.log('Starting an in-memory MongoDB Replica Set for local development...');
    // Lazy-load dev/test-only memory server so production builds never require it at compile time or runtime
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { MongoMemoryReplSet } = require('mongodb-memory-server') as {
      MongoMemoryReplSet: { create: (opts?: Record<string, unknown>) => Promise<{ getUri: () => string }> };
    };
    const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    mongoUri = replSet.getUri();

    const conn = await mongoose.connect(mongoUri);
    console.log(`MongoDB Connected (In-Memory Development Mode): ${conn.connection.host}`);
    console.log('NOTE: You are using an in-memory database for local testing.');

  } catch (error) {
    console.error(`Database initialization error: ${(error as Error).message}`);
    process.exit(1);
  }
};
