import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = path.resolve(__dirname, '..', '..', '..');

const envSchema = z.object({
  TIKTOK_EMAIL: z.string().trim().default(''),
  TIKTOK_PASSWORD: z.string().default(''),
  TIKTOK_USERNAME: z.string().trim().default(''),
  DB_PATH: z.string().trim().default('./data/extracted_media.db'),
  TEMP_DIR: z.string().trim().default('./temp'),
  BROWSER_PROFILE_DIR: z.string().trim().default('./browser_profile'),
  OBSIDIAN_VAULT_DIR: z.string().trim().default(''),
  AUDIT_LOG_PATH: z.string().trim().default('./logs/audit.jsonl'),
  ALERT_WEBHOOK_URL: z.string().trim().default(''),
  OTP_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),
  INGEST_HOST: z.string().trim().default('127.0.0.1'),
  INGEST_PORT: z.coerce.number().int().positive().default(3847),
  YT_DLP_PATH: z.string().trim().default('yt-dlp'),
  GALLERY_DL_PATH: z.string().trim().default('gallery-dl'),
});

export type AppConfig = z.infer<typeof envSchema>;

function resolveFromWorkspace(target: string): string {
  return path.isAbsolute(target) ? target : path.resolve(WORKSPACE_ROOT, target);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const rootEnvPath = path.join(WORKSPACE_ROOT, '.env');
  if (fs.existsSync(rootEnvPath)) {
    dotenv.config({ path: rootEnvPath, quiet: true });
  } else {
    dotenv.config({ quiet: true });
  }

  const parsed = envSchema.parse(env);

  return {
    ...parsed,
    DB_PATH: parsed.DB_PATH === ':memory:' ? ':memory:' : resolveFromWorkspace(parsed.DB_PATH),
    TEMP_DIR: resolveFromWorkspace(parsed.TEMP_DIR),
    BROWSER_PROFILE_DIR: resolveFromWorkspace(parsed.BROWSER_PROFILE_DIR),
    OBSIDIAN_VAULT_DIR: parsed.OBSIDIAN_VAULT_DIR
      ? resolveFromWorkspace(parsed.OBSIDIAN_VAULT_DIR)
      : '',
    AUDIT_LOG_PATH: resolveFromWorkspace(parsed.AUDIT_LOG_PATH),
  };
}
