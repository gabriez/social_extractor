import { pathToFileURL } from 'node:url';
import { createIngestServer } from '../server/ingest-server.js';
import { AuditLogger } from '../shared/audit-logger.js';
import { loadConfig } from '../shared/config.js';
import { initializeDataSource } from '../storage/data-source.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = new AuditLogger(config.AUDIT_LOG_PATH, `ingest-server-${Date.now()}`);
  const ds = await initializeDataSource(config.DB_PATH);

  const server = createIngestServer({
    dataSource: ds,
    tempRootDir: config.TEMP_DIR,
    logger,
    alertWebhookUrl: config.ALERT_WEBHOOK_URL,
  });

  server.listen(config.INGEST_PORT, config.INGEST_HOST, () => {
    logger.info('ingest.server.listening', {
      host: config.INGEST_HOST,
      port: config.INGEST_PORT,
    });
    process.stdout.write(
      `Ingest server listening on http://${config.INGEST_HOST}:${config.INGEST_PORT}\n`,
    );
  });

  const shutdown = async () => {
    server.close();
    if (ds.isInitialized) {
      await ds.destroy();
    }
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`serve:ingest failed: ${message}\n`);
    process.exit(1);
  });
}
