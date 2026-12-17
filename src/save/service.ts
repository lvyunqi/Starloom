// SaveService: queued writes, debounced autosave, double-buffered slots with validated backup rotation.
import { ACTIVE_SAVE_SLOT_KEY, BACKUP_KEY, LEGACY_BACKUP_KEY, LEGACY_SAVE_KEY, SAVE_KEY, type StorageAdapter } from '../platform/storage';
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

export const SAVE_SLOT_COUNT = 8;
export interface SaveSlotInfo { slot: number; exists: boolean; savedAt?: string; seed?: number; minutes?: number; buildings?: number; active: boolean; corrupt?: boolean; recovered?: boolean }
const slotKey = (slot: number) => slot === 1 ? SAVE_KEY : `starloom.save.slot.${slot}`;
const backupKey = (slot: number) => slot === 1 ? BACKUP_KEY : `starloom.save.slot.${slot}.bak`;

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
  activeSlot = 1;
  private firstDirtyAt = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private memoryMain: string | null = null;
  private generation = 0;

  constructor(adapter: StorageAdapter) { this.adapter = adapter; }

  private readKeyRaw(k: string): Promise<{ ok: boolean; value: string | null }> {
    return this.adapter.read(k).then(v => ({ ok: true, value: v }), () => ({ ok: false, value: null }));
  }

  private async migrateLegacy(): Promise<void> {
    const migrated = await this.readKeyRaw('starloom.save.migrated-v1');
    if (!migrated.ok || migrated.value === '1') return;
    for (const [key, oldKey] of [[SAVE_KEY, LEGACY_SAVE_KEY], [BACKUP_KEY, LEGACY_BACKUP_KEY]]) {
      const current = await this.readKeyRaw(key);
      if (!current.ok) return;
      if (current.value) continue;
      const legacy = await this.readKeyRaw(oldKey);
      if (!legacy.ok) return;
      if (legacy.value) {
        try { await this.adapter.write(key, legacy.value); }
        catch { return; } // Retry next launch when storage is available.
      }
    }
    await this.adapter.write('starloom.save.migrated-v1', '1').catch(() => undefined);
  }

  async exportSlot(slot: number): Promise<string | null> {
    if (!Number.isInteger(slot) || slot < 1 || slot > SAVE_SLOT_COUNT) return null;
    await this.queue;
    for (const key of [slotKey(slot), backupKey(slot)]) {
      const { value } = await this.readKeyRaw(key);
      if (value && parseEnvelope(value).ok) return value;
    }
    return null;
  }

  async listSlots(): Promise<SaveSlotInfo[]> {
    await this.migrateLegacy();
    const slots: SaveSlotInfo[] = [];
    for (let slot = 1; slot <= SAVE_SLOT_COUNT; slot++) {
      const raw = await this.readKeyRaw(slotKey(slot));
      const main = raw.value ? parseEnvelope(raw.value) : null;
      if (main?.ok && main.env) {
        const g = main.env.game;
        slots.push({ slot, exists: true, savedAt: main.env.savedAt, seed: g.seed, minutes: Math.floor(g.time / 60), buildings: Object.keys(g.tiles).length, active: slot === this.activeSlot });
        continue;
      }
      const backupRaw = await this.readKeyRaw(backupKey(slot));
      const backup = backupRaw.value ? parseEnvelope(backupRaw.value) : null;
      if (backup?.ok && backup.env) {
        const g = backup.env.game;
        slots.push({ slot, exists: true, savedAt: backup.env.savedAt, seed: g.seed, minutes: Math.floor(g.time / 60), buildings: Object.keys(g.tiles).length, active: slot === this.activeSlot, recovered: true });
        continue;
      }
      const hasData = !raw.ok || !backupRaw.ok || !!raw.value || !!backupRaw.value;
      slots.push({ slot, exists: false, ...(hasData ? { corrupt: true } : {}), active: slot === this.activeSlot });
    }
    return slots;
  }

  async setActiveSlot(slot: number): Promise<boolean> {
    if (!Number.isInteger(slot) || slot < 1 || slot > SAVE_SLOT_COUNT) return false;
    await this.queue;
    await this.adapter.write(ACTIVE_SAVE_SLOT_KEY, String(slot));
    this.activeSlot = slot;
    this.memoryMain = null;
    this.lastSavedISO = null;
    return true;
  }

  async load(slot?: number): Promise<LoadOutcome> {
    await this.queue;
    await this.migrateLegacy();
    if (slot === undefined) {
      const recent = Number((await this.readKeyRaw(ACTIVE_SAVE_SLOT_KEY)).value);
      slot = Number.isInteger(recent) && recent >= 1 && recent <= SAVE_SLOT_COUNT ? recent : this.activeSlot;
    }
    if (!Number.isInteger(slot) || slot < 1 || slot > SAVE_SLOT_COUNT) return { source: 'new', warning: '存档位无效' };
    if (slot !== this.activeSlot) this.memoryMain = null;
    this.activeSlot = slot;
    this.lastSavedISO = null;
    await this.adapter.write(ACTIVE_SAVE_SLOT_KEY, String(slot)).catch(() => undefined);
    const main = await this.readKeyRaw(slotKey(slot));
    if (!main.ok) return { source: 'new', warning: '无法读取存储（可能被浏览器禁用），请检查隐私设置', suspended: true };
    if (main.value) {
      const r = parseEnvelope(main.value);
      if (r.ok && r.env) { this.lastSavedISO = r.env.savedAt; return { source: 'main', state: r.env.game, view: r.env.view }; }
      const bak = await this.readKeyRaw(backupKey(slot));
      const rb = bak.ok && bak.value ? parseEnvelope(bak.value) : { ok: false as const };
      if (rb.ok && rb.env) { this.lastSavedISO = rb.env.savedAt; return { source: 'backup', state: rb.env.game, view: rb.env.view, warning: '主存档损坏，已从备份恢复', suspended: true }; }
      if (this.memoryMain) {
        const rm = parseEnvelope(this.memoryMain);
        if (rm.ok && rm.env) { this.lastSavedISO = rm.env.savedAt; return { source: 'memory', state: rm.env.game, view: rm.env.view, warning: '主存档损坏，已从内存恢复', suspended: true }; }
      }
      return { source: 'new', warning: '主存档损坏且没有可用备份，已开新档（自动存档已暂停，去「存档管理」手动保存或重置）', suspended: true };
    }
    const bak = await this.readKeyRaw(backupKey(slot));
    if (bak.ok && bak.value) {
      const rb = parseEnvelope(bak.value);
      if (rb.ok && rb.env) { this.lastSavedISO = rb.env.savedAt; return { source: 'backup', state: rb.env.game, view: rb.env.view, warning: '未找到主存档，已从备份恢复', suspended: true }; }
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
    const targetSlot = this.activeSlot;
    const text = JSON.stringify(makeEnvelope(state, view));
    return this.enqueue(async () => {
      try {
        const key = slotKey(targetSlot), backup = backupKey(targetSlot);
        const prev = await this.readKeyRaw(key);
        if (prev.ok && prev.value) {
          // only rotate a VALID previous main save into the backup slot
          const pv = parseEnvelope(prev.value);
          if (pv.ok) { try { await this.adapter.write(backup, prev.value); } catch { /* best effort */ } }
        }
        if (gen !== this.generation) return true; // superseded by an import/reset while queued
        await this.adapter.write(key, text);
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
  async installEnvelope(env: SaveEnvelope, current?: GameState, view?: SaveView, targetSlot = this.activeSlot): Promise<boolean> {
    if (!Number.isInteger(targetSlot) || targetSlot < 1 || targetSlot > SAVE_SLOT_COUNT) return false;
    this.generation++;
    return this.enqueue(async () => {
      try {
        const key = slotKey(targetSlot), backup = backupKey(targetSlot);
        const currentText = current && targetSlot === this.activeSlot
          ? JSON.stringify(makeEnvelope(current, view)) : await this.adapter.read(key);
        if (currentText && parseEnvelope(currentText).ok) await this.adapter.write(backup, currentText);
        await this.adapter.write(key, JSON.stringify(env));
        await this.adapter.write(ACTIVE_SAVE_SLOT_KEY, String(targetSlot)).catch(() => undefined);
        this.activeSlot = targetSlot;
        this.memoryMain = JSON.stringify(env);
        this.dirty = false; this.suspended = false; this.lastSavedISO = env.savedAt; this.lastError = null;
        return true;
      } catch (e) { this.lastError = String((e as Error)?.message ?? e); return false; }
    });
  }

  async exportText(state: GameState, view?: SaveView): Promise<string> { return JSON.stringify(makeEnvelope(state, view), null, 2); }

  async resetAll(): Promise<void> {
    this.generation++;
    const targetSlot = this.activeSlot;
    return this.enqueue(async () => {
      await this.adapter.remove(slotKey(targetSlot)).catch(() => undefined);
      await this.adapter.remove(backupKey(targetSlot)).catch(() => undefined);
      this.memoryMain = null; this.dirty = false; this.lastSavedISO = null; this.suspended = false;
    });
  }
}

export { SAVE_VERSION };
