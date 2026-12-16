// Native (Capacitor) storage adapter. Falls back to WebStorageAdapter automatically.
import { Preferences } from '@capacitor/preferences';
import { WebStorageAdapter, type StorageAdapter } from './storage';

class PreferencesAdapter implements StorageAdapter {
  readonly kind = 'native' as const;
  async read(key: string) { return (await Preferences.get({ key })).value; }
  async write(key: string, value: string) { await Preferences.set({ key, value }); }
  async remove(key: string) { await Preferences.remove({ key }); }
}

let cached: Promise<StorageAdapter> | null = null;

/** Pick the best adapter for the current runtime: Capacitor native → Preferences, web → localStorage. */
export function getAdapter(): Promise<StorageAdapter> {
  if (!cached) {
    cached = (async () => {
      try {
        const { Capacitor } = await import('@capacitor/core');
        if (Capacitor.isNativePlatform()) return new PreferencesAdapter();
      } catch { /* web */ }
      return new WebStorageAdapter();
    })();
  }
  return cached;
}

export function isNative(): boolean {
  try { return (window as any).Capacitor?.isNativePlatform?.() === true; } catch { return false; }
}
