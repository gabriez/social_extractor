import readline from 'node:readline';
import type { BrowserContext, Page } from 'playwright';
import { chromium } from 'playwright';
import type { AuditLogger } from '../../shared/audit-logger.js';

export interface SessionCheckResult {
  status: 'authenticated' | 'auth_required';
  reason?: string;
}

export interface TikTokAuthOptions {
  email: string;
  password: string;
  otpTimeoutMs: number;
  logger: AuditLogger;
}

const LOGIN_BUTTON_SELECTOR = '[data-e2e="top-login-button"]';
const CHALLENGE_SELECTORS = [
  '#captcha-verify-image',
  '.captcha_verify_container',
  '[id*="captcha"]',
  'iframe[src*="captcha"]',
];
const OTP_INPUT_SELECTORS = [
  'input[placeholder*="code" i]',
  'input[placeholder*="código" i]',
  'input[maxlength="6"]',
  'input[autocomplete="one-time-code"]',
];

export async function launchPersistentTikTokContext(
  profileDir: string,
  headless: boolean,
): Promise<BrowserContext> {
  return chromium.launchPersistentContext(profileDir, {
    headless,
    viewport: { width: 1280, height: 800 },
  });
}

async function isLoggedIn(page: Page): Promise<boolean> {
  const loginButton = page.locator(LOGIN_BUTTON_SELECTOR).first();
  const visible = await loginButton.isVisible().catch(() => false);
  return !visible;
}

async function hasInteractiveChallenge(page: Page): Promise<boolean> {
  for (const selector of CHALLENGE_SELECTORS) {
    const visible = await page.locator(selector).first().isVisible().catch(() => false);
    if (visible) {
      return true;
    }
  }
  return false;
}

async function findOtpInput(page: Page) {
  for (const selector of OTP_INPUT_SELECTORS) {
    const locator = page.locator(selector).first();
    if (await locator.isVisible().catch(() => false)) {
      return locator;
    }
  }
  return null;
}

async function requestOtpFromStdin(timeoutMs: number): Promise<string | null> {
  const signal = {
    type: 'OTP_REQUIRED',
    platform: 'tiktok',
    timestamp: new Date().toISOString(),
  };
  process.stdout.write(`${JSON.stringify(signal)}\n`);

  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      crlfDelay: Infinity,
    });

    const timer = setTimeout(() => {
      rl.close();
      resolve(null);
    }, timeoutMs);

    rl.once('line', (line) => {
      clearTimeout(timer);
      rl.close();
      const match = /\b(\d{6})\b/.exec(line.trim());
      resolve(match ? match[1] : null);
    });
  });
}

export async function ensureTikTokSession(
  page: Page,
  options: TikTokAuthOptions,
): Promise<SessionCheckResult> {
  await page.goto('https://www.tiktok.com/foryou', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);

  if (await hasInteractiveChallenge(page)) {
    return {
      status: 'auth_required',
      reason: 'Interactive verification challenge detected on /foryou. Run pnpm auth:bootstrap.',
    };
  }

  if (await isLoggedIn(page)) {
    options.logger.info('tiktok.session.active');
    return { status: 'authenticated' };
  }

  if (!options.email || !options.password) {
    return {
      status: 'auth_required',
      reason:
        'TikTok session expired and TIKTOK_EMAIL/TIKTOK_PASSWORD are not set. Run pnpm auth:bootstrap.',
    };
  }

  options.logger.info('tiktok.session.login_attempt');
  await page.goto('https://www.tiktok.com/login/phone-or-email/email', {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForTimeout(2000);

  if (await hasInteractiveChallenge(page)) {
    return {
      status: 'auth_required',
      reason: 'Interactive verification challenge detected on login page. Run pnpm auth:bootstrap.',
    };
  }

  const emailInput = page.locator('input[name="username"], input[type="text"]').first();
  const passwordInput = page.locator('input[type="password"]').first();
  const submitButton = page.locator('button[type="submit"]').first();

  await emailInput.fill(options.email);
  await passwordInput.fill(options.password);
  await submitButton.click();
  await page.waitForTimeout(3000);

  if (await hasInteractiveChallenge(page)) {
    return {
      status: 'auth_required',
      reason:
        'Interactive verification challenge triggered after login submit. Run pnpm auth:bootstrap.',
    };
  }

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const otpInput = await findOtpInput(page);
    if (!otpInput) {
      break;
    }

    options.logger.info('tiktok.session.otp_requested', { attempt });
    const code = await requestOtpFromStdin(options.otpTimeoutMs);
    if (!code) {
      return {
        status: 'auth_required',
        reason: `Email OTP not received within ${options.otpTimeoutMs}ms`,
      };
    }

    await otpInput.fill(code);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(3000);

    if (await hasInteractiveChallenge(page)) {
      return {
        status: 'auth_required',
        reason: 'Interactive verification challenge triggered after OTP. Run pnpm auth:bootstrap.',
      };
    }
  }

  await page.goto('https://www.tiktok.com/foryou', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);

  if (await isLoggedIn(page)) {
    options.logger.info('tiktok.session.authenticated_via_credentials');
    return { status: 'authenticated' };
  }

  return {
    status: 'auth_required',
    reason: 'Unable to confirm authenticated TikTok session. Run pnpm auth:bootstrap.',
  };
}
