import { MongoClient } from 'mongodb';
import { buildApp } from './app';
import { loadConfig } from './config';
import { MongoStore } from './store';

async function main() {
  const config = loadConfig();
  const client = new MongoClient(config.mongoUri, { serverSelectionTimeoutMS: 3000, connectTimeoutMS: 3000 });
  const store = new MongoStore(client.db(), config.sessionTtlDays);
  // Serve health checks during startup, but do not use the store until its indexes exist.
  // Concurrent requests share initialization. A new request can retry after an outage.
  let initializing: Promise<void> | undefined;
  const ensureReady = () =>
    (initializing ??= store.initialize().catch((error: unknown) => {
      initializing = undefined;
      throw error;
    }));
  const app = buildApp({ store, config, ensureReady, logger: true });
  const cleanup = setInterval(() => {
    void ensureReady()
      .then(() => store.cleanup())
      .catch(() => app.log.error('Database cleanup failed'));
  }, 3600000).unref();
  app.addHook('onClose', async () => {
    clearInterval(cleanup);
    await client.close();
  });
  let closing = false;
  function shutdown() {
    if (closing) return;
    closing = true;
    void app.close().catch(() => {
      process.exitCode = 1;
      app.log.error('API shutdown failed');
    });
  }
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  try {
    await app.listen({ host: config.host, port: config.port });
    void ensureReady().catch(() => app.log.error('Database initialization pending'));
  } catch {
    await app.close();
    throw new Error('API startup failed');
  }
}

void main().catch(() => {
  // Driver/config errors can contain connection strings, credentials and filesystem paths.
  process.stderr.write('API startup failed\n');
  process.exitCode = 1;
});
