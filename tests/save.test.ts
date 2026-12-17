import { describe, it, expect } from 'vitest';
import { makeEnvelope, validateEnvelope, parseEnvelope, summarize, SAVE_VERSION } from '../src/save/envelope';
import { SaveService } from '../src/save/service';
import { SAVE_KEY, BACKUP_KEY, LEGACY_SAVE_KEY, type StorageAdapter } from '../src/platform/storage';
import { newGame, place, advance } from '../src/game/index';

class MemAdapter implements StorageAdapter {
  kind = 'web' as const;
  data: Record<string, string> = {};
  failNext = false;
  async read(k: string) { return this.data[k] ?? null; }
  async write(k: string, v: string) { if (this.failNext) { this.failNext = false; throw new Error('QuotaExceeded'); } this.data[k] = v; }
  async remove(k: string) { delete this.data[k]; }
}

function gameWithFactory() {
  const s = newGame(777);
  place(s, 'wind', 25, 18); place(s, 'miner', 17, 20); place(s, 'smelter', 18, 20, { recipe: 'smelt_iron' }); place(s, 'belt', 19, 20, { dir: 1 });
  advance(s, 5, 0.1);
  return s;
}

describe('save envelope', () => {
  it('builds a versioned envelope without transient fields', () => {
    const s = gameWithFactory();
    expect((s as any)._map).toBeTruthy();
    const env = makeEnvelope(s, { yaw: 1, pitch: 0.4, dist: 400 }, new Date('2026-01-02T03:04:05Z'));
    expect(env.format).toBe('starloom-save'); expect(env.version).toBe(SAVE_VERSION);
    expect(env.savedAt).toBe('2026-01-02T03:04:05.000Z');
    expect((env.game as any)._map).toBeUndefined();
    expect(env.view?.dist).toBe(400);
    expect(env.game.time).toBeCloseTo(s.time);
    expect(env.game.tiles['18,20'].type).toBe('smelter');
  });
  it('validates good / bad inputs without throwing', () => {
    const env = makeEnvelope(gameWithFactory());
    expect(validateEnvelope(env).ok).toBe(true);
    expect(validateEnvelope(null).ok).toBe(false);
    expect(validateEnvelope({}).ok).toBe(false);
    expect(validateEnvelope({ ...env, format: 'other' }).ok).toBe(false);
    expect(validateEnvelope({ ...env, version: 999 }).ok).toBe(false);
    expect(validateEnvelope({ ...env, game: { ...env.game, inv: { iron_ingot: -5 } } }).ok).toBe(false);
    expect(validateEnvelope({ ...env, game: { ...env.game, tiles: { '1,1': { type: 'wind', x: 2, y: 1 } } } }).ok).toBe(false);
    expect(parseEnvelope('not json').ok).toBe(false);
    expect(parseEnvelope('').ok).toBe(false);
    expect(parseEnvelope(JSON.stringify(env)).ok).toBe(true);
  });
  it('summarizes a save', () => {
    const s = gameWithFactory();
    const sum = summarize(makeEnvelope(s));
    expect(sum.buildings).toBe(5); expect(sum.seed).toBe(777); expect(sum.techs).toBe(0); expect(sum.sails).toBe(0);
  });
});

