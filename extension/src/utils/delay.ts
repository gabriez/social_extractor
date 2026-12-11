const MIN_DELAY_MS = 1000; // 1 segundo
const MAX_DELAY_MS = 6000; // 3 segundos

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function random_delay(minMs: number = MIN_DELAY_MS, maxMs: number = MAX_DELAY_MS): Promise<void> {
  const delayMs = Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}
