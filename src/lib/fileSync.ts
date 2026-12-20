/**
 * Interim sync: Stella keeps one JSON file you choose up to date (PLAN.md, "Decisions").
 * Uses the File System Access API from extension pages. The background worker cannot hold
 * the file handle, so whichever Stella page is open (usually the new tab page) does the write.
 */
import { del, get, set } from 'idb-keyval';
import { browser } from 'wxt/browser';
import type { StellaFile } from '../core/snapshot';
import { send } from './messages';

const KEY = 'syncHandle';

type Handle = FileSystemFileHandle & {
  queryPermission(o: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(o: { mode: 'readwrite' }): Promise<PermissionState>;
};

export type SyncStatus = { state: 'off' } | { state: 'ok'; name: string; savedAt?: number } | { state: 'paused'; name: string } | { state: 'unsupported' };

const supported = () => typeof (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function';

export async function syncStatus(): Promise<SyncStatus> {
  if (!supported()) return { state: 'unsupported' };
  const h = (await get(KEY)) as Handle | undefined;
  if (!h) return { state: 'off' };
  const perm = await h.queryPermission({ mode: 'readwrite' });
  const { syncSavedAt } = await browser.storage.local.get('syncSavedAt');
  return perm === 'granted' ? { state: 'ok', name: h.name, savedAt: syncSavedAt as number | undefined } : { state: 'paused', name: h.name };
}

export async function chooseSyncFile(profileName: string): Promise<SyncStatus> {
  const picker = (window as unknown as { showSaveFilePicker: (o: unknown) => Promise<Handle> }).showSaveFilePicker;
  const h = await picker({
    suggestedName: `stella-${profileName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`,
    types: [{ description: 'Stella JSON', accept: { 'application/json': ['.json'] } }],
  });
  await set(KEY, h);
  await writeNow();
  return syncStatus();
}

export async function stopSync(): Promise<void> {
  await del(KEY);
}

/** Must run from a click: asks the browser to let Stella write the file again. */
export async function resumeSync(): Promise<SyncStatus> {
  const h = (await get(KEY)) as Handle | undefined;
  if (h) await h.requestPermission({ mode: 'readwrite' });
  await writeNow();
  return syncStatus();
}

async function write(file: StellaFile): Promise<boolean> {
  const h = (await get(KEY)) as Handle | undefined;
  if (!h) return false;
  if ((await h.queryPermission({ mode: 'readwrite' })) !== 'granted') return false;
  const w = await h.createWritable();
  await w.write(JSON.stringify(file, null, 2));
  await w.close();
  await browser.storage.local.set({ syncSavedAt: Date.now() });
  return true;
}

export async function writeNow(): Promise<boolean> {
  const file = await send({ type: 'exportFile' });
  return write(file);
}

let started = false;

/** Listen for snapshots and write them. Call once per extension page. */
export function startFileSync(): void {
  if (started || !supported()) return;
  started = true;
  browser.runtime.onMessage.addListener((m: unknown) => {
    const msg = m as { type?: string; file?: StellaFile };
    if (msg?.type === 'snapshot' && msg.file) void write(msg.file).catch(() => undefined);
  });
  // Catch up on open, in case nothing was open when the last snapshot fired.
  void writeNow().catch(() => undefined);
}

export function download(name: string, text: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