describe('SaveService', () => {
  it('loads a fresh start when storage is empty', async () => {
    const svc = new SaveService(new MemAdapter());
    const out = await svc.load();
    expect(out.source).toBe('new');
  });
  it('migrates the historic single save into slot 1 without deleting the source', async () => {
    const a=new MemAdapter(); const legacy=JSON.stringify(makeEnvelope(newGame(909)));
    a.data[LEGACY_SAVE_KEY]=legacy;
    const svc=new SaveService(a); const out=await svc.load();
    expect(out.state?.seed).toBe(909); expect(a.data[SAVE_KEY]).toBe(legacy); expect(a.data[LEGACY_SAVE_KEY]).toBe(legacy);
    expect((await svc.listSlots()).find(s=>s.slot===1)).toMatchObject({exists:true,seed:909,active:true});
  });
  it('keeps each save slot isolated and lists slot metadata', async () => {
    const a=new MemAdapter(); const svc=new SaveService(a);
    await svc.saveNow(newGame(101));
    await svc.setActiveSlot(2); await svc.saveNow(newGame(202));
    expect((await svc.load(1)).state?.seed).toBe(101);
    expect((await svc.load(2)).state?.seed).toBe(202);
    expect((await svc.listSlots()).filter(s=>s.exists).map(s=>s.slot)).toEqual([1,2]);
  });
  it('keeps a backup-only save visible and loadable', async () => {
    const a=new MemAdapter(); const backup=JSON.stringify(makeEnvelope(newGame(303)));
    a.data[BACKUP_KEY]=backup;
    const svc=new SaveService(a);
    expect((await svc.listSlots()).find(s=>s.slot===1)).toMatchObject({exists:true,seed:303,recovered:true});
    expect((await svc.load(1)).state?.seed).toBe(303);
  });
  it('does not use the previous slot in-memory copy to mask another slot corruption', async () => {
    const a=new MemAdapter(); const svc=new SaveService(a);
    await svc.saveNow(newGame(404));
    await svc.setActiveSlot(2); await svc.saveNow(newGame(505));
    await svc.load(1);
    a.data['starloom.save.slot.2']='corrupt';
    const out=await svc.load(2);
    expect(out.state).toBeUndefined();
    expect(out.suspended).toBe(true);
  });
  it('autosaves with debounce and reloads the same state', async () => {
    const a = new MemAdapter(); const svc = new SaveService(a);
    const s = gameWithFactory();
    svc.markDirty();
    await svc.saveNow(s, { yaw: 1, pitch: 0.5, dist: 400 });
    expect(svc.saveCount).toBe(1); expect(svc.dirty).toBe(false); expect(a.data[SAVE_KEY]).toBeTruthy();
    const svc2 = new SaveService(a); const out = await svc2.load();
    expect(out.source).toBe('main'); expect(out.view?.dist).toBe(400); expect(out.state?.time).toBeCloseTo(s.time);
    expect(out.state?.tiles['18,20'].type).toBe('smelter');
    // after loading the map cache is rebuilt lazily, not persisted
    expect((out.state as any)._map).toBeUndefined();
  });
  it('keeps the previous snapshot in the backup slot and rolls back when main is corrupt', async () => {
    const a = new MemAdapter(); const svc = new SaveService(a);
    const s = gameWithFactory();
    await svc.saveNow(s); // first save (no backup yet)
    s.time += 100; await svc.saveNow(s); // second save → backup holds first
    expect(a.data[BACKUP_KEY]).toBeTruthy();
    const good = JSON.parse(a.data[BACKUP_KEY]);
    expect(good.game.time).toBeLessThan(s.time);
    a.data[SAVE_KEY] = '{corrupted';
    const out = await new SaveService(a).load();
    expect(out.source).toBe('backup'); expect(out.warning).toMatch(/备份/); expect(out.state?.seed).toBe(777);
  });
  it('falls back to new game when both slots are broken', async () => {
    const a = new MemAdapter(); a.data[SAVE_KEY] = 'garbage'; a.data[BACKUP_KEY] = 'also garbage';
    const out = await new SaveService(a).load();
    expect(out.source).toBe('new'); expect(out.warning).toMatch(/损坏/);
  });
  it('installEnvelope keeps the current progress as backup and writes the imported envelope', async () => {
    const a = new MemAdapter(); const svc = new SaveService(a);
    const cur = newGame(111); const curTime = cur.time;
    const incoming = gameWithFactory(); const env = makeEnvelope(incoming);
    const ok = await svc.installEnvelope(env, cur, { yaw: 0, pitch: 0.4, dist: 500 });
    expect(ok).toBe(true);
    const bak = JSON.parse(a.data[BACKUP_KEY]);
    expect(bak.game.seed).toBe(111); expect(bak.game.time).toBeCloseTo(curTime);
    const out = await new SaveService(a).load();
    expect(out.source).toBe('main'); expect(out.state?.seed).toBe(777);
  });
  it('reports write failures without marking dirty=false', async () => {
    const a = new MemAdapter(); const svc = new SaveService(a);
    const s = newGame(); a.failNext = true;
    const ok = await svc.saveNow(s);
    expect(ok).toBe(false); expect(svc.lastError).toMatch(/Quota/);
    const ok2 = await svc.saveNow(s);
    expect(ok2).toBe(true); expect(svc.lastError).toBeNull();
  });
  it('resetAll clears both slots', async () => {
    const a = new MemAdapter(); const svc = new SaveService(a);
    await svc.saveNow(newGame()); await svc.saveNow(newGame());
    await svc.resetAll();
    expect(a.data[SAVE_KEY]).toBeUndefined(); expect(a.data[BACKUP_KEY]).toBeUndefined();
    expect((await svc.load()).source).toBe('new');
  });
  it('does not rotate a corrupt main save into the backup slot', async () => {
    const a = new MemAdapter(); const svc = new SaveService(a);
    const s = newGame(5);
    await svc.saveNow(s); s.time += 50; await svc.saveNow(s); // backup = first valid
    const goodBackup = a.data[BACKUP_KEY];
    a.data[SAVE_KEY] = '{broken';
    const out = await new SaveService(a).load();
    expect(out.source).toBe('backup');
    // user explicitly saves after recovery: backup must remain valid (not overwritten by corrupt text)
    await svc.saveNow(out.state!);
    expect(parseEnvelope(a.data[BACKUP_KEY]).ok).toBe(true);
    expect(parseEnvelope(a.data[SAVE_KEY]).ok).toBe(true);
  });
  it('suspends autosave after corruption until the user saves', async () => {
    const a = new MemAdapter(); const svc = new SaveService(a);
    const s = newGame(5);
    await svc.saveNow(s); await svc.saveNow(s);
    a.data[SAVE_KEY] = 'not json';
    const svc2 = new SaveService(a); const out = await svc2.load();
    expect(out.suspended).toBe(true); svc2.suspended = true;
    svc2.markDirty(); svc2.lastSaveAt = Date.now() - 60000;
    await svc2.maybeAutosave(newGame(5), { yaw: 0, pitch: 0.3, dist: 400 });
    expect(a.data[SAVE_KEY]).toBe('not json');
    expect(await svc2.saveNow(newGame(5))).toBe(true);
    expect(parseEnvelope(a.data[SAVE_KEY]).ok).toBe(true);
  });
  it('an import is not overwritten by a queued autosave', async () => {
    const a = new MemAdapter(); const svc = new SaveService(a);
    const s = newGame(1);
    const p = svc.saveNow(s, { yaw: 0, pitch: 0.3, dist: 400 });
    const env = { ...JSON.parse(JSON.stringify(makeEnvelope(gameWithFactory()))), savedAt: '2026-05-05T00:00:00.000Z' };
    const p2 = svc.installEnvelope(env as any, s, { yaw: 0, pitch: 0.3, dist: 400 });
    await Promise.all([p, p2]);
    const out = await new SaveService(a).load();
    expect(out.source).toBe('main'); expect(out.state?.seed).toBe(777);
  });
  it('rejects malformed belt / machine tiles in imported saves', () => {
    const env = makeEnvelope(gameWithFactory());
    const bad1 = JSON.parse(JSON.stringify(env)); bad1.game.tiles['19,20'] = { type: 'belt', x: 19, y: 20, dir: 1 };
    expect(validateEnvelope(bad1).ok).toBe(false);
    const bad2 = JSON.parse(JSON.stringify(env)); bad2.game.tiles['18,20'].progress = 1e9;
    expect(validateEnvelope(bad2).ok).toBe(false);
    const bad3 = JSON.parse(JSON.stringify(env)); bad3.game.tiles['18,20'].recipe = 123;
    expect(validateEnvelope(bad3).ok).toBe(false);
    const bad4 = JSON.parse(JSON.stringify(env)); bad4.game.tiles['19,20'].dir = 9;
    expect(validateEnvelope(bad4).ok).toBe(false);
  });
});
