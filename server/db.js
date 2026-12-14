/**
 * One Mongo connection, reused across serverless invocations.
 * Local processes connect on startup. Vercel connects on the first request.
 */
import mongoose from 'mongoose';

import { applyMongoDatabaseName, mongoConnectionStringMissingDbName } from './lib/mongoUri.js';

// MongoDB connection with caching for serverless
let cachedDb = null;
let isConnecting = false;

// Single MongoDB connection: same MONGO_URI everywhere (from .env locally, from Vercel env in production). No loopback vs cloud branching.
export const connectDB = async () => {
  const mongoUri = process.env.MONGO_URI?.trim();
  if (!mongoUri) {
    throw new Error('MONGO_URI is not defined in environment variables.');
  }
  const mongoUser = process.env.MONGO_USER?.trim();
  const mongoPassword = process.env.MONGO_PASSWORD?.trim();

  // Use cached connection if available and ready
  if (cachedDb && mongoose.connection.readyState === 1) {
    return cachedDb;
  }

  // If already connecting, wait for that connection
  if (isConnecting) {
    console.log('Waiting for existing connection attempt...');
    let attempts = 0;
    while (isConnecting && attempts < 50) { // Wait up to 5 seconds
      await new Promise(resolve => setTimeout(resolve, 100));
      attempts++;
    }
    if (mongoose.connection.readyState === 1) {
      return mongoose.connection;
    }
  }

  try {
    isConnecting = true;
    console.log('Establishing new MongoDB connection...');
    
    // Disconnect if in a bad state
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }

    // Prefer MONGO_USER + MONGO_PASSWORD when set: avoids edge cases parsing user:pass inside a long mongodb:// URI.
    const connectOptions = {
      serverSelectionTimeoutMS: 30000, // 30 seconds for serverless cold starts
      socketTimeoutMS: 45000,
      maxPoolSize: 10,
      minPoolSize: 2,
    };
    let connectionUri = mongoUri;
    const isLocalMongoUri = /^mongodb:\/\/(127\.0\.0\.1|localhost)/.test(connectionUri);
    if (!isLocalMongoUri && mongoUser && mongoPassword) {
      connectOptions.user = mongoUser;
      connectOptions.pass = mongoPassword;
      connectOptions.authSource = 'admin';
      connectionUri = mongoUri.replace(/^mongodb:\/\/[^@]+@/, 'mongodb://');
    }
    const mongoDbName =
      process.env.MONGO_DATABASE?.trim() || process.env.MONGO_DB_NAME?.trim();
    connectionUri = applyMongoDatabaseName(connectionUri, mongoDbName);
    if (mongoConnectionStringMissingDbName(connectionUri)) {
      throw new Error(
        'MongoDB URI has no database name, so the driver uses "test" and Atlas can deny reads (e.g. test.users). ' +
          'In Vercel, set MONGO_DATABASE (or MONGO_DB_NAME) to the Atlas database that contains your data, ' +
          'or add /yourDbName before ? in MONGO_URI.'
      );
    }
    if (/^(1|true|yes)$/i.test(process.env.DEBUG_MONGO_AUTH || '')) {
      const u = mongoUser || '(from MONGO_URI only)';
      const plen = mongoPassword?.length ?? 0;
      const uriHead = connectionUri.replace(/^mongodb:\/\/[^@]+@/, 'mongodb://***@').slice(0, 72);
      console.log(`[DEBUG_MONGO_AUTH] user=${u} passwordLength=${plen} uriPrefix=${uriHead}...`);
    }
    await mongoose.connect(connectionUri, connectOptions);

    cachedDb = mongoose.connection;
    console.log('MongoDB connected successfully');
    return cachedDb;
  } catch (err) {
    console.error('MongoDB connection error:', err.message);
    cachedDb = null;
    throw err;
  } finally {
    isConnecting = false;
  }
};

// Handle connection events
mongoose.connection.on('disconnected', () => {
  console.log('MongoDB disconnected');
  cachedDb = null;
});

mongoose.connection.on('error', (err) => {
  console.error('MongoDB connection error:', err);
  cachedDb = null;
});

export function startLocalDatabase() {
  if (process.env.VERCEL !== '1') {
    connectDB().catch(err => {
      console.error('Failed to connect to MongoDB:', err);
      process.exit(1);
    });
  }
}
