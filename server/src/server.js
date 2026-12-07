import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { connectDatabase, disconnectDatabase, supportsTransactions, warnOnMissingIndexes } from './config/db.js';
import { createApp } from './app.js';
import { Setting } from './models/Setting.js';
import { backfillSearchFields } from './services/backfill.js';

async function bootstrap() {
  await connectDatabase();
  // Without transactions a failed save leaves half its writes behind, so never run production like that.
  if (env.isProduction && !supportsTransactions()) {
    throw new Error('MongoDB does not support transactions (not a replica set). Refusing to start in production. Use MongoDB Atlas or run mongod with --replSet.');
  }
  await Setting.getSingleton();

  const app = createApp();
  if (env.isProduction) warnOnMissingIndexes();
  backfillSearchFields();
  const server = app.listen(env.PORT, () => {
    logger.info(`🚀 Server running on port ${env.PORT}`);
  });

  const shutdown = (signal) => {
    logger.info(`${signal} received, shutting down gracefully`);
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled promise rejection', { reason: reason instanceof Error ? reason.stack : reason });
});

process.on('uncaughtException', (err) => {
  logger.error('Uncaught exception', { stack: err.stack });
  process.exit(1);
});

bootstrap().catch((err) => {
  logger.error('Failed to start server', { stack: err.stack });
  process.exit(1);
});
