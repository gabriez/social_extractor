import dotenv from 'dotenv';
import path from 'node:path';
import { z } from 'zod';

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
});

export type AppConfig = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  dotenv.config({ quiet: true });
  const parsed = envSchema.parse(env);

  return {
    ...parsed,
    DB_PATH: parsed.DB_PATH === ':memory:' ? ':memory:' : path.resolve(parsed.DB_PATH),
    TEMP_DIR: path.resolve(parsed.TEMP_DIR),
    BROWSER_PROFILE_DIR: path.resolve(parsed.BROWSER_PROFILE_DIR),
    OBSIDIAN_VAULT_DIR: parsed.OBSIDIAN_VAULT_DIR
      ? path.resolve(parsed.OBSIDIAN_VAULT_DIR)
      : '',
    AUDIT_LOG_PATH: path.resolve(parsed.AUDIT_LOG_PATH),
  };
}
