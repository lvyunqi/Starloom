// SaveService: auto-save with debounce, double-buffered slots, backup rollback.
import { BACKUP_KEY, SAVE_KEY, type StorageAdapter } from '../platform/storage';
import { SAVE_VERSION, makeEnvelope, parseEnvelope, validateEnvelope, type SaveEnvelope, type SaveView } from './envelope';
import type { GameState } from '../game/types';

export interface LoadOutcome {
  source: 'main' | 'backup' | 'new' | 'memory';
  state?: GameState;
  view?: SaveView;
  warning?: string;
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
  private firstDirtyAt = 0;
  private saving: Promise<void> | null = null;
  private memoryMain: string | null = null;

  constructor(adapter: StorageAdapter) { this.adapter = adapter; }

  private async readKey(k: string): Promise<string | null> {
    try { return await this.adapter.read(k); } catch { return null; }
  }

  async load(): Promise<LoadOutcome> {
    const main = await this.readKey(SAVE_KEY);
    if (main) {
      const r = parseEnvelope(main);
      if (r.ok && r.env) {
        this.lastSavedISO = r.env.savedAt;
        return { source: 'main', state: r.env.game, view: r.env.view };
      }
      const bak = await this.readKey(BACKUP_KEY);
      const rb = bak ? parseEnvelope(bak) : { ok: false as const };
      if (rb.ok && rb.env) return { source: 'backup', state: rb.env.game, view: rb.env.view, warning: '主存档损坏，已从备份恢复' };
      // try memory fallback
      if (this.memoryMain) {
        const rm = parseEnvelope(this.memoryMain);
        if (rm.ok && rm.env) return { source: 'memory', state: rm.env.game, view: rm.env.view, warning: '主存档损坏，已从内存备份恢复' };
      }
      return { source: 'new', warning: '主存档损坏且没有可用备份，已开新档（旧档文本保留在无法读取的存储里）' };
    }
    const bak = await this.readKey(BACKUP_KEY);
    if (bak) {
      const rb = parseEnvelope(bak);
      if (rb.ok && rb.env) return { source: 'backup', state: rb.env.game, view: rb.env.view, warning: '未找到主存档，已从备份恢复' };
    }
    return { source: 'new' };
  }

  markDirty() { if (!this.dirty) { this.dirty = true; this.firstDirtyAt = Date.now(); } }

  /** Called every frame; performs debounced autosave. */
  async maybeAutosave(state: GameState, view: SaveView): Promise<void> {
    if (!this.dirty || this.saving) return;
    const now = Date.now();
    if (now - this.lastSaveAt >= AUTOSAVE_DEBOUNCE_MS || now - this.firstDirtyAt >= AUTOSAVE_MAX_MS) {
      await this.saveNow(state, view);
    }
  }

  async saveNow(state: GameState, view?: SaveView): Promise<boolean> {
    if (this.saving) { try { await this.saving; } catch { /* ignore */ } }
    const text = JSON.stringify(makeEnvelope(state, view));
    this.saving = (async () => {
      try {
        const prev = await this.readKey(SAVE_KEY);
        if (prev) { try { await this.adapter.write(BACKUP_KEY, prev); } catch { /* best effort */ } }
        await this.adapter.write(SAVE_KEY, text);
        this.memoryMain = text;
        this.dirty = false; this.lastSaveAt = Date.now(); this.lastSavedISO = new Date().toISOString(); this.saveCount++; this.lastError = null;
      } catch (e) {
        this.lastError = String((e as Error)?.message ?? e);
      } finally { this.saving = null; }
    })();
    await this.saving;
    return this.lastError === null;
  }

  /** Used by import: keep the current save as backups, then write the imported envelope. */
  async installEnvelope(env: SaveEnvelope, current?: GameState, view?: SaveView): Promise<boolean> {
    try {
      const currentText = current ? JSON.stringify(makeEnvelope(current, view)) : await this.readKey(SAVE_KEY);
      if (currentText) { await this.adapter.write(BACKUP_KEY, currentText); this.memoryMain = currentText; }
      await this.adapter.write(SAVE_KEY, JSON.stringify(env));
      this.dirty = false; this.lastSavedISO = env.savedAt;
      return true;
    } catch (e) { this.lastError = String((e as Error)?.message ?? e); return false; }
  }

  async exportText(state: GameState, view?: SaveView): Promise<string> { return JSON.stringify(makeEnvelope(state, view), null, 2); }

  async resetAll(): Promise<void> {
    try { await this.adapter.remove(SAVE_KEY); await this.adapter.remove(BACKUP_KEY); } catch { /* ignore */ }
    this.memoryMain = null; this.dirty = false; this.lastSavedISO = null;
  }
}

export { SAVE_VERSION };
