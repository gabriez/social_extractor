import readline from 'node:readline';
import { pathToFileURL } from 'node:url';
import { launchPersistentTikTokContext } from '../platforms/tiktok/session.js';
import { AuditLogger } from '../shared/audit-logger.js';
import { loadConfig } from '../shared/config.js';

async function waitForEnter(promptText: string): Promise<void> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stderr,
  });

  await new Promise<void>((resolve) => {
    rl.question(promptText, () => {
      rl.close();
      resolve();
    });
  });
}

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = new AuditLogger(config.AUDIT_LOG_PATH, `auth-bootstrap-${Date.now()}`);
  logger.info('auth.bootstrap.started', { profileDir: config.BROWSER_PROFILE_DIR });

  const context = await launchPersistentTikTokContext(config.BROWSER_PROFILE_DIR, false);

  try {
    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto('https://www.tiktok.com/login', { waitUntil: 'domcontentloaded' });
    await waitForEnter(
      '\nComplete the TikTok login in the browser window, then press ENTER here to save the session profile...\n',
    );
    logger.info('auth.bootstrap.completed', { profileDir: config.BROWSER_PROFILE_DIR });
  } finally {
    await context.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`auth:bootstrap failed: ${message}\n`);
    process.exit(1);
  });
}
