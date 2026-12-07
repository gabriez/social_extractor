import { useStorage } from '@plasmohq/storage/hook';
import { useState } from 'react';
import type { IngestSyncSummary } from './background/index';

export default function IndexPopup() {
  const [tiktokUsername, setTiktokUsername] = useStorage<string>('tiktokUsername', '');
  const [instagramUsername, setInstagramUsername] = useStorage<string>('instagramUsername', '');
  const [autoSync, setAutoSync] = useStorage<boolean>('autoSyncEnabled', false);
  const [lastSyncAt] = useStorage<string>('lastSyncAt', '');
  const [lastSyncResult] = useStorage<IngestSyncSummary | null>('lastSyncResult', null);
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState('Ready.');

  async function handleToggleAutoSync(enabled: boolean): Promise<void> {
    await setAutoSync(enabled);
    await chrome.runtime.sendMessage({ type: 'SET_AUTO_SYNC', enabled });
  }

  async function handleSync(type: 'SYNC_NOW' | 'SYNC_INSTAGRAM_SAVED', username: string): Promise<void> {
    setBusy(true);
    setStatusMessage('Syncing with local ingest server...');
    try {
      const response = (await chrome.runtime.sendMessage({
        type,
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
        width: 310,
        padding: 14,
        backgroundColor: '#0f1115',
        color: '#f4f4f5',
        fontFamily: 'system-ui, -apple-system, sans-serif',
      }}
    >
      <h1 style={{ fontSize: 15, margin: '0 0 12px' }}>Social Extractor</h1>

      <label
        htmlFor="tiktok-username"
        style={{ display: 'block', fontSize: 12, color: '#a1a1aa', marginBottom: 4 }}
      >
        TikTok Username
      </label>
      <input
        id="tiktok-username"
        type="text"
        value={tiktokUsername}
        placeholder="@your_handle"
        onChange={(e) => void setTiktokUsername(e.target.value)}
        style={{
          width: '100%',
          boxSizing: 'border-box',
          padding: 8,
          borderRadius: 6,
          border: '1px solid #27272a',
          backgroundColor: '#18181b',
          color: '#fff',
          marginBottom: 8,
        }}
      />

      <button
        type="button"
        disabled={busy}
        onClick={() => void handleSync('SYNC_NOW', tiktokUsername)}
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
          marginBottom: 12,
        }}
      >
        {busy ? 'Syncing...' : 'Sync TikTok Liked & Saved'}
      </button>

      <label
        htmlFor="instagram-username"
        style={{ display: 'block', fontSize: 12, color: '#a1a1aa', marginBottom: 4 }}
      >
        Instagram Username
      </label>
      <input
        id="instagram-username"
        type="text"
        value={instagramUsername}
        placeholder="your_ig_handle"
        onChange={(e) => void setInstagramUsername(e.target.value)}
        style={{
          width: '100%',
          boxSizing: 'border-box',
          padding: 8,
          borderRadius: 6,
          border: '1px solid #27272a',
          backgroundColor: '#18181b',
          color: '#fff',
          marginBottom: 8,
        }}
      />

      <button
        type="button"
        disabled={busy}
        onClick={() => void handleSync('SYNC_INSTAGRAM_SAVED', instagramUsername)}
        style={{
          width: '100%',
          padding: 9,
          border: 0,
          borderRadius: 6,
          backgroundColor: '#db2777',
          color: '#fff',
          fontWeight: 600,
          cursor: busy ? 'default' : 'pointer',
          opacity: busy ? 0.6 : 1,
          marginBottom: 12,
        }}
      >
        {busy ? 'Syncing...' : 'Sync Instagram Saved'}
      </button>

      <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, fontSize: 12 }}>
        <input
          type="checkbox"
          checked={autoSync}
          onChange={(e) => void handleToggleAutoSync(e.target.checked)}
        />
        Auto-sync every 2 hours
      </label>

      <div style={{ marginTop: 8, fontSize: 12, color: '#a1a1aa', wordBreak: 'break-word' }}>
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
