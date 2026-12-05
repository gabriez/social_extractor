const usernameInput = document.getElementById('username') as HTMLInputElement;
const autoSyncCheckbox = document.getElementById('autoSync') as HTMLInputElement;
const syncBtn = document.getElementById('syncBtn') as HTMLButtonElement;
const statusEl = document.getElementById('status') as HTMLDivElement;

async function init(): Promise<void> {
  const data = await chrome.storage.local.get([
    'tiktokUsername',
    'autoSyncEnabled',
    'lastSyncAt',
    'lastSyncResult',
  ]);
  if (data.tiktokUsername) usernameInput.value = data.tiktokUsername;
  autoSyncCheckbox.checked = Boolean(data.autoSyncEnabled);
  if (data.lastSyncAt) {
    statusEl.textContent = `Last sync: ${data.lastSyncAt} (pending: ${data.lastSyncResult?.pendingCount ?? '?'})`;
  }
}

usernameInput.addEventListener('change', () => {
  chrome.storage.local.set({ tiktokUsername: usernameInput.value.trim() }).catch(() => {});
});

autoSyncCheckbox.addEventListener('change', () => {
  chrome.runtime
    .sendMessage({ type: 'SET_AUTO_SYNC', enabled: autoSyncCheckbox.checked })
    .catch(() => {});
});

syncBtn.addEventListener('click', async () => {
  const username = usernameInput.value.trim();
  await chrome.storage.local.set({ tiktokUsername: username });
  syncBtn.disabled = true;
  statusEl.textContent = 'Syncing with local ingest server...';

  try {
    const response = await chrome.runtime.sendMessage({ type: 'SYNC_NOW', username });
    statusEl.textContent = response?.message ?? 'Done.';
  } catch (err: unknown) {
    statusEl.textContent = err instanceof Error ? err.message : String(err);
  } finally {
    syncBtn.disabled = false;
  }
});

init().catch(() => {});
