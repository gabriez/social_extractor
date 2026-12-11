export const INGEST_BASE = 'http://127.0.0.1:3847';

export async function postJson<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${INGEST_BASE}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return (await res.json()) as T;
}
