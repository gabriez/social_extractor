import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { isValidCategory, toSlug, validateTags } from '../src/domain/taxonomy.js';
import { AuditLogger } from '../src/shared/audit-logger.js';
import { loadConfig } from '../src/shared/config.js';

describe('taxonomy', () => {
  it('validates allowed categories strictly', () => {
    assert.equal(isValidCategory('programacion'), true);
    assert.equal(isValidCategory('ciencia'), true);
    assert.equal(isValidCategory('Programación'), false);
    assert.equal(isValidCategory('dev'), false);
  });

  it('validates 3-6 lowercase hyphenated unique tags', () => {
    assert.equal(validateTags(['clean-code', 'sqlite', 'typeorm']).valid, true);
    assert.equal(validateTags(['one', 'two']).valid, false);
    assert.equal(validateTags(['Bad Tag', 'ok', 'ok2']).valid, false);
    assert.equal(validateTags(['dup', 'dup', 'third']).valid, false);
  });

  it('generates clean ASCII slugs', () => {
    assert.equal(toSlug('¡Optimizar SQLite con TypeORM!'), 'optimizar-sqlite-con-typeorm');
    assert.equal(toSlug('   '), 'video');
  });
});

describe('config and audit logger', () => {
  it('loads defaults cleanly from environment object', () => {
    const cfg = loadConfig({
      TIKTOK_EMAIL: 'user@example.com',
      TIKTOK_PASSWORD: 'secret',
      DB_PATH: ':memory:',
      OTP_TIMEOUT_MS: '45000',
    });

    assert.equal(cfg.TIKTOK_EMAIL, 'user@example.com');
    assert.equal(cfg.DB_PATH, ':memory:');
    assert.equal(cfg.OTP_TIMEOUT_MS, 45000);
  });

  it('appends structured JSONL audit entries', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-test-'));
    const logFile = path.join(tmpDir, 'audit.jsonl');
    const logger = new AuditLogger(logFile, 'run-123');

    logger.info('extract.started', { platform: 'tiktok' });

    const lines = fs.readFileSync(logFile, 'utf8').trim().split('\n');
    assert.equal(lines.length, 1);
    const parsed = JSON.parse(lines[0]);
    assert.equal(parsed.runId, 'run-123');
    assert.equal(parsed.event, 'extract.started');
    assert.equal(parsed.details.platform, 'tiktok');

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
