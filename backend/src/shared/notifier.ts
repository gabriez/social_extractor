import axios from 'axios';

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

  const response = await axios.post(webhookUrl, body, {
    headers: { 'content-type': 'application/json' },
    timeout: 10_000,
    validateStatus: () => true,
  });

  return response.status >= 200 && response.status < 300;
}
