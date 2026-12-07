import { pathToFileURL } from 'node:url';
import { removeFromManifest } from '../media/manifest.js';
import { AuditLogger } from '../shared/audit-logger.js';
import { loadConfig } from '../shared/config.js';
import { resolveSafeTempPath } from '../shared/guardrails.js';
import { initializeDataSource } from '../storage/data-source.js';
import { ItemRepository } from '../storage/repositories/item.repository.js';

export interface FailItemResult {
  filename: string;
  platform: string;
  itemId: string;
  reason: string;
  manifestUpdated: boolean;
}

export async function failTempItem(params: {
  tempRootDir: string;
  filename: string;
  reason: string;
  itemRepo: ItemRepository;
  logger?: AuditLogger;
}): Promise<FailItemResult> {
  const { parsed } = resolveSafeTempPath(params.tempRootDir, params.filename);

  await params.itemRepo.markFailedByFilename(params.filename, params.reason);
  const manifestUpdated = removeFromManifest(
    params.tempRootDir,
    parsed.platform,
    params.filename,
  );

  const result: FailItemResult = {
    filename: params.filename,
    platform: parsed.platform,
    itemId: parsed.itemId,
    reason: params.reason,
    manifestUpdated,
  };

  params.logger?.warn('item.marked_failed', { ...result });
  return result;
}

async function main(): Promise<void> {
  const filename = process.argv[2];
  const reasonIndex = process.argv.indexOf('--reason');
  const reason =
    reasonIndex !== -1 && process.argv[reasonIndex + 1]
      ? process.argv[reasonIndex + 1]
      : 'Unreadable or corrupted media';

  if (!filename) {
    throw new Error('Usage: pnpm fail -- <SOCIALMEDIA>-<id>-<title>.<ext> --reason "<reason>"');
  }

  const config = loadConfig();
  const logger = new AuditLogger(config.AUDIT_LOG_PATH, `fail-${Date.now()}`);
  const ds = await initializeDataSource(config.DB_PATH);

  try {
    const itemRepo = new ItemRepository(ds);
    const result = await failTempItem({
      tempRootDir: config.TEMP_DIR,
      filename,
      reason,
      itemRepo,
      logger,
    });
    process.stdout.write(`${JSON.stringify({ status: 'ok', ...result })}\n`);
  } finally {
    await ds.destroy();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`fail command error: ${message}\n`);
    process.exit(1);
  });
}
