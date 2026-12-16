// SaveService: queued writes, debounced autosave, double-buffered slots with validated backup rotation.
import { BACKUP_KEY, SAVE_KEY, type StorageAdapter } from '../platform/storage';
import { SAVE_VERSION, makeEnvelope, parseEnvelope, type SaveEnvelope, type SaveView } from './envelope';
import type { GameState } from '../game/types';

export interface LoadOutcome {
  source: 'main' | 'backup' | 'new' | 'memory';
  state?: GameState;
  view?: SaveView;
  warning?: string;
  /** true when there was existing data that could not be read/validated — autosave stays suspended to avoid overwriting */
  suspended?: boolean;
}

const AUTOSAVE_DEBOUNCE_MS = 3000;
const AUTOSAVE_MAX_MS = 10000;

export class SaveService {
  adapter: StorageAdapter;
  dirty = false;
  lastSaveAt = 0;
  lastSavedISO: string | null = null;
  saveCount = 0;
  lastError: string | null = null;
  /** When true, automatic saves are paused until explicit user action (reset/import/saveNow). */
  suspended = false;
  private firstDirtyAt = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private memoryMain: string | null = null;
  private generation = 0;

  constructor(adapter: StorageAdapter) { this.adapter = adapter; }

  private readKeyRaw(k: string): Promise<{ ok: boolean; value: string | null }> {
    return this.adapter.read(k).then(v => ({ ok: true, value: v }), () => ({ ok: false, value: null }));
  }

  async load(): Promise<LoadOutcome> {
    const main = await this.readKeyRaw(SAVE_KEY);
    if (!main.ok) return { source: 'new', warning: '无法读取存储（可能被浏览器禁用），请检查隐私设置', suspended: true };
    if (main.value) {
      const r = parseEnvelope(main.value);
      if (r.ok && r.env) { this.lastSavedISO = r.env.savedAt; return { source: 'main', state: r.env.game, view: r.env.view }; }
      const bak = await this.readKeyRaw(BACKUP_KEY);
      const rb = bak.ok && bak.value ? parseEnvelope(bak.value) : { ok: false as const };
      if (rb.ok && rb.env) return { source: 'backup', state: rb.env.game, view: rb.env.view, warning: '主存档损坏，已从备份恢复', suspended: true };
      if (this.memoryMain) {
        const rm = parseEnvelope(this.memoryMain);
        if (rm.ok && rm.env) return { source: 'memory', state: rm.env.game, view: rm.env.view, warning: '主存档损坏，已从内存恢复', suspended: true };
      }
      return { source: 'new', warning: '主存档损坏且没有可用备份，已开新档（自动存档已暂停，去「存档管理」手动保存或重置）', suspended: true };
    }
    const bak = await this.readKeyRaw(BACKUP_KEY);
    if (bak.ok && bak.value) {
      const rb = parseEnvelope(bak.value);
      if (rb.ok && rb.env) return { source: 'backup', state: rb.env.game, view: rb.env.view, warning: '未找到主存档，已从备份恢复', suspended: true };
    }
    return { source: 'new' };
  }

  markDirty() { if (!this.dirty) { this.dirty = true; this.firstDirtyAt = Date.now(); } }

  /** Serialize all storage mutations. */
  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.then(() => undefined, () => undefined);
    return run;
  }

  async maybeAutosave(state: GameState, view: SaveView): Promise<void> {
    if (!this.dirty || this.suspended) return;
    const now = Date.now();
    if (now - this.lastSaveAt >= AUTOSAVE_DEBOUNCE_MS || now - this.firstDirtyAt >= AUTOSAVE_MAX_MS) {
      await this.saveNow(state, view);
    }
  }

  /** Force a save (also clears the suspended flag). */
  async saveNow(state: GameState, view?: SaveView): Promise<boolean> {
    const gen = this.generation;
    const text = JSON.stringify(makeEnvelope(state, view));
    return this.enqueue(async () => {
      try {
        const prev = await this.readKeyRaw(SAVE_KEY);
        if (prev.ok && prev.value) {
          // only rotate a VALID previous main save into the backup slot
          const pv = parseEnvelope(prev.value);
          if (pv.ok) { try { await this.adapter.write(BACKUP_KEY, prev.value); } catch { /* best effort */ } }
        }
        if (gen !== this.generation) return true; // superseded by an import/reset while queued
        await this.adapter.write(SAVE_KEY, text);
        this.memoryMain = text;
        this.dirty = false; this.lastSaveAt = Date.now(); this.lastSavedISO = new Date().toISOString(); this.saveCount++; this.lastError = null;
        this.suspended = false;
        return true;
      } catch (e) {
        this.lastError = String((e as Error)?.message ?? e);
        return false;
      }
    });
  }

  /** Used by import: keep the current save as backup, then write the imported envelope (queued). */
  async installEnvelope(env: SaveEnvelope, current?: GameState, view?: SaveView): Promise<boolean> {
    this.generation++;
    return this.enqueue(async () => {
      try {
        const currentText = current ? JSON.stringify(makeEnvelope(current, view)) : (await this.readKeyRaw(SAVE_KEY)).value;
        if (currentText) { const pv = parseEnvelope(currentText); if (pv.ok) { try { await this.adapter.write(BACKUP_KEY, currentText); } catch { /* best effort */ } } }
        await this.adapter.write(SAVE_KEY, JSON.stringify(env));
        this.memoryMain = JSON.stringify(env);
        this.dirty = false; this.suspended = false; this.lastSavedISO = env.savedAt; this.lastError = null;
        return true;
      } catch (e) { this.lastError = String((e as Error)?.message ?? e); return false; }
    });
  }

  async exportText(state: GameState, view?: SaveView): Promise<string> { return JSON.stringify(makeEnvelope(state, view), null, 2); }

  async resetAll(): Promise<void> {
    this.generation++;
    return this.enqueue(async () => {
      await this.adapter.remove(SAVE_KEY).catch(() => undefined);
      await this.adapter.remove(BACKUP_KEY).catch(() => undefined);
      this.memoryMain = null; this.dirty = false; this.lastSavedISO = null; this.suspended = false;
    });
  }
}

export { SAVE_VERSION };
