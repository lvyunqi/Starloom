// Storage adapters for Web (localStorage) and native App (Capacitor Preferences).
export interface StorageAdapter {
  readonly kind: 'web' | 'native';
  read(key: string): Promise<string | null>;
  write(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export class WebStorageAdapter implements StorageAdapter {
  readonly kind = 'web' as const;
  async read(key: string): Promise<string | null> { try { return window.localStorage.getItem(key); } catch { return null; } }
  async write(key: string, value: string): Promise<void> { window.localStorage.setItem(key, value); }
  async remove(key: string): Promise<void> { window.localStorage.removeItem(key); }
  /** Ask the browser to keep our origin data from automatic eviction (best effort). */
  async requestPersistence(): Promise<boolean> {
    try {
      if (navigator.storage?.persist) return await navigator.storage.persist();
    } catch { /* ignore */ }
    return false;
  }
}

// Slot 1 keeps the historic constants as the default slot. Legacy single-save
// keys are migrated by SaveService without removing the originals.
export const SAVE_KEY = 'starloom.save.slot.1';
export const BACKUP_KEY = 'starloom.save.slot.1.bak';
export const LEGACY_SAVE_KEY = 'starloom.save';
export const LEGACY_BACKUP_KEY = 'starloom.save.bak';
export const ACTIVE_SAVE_SLOT_KEY = 'starloom.save.active-slot';
export const SETTINGS_KEY = 'starloom.settings';
