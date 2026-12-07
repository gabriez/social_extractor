import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { removeFromManifest } from '../media/manifest.js';
import { AuditLogger } from '../shared/audit-logger.js';
import { loadConfig } from '../shared/config.js';
import { resolveSafeTempPath } from '../shared/guardrails.js';
import { initializeDataSource } from '../storage/data-source.js';
import { ItemRepository } from '../storage/repositories/item.repository.js';

export interface CleanupResult {
  filename: string;
  platform: string;
  itemId: string;
  deletedFiles: string[];
  manifestUpdated: boolean;
}

export async function cleanupTempItem(params: {
  tempRootDir: string;
  filename: string;
  itemRepo: ItemRepository;
  logger?: AuditLogger;
}): Promise<CleanupResult> {
  const { parsed, filePath } = resolveSafeTempPath(params.tempRootDir, params.filename);

  if (!fs.existsSync(filePath)) {
    throw new Error(`Temp media file does not exist: "${filePath}"`);
  }

  const entity = await params.itemRepo.markProcessedByFilename(params.filename);
  const targets = entity.tempFilenames?.length ? entity.tempFilenames : [params.filename];
  const deletedFiles: string[] = [];

  for (const target of targets) {
    const resolved = resolveSafeTempPath(params.tempRootDir, target);
    if (fs.existsSync(resolved.filePath)) {
      fs.unlinkSync(resolved.filePath);
      deletedFiles.push(resolved.filePath);
    }
  }

  const manifestUpdated = removeFromManifest(
    params.tempRootDir,
    parsed.platform,
    params.filename,
  );

  const result: CleanupResult = {
    filename: params.filename,
    platform: parsed.platform,
    itemId: parsed.itemId,
    deletedFiles,
    manifestUpdated,
  };

  params.logger?.info('item.cleaned_up', { ...result });
  return result;
}

async function main(): Promise<void> {
  const filename = process.argv[2];
  if (!filename) {
    throw new Error('Usage: pnpm cleanup -- <SOCIALMEDIA>-<id>-<title>.<ext>');
  }

  const config = loadConfig();
  const logger = new AuditLogger(config.AUDIT_LOG_PATH, `cleanup-${Date.now()}`);
  const ds = await initializeDataSource(config.DB_PATH);

  try {
    const itemRepo = new ItemRepository(ds);
    const result = await cleanupTempItem({
      tempRootDir: config.TEMP_DIR,
      filename,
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
    process.stderr.write(`cleanup failed: ${message}\n`);
    process.exit(1);
  });
}
