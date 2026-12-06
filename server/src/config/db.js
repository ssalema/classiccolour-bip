import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from './logger.js';

mongoose.set('strictQuery', true);

/** Whether the connected deployment supports multi-document transactions (replica set or sharded cluster). */
let transactionsSupported = false;

export const supportsTransactions = () => transactionsSupported;

async function detectTransactionSupport() {
  try {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    transactionsSupported = Boolean(hello.setName) || hello.msg === 'isdbgrid';
  } catch {
    transactionsSupported = false;
  }
  if (!transactionsSupported) {
    logger.warn(
      'MongoDB is not a replica set: billing, payment and stock writes will run WITHOUT transactions. ' +
        'Use MongoDB Atlas or start mongod with --replSet for production.',
    );
  }
}

export async function connectDatabase(uri = env.MONGODB_URI) {
  mongoose.connection.on('connected', () => logger.info('✅ MongoDB Connected'));
  mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
  mongoose.connection.on('error', (err) => logger.error('MongoDB error', { error: err.message }));

  await mongoose.connect(uri, {
    // Production indexes are built with `npm run db:indexes`, not on boot.
    autoIndex: !env.isProduction,
    maxPoolSize: 20,
    serverSelectionTimeoutMS: 10_000,
  });
  await detectTransactionSupport();
}

/** Logs a warning for every schema index missing from the database (production safety net). */
export async function warnOnMissingIndexes() {
  for (const model of Object.values(mongoose.models)) {
    try {
      const { toCreate } = await model.diffIndexes();
      if (toCreate.length) {
        logger.warn(`Missing indexes on ${model.collection.name}. Run "npm run db:indexes".`, { toCreate });
      }
    } catch (err) {
      logger.warn(`Could not check indexes on ${model.collection.name}`, { error: err.message });
    }
  }
}

export async function disconnectDatabase() {
  await mongoose.connection.close();
}
