import { useStorage } from '@plasmohq/storage/hook';
import { useState } from 'react';
import type { IngestSyncSummary } from './background/index';

export default function IndexPopup() {
  const [username, setUsername] = useStorage<string>('tiktokUsername', '');
  const [autoSync, setAutoSync] = useStorage<boolean>('autoSyncEnabled', false);
  const [lastSyncAt] = useStorage<string>('lastSyncAt', '');
  const [lastSyncResult] = useStorage<IngestSyncSummary | null>('lastSyncResult', null);
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState('Ready.');

  async function handleToggleAutoSync(enabled: boolean): Promise<void> {
    await setAutoSync(enabled);
    await chrome.runtime.sendMessage({ type: 'SET_AUTO_SYNC', enabled });
  }

  async function handleSyncNow(): Promise<void> {
    setBusy(true);
    setStatusMessage('Syncing with local ingest server...');
    try {
      const response = (await chrome.runtime.sendMessage({
        type: 'SYNC_NOW',
        username: username.trim(),
      })) as { message?: string } | undefined;
      setStatusMessage(response?.message ?? 'Done.');
    } catch (err: unknown) {
      setStatusMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      style={{
        width: 300,
        padding: 14,
        backgroundColor: '#0f1115',
        color: '#f4f4f5',
        fontFamily: 'system-ui, -apple-system, sans-serif',
      }}
    >
      <h1 style={{ fontSize: 15, margin: '0 0 10px' }}>TikTok Social Extractor</h1>

      <label
        htmlFor="username"
        style={{ display: 'block', fontSize: 12, color: '#a1a1aa', marginBottom: 4 }}
      >
        TikTok Username
      </label>
      <input
        id="username"
        type="text"
        value={username}
        placeholder="@your_handle"
        onChange={(e) => void setUsername(e.target.value)}
        style={{
          width: '100%',
          boxSizing: 'border-box',
          padding: 8,
          borderRadius: 6,
          border: '1px solid #27272a',
          backgroundColor: '#18181b',
          color: '#fff',
          marginBottom: 10,
        }}
      />

      <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, fontSize: 12 }}>
        <input
          type="checkbox"
          checked={autoSync}
          onChange={(e) => void handleToggleAutoSync(e.target.checked)}
        />
        Auto-sync every 2 hours
      </label>

      <button
        type="button"
        disabled={busy}
        onClick={() => void handleSyncNow()}
        style={{
          width: '100%',
          padding: 9,
          border: 0,
          borderRadius: 6,
          backgroundColor: '#2563eb',
          color: '#fff',
          fontWeight: 600,
          cursor: busy ? 'default' : 'pointer',
          opacity: busy ? 0.6 : 1,
        }}
      >
        {busy ? 'Syncing...' : 'Sync Liked & Favorites'}
      </button>

      <div style={{ marginTop: 10, fontSize: 12, color: '#a1a1aa', wordBreak: 'break-word' }}>
        {statusMessage}
      </div>

      {lastSyncAt ? (
        <div style={{ marginTop: 6, fontSize: 11, color: '#71717a' }}>
          Last sync: {lastSyncAt} (pending: {lastSyncResult?.pendingCount ?? '?'})
        </div>
      ) : null}
    </div>
  );
}
