export interface AlertPayload {
  title: string;
  message: string;
  runId: string;
  severity: 'warn' | 'error';
}

export async function sendWebhookAlert(
  webhookUrl: string,
  payload: AlertPayload,
): Promise<boolean> {
  if (!webhookUrl) {
    return false;
  }

  const body = {
    content: `[${payload.severity.toUpperCase()}] ${payload.title} (run: ${payload.runId})\n${payload.message}`,
    text: `[${payload.severity.toUpperCase()}] ${payload.title} (run: ${payload.runId})\n${payload.message}`,
  };

  const response = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

  return response.ok;
}
