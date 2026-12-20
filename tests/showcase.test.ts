import { describe, it, expect } from 'vitest';
import {
  DEFAULT_CONFIG, SHOWCASE_ASSET_IDS, SHOWCASE_BUILDING_IDS, SHOWCASE_ORE_IDS, SHOWCASE_VERSION, ShowcaseConfigError,
  assetGroup, cloneConfig, expandAssetToken, normalizeAsset, normalizeCamera, normalizeConfig, orbitEye, parseShowcaseQuery,
} from '../src/showcase/config';
import { getBuildingKit } from '../src/render3d/geoKit';
import { getOreKit } from '../src/render3d/oreKit';
import { machineScale } from '../src/render3d/scale';

describe('showcase asset registry', () => {
  it('lists every kit asset and nothing that has no geometry', () => {
    const kit = getBuildingKit();
    const ore = getOreKit();
    expect(SHOWCASE_BUILDING_IDS.length).toBeGreaterThan(0);
    // Upgraded smelter / assembler grades are extra bodies of the same building, not separate showcase ids.
    const baseBodies = Object.keys(kit.bodies).filter(k => !/^(smelter|assembler)_[23]$/.test(k));
    expect([...SHOWCASE_BUILDING_IDS].sort()).toEqual(baseBodies.sort());
    expect([...SHOWCASE_ORE_IDS].sort()).toEqual(Object.keys(ore.bodies).sort());
    for (const type of SHOWCASE_ASSET_IDS) {
      if (assetGroup(type) === 'building') {
        expect(kit.bodies[type].attributes.position.count).toBeGreaterThan(0);
        if (kit.lights[type]) expect(kit.lights[type].attributes.position.count).toBeGreaterThan(0);
      } else if (assetGroup(type) === 'ore') {
        expect(ore.bodies[type as keyof typeof ore.bodies].attributes.position.count).toBeGreaterThan(0);
      }
    }
    expect(SHOWCASE_BUILDING_IDS).toContain('pole');
    expect(SHOWCASE_BUILDING_IDS).toContain('pylon');
    expect(SHOWCASE_BUILDING_IDS).toContain('spaceRelay');
    for (const type of ['smelter', 'assembler'] as const) {
      for (const grade of [2, 3]) expect(kit.bodies[`${type}_${grade}`].attributes.position.count).toBeGreaterThan(100);
    }
    expect(new Set(SHOWCASE_ASSET_IDS).size).toBe(SHOWCASE_ASSET_IDS.length);
    expect(SHOWCASE_VERSION).toBe(1);
  });

  it('keeps the shared machine scale identical to the planet stage rules', () => {
    expect(machineScale('assembler')).toBe(2);
    expect(machineScale('lab')).toBe(2);
    expect(machineScale('miner')).toBe(1.15);
    expect(machineScale('wind')).toBe(1);
    expect(machineScale('solar')).toBe(1);
    expect(machineScale('pole')).toBe(1);
    expect(machineScale('pylon')).toBe(1);
    expect(machineScale('spaceRelay')).toBe(2);
    expect(machineScale('smelter')).toBe(2);
    expect(machineScale('storage')).toBe(2);
    expect(machineScale('fusionPlant')).toBe(2);
    expect(machineScale('relay')).toBe(2);
  });
});

describe('showcase config normalization', () => {
  it('starts from a deterministic default gallery with no animation clock running', () => {
    expect(DEFAULT_CONFIG.play).toBe(false);
    expect(DEFAULT_CONFIG.time).toBe(0);
    expect(DEFAULT_CONFIG.hud).toBe(false);
    expect(DEFAULT_CONFIG.assets.length).toBe(SHOWCASE_BUILDING_IDS.length);
    expect(DEFAULT_CONFIG.assets.every(a => Object.keys(a).length === 1)).toBe(true);
    expect(cloneConfig(DEFAULT_CONFIG)).toEqual(DEFAULT_CONFIG);
  });

  it('accepts shorthand strings and full asset specs', () => {
    expect(normalizeAsset('miner')).toEqual({ type: 'miner' });
    expect(normalizeAsset({ type: 'smelter', x: 1, z: -2, lift: 3.5, rotY: 45, scale: 0.5, tier: 3, phase: 1.2, pose: undefined }))
      .toEqual({ type: 'smelter', x: 1, z: -2, lift: 3.5, rotY: 45, scale: 0.5, tier: 3, phase: 1.2 });
    expect(normalizeAsset({ type: 'robot', pose: { speed: 1, throttle: 0.5, steer: -0.4, landing: 0.2 } }))
      .toEqual({ type: 'robot', pose: { speed: 1, throttle: 0.5, steer: -0.4, landing: 0.2 } });
    expect(normalizeAsset({ type: 'lab', tint: 'purple' })).toEqual({ type: 'lab', tint: 'purple' });
  });

  it('rejects unknown types, non-finite numbers and invalid ranges with clear messages', () => {
    expect(() => normalizeAsset('depot')).toThrow(ShowcaseConfigError);
    expect(() => normalizeAsset('depot')).toThrow(/unknown asset/);
    expect(() => normalizeAsset({ type: 'miner', x: NaN })).toThrow(/finite number/);
    expect(() => normalizeAsset({ type: 'miner', x: Infinity })).toThrow(/finite number/);
    expect(() => normalizeAsset({ type: 'miner', scale: 0 })).toThrow(/scale/);
    expect(() => normalizeAsset({ type: 'miner', scale: -1 })).toThrow(/scale/);
    expect(() => normalizeAsset({ type: 'miner', tier: 4 })).toThrow(/tier/);
    expect(() => normalizeAsset({ type: 'miner', tier: 1.5 })).toThrow(/tier/);
    expect(() => normalizeAsset({ type: 'lab', tint: 'orange' })).toThrow(/tint/);
    expect(() => normalizeAsset({ type: 'lab', tint: 3 })).toThrow(/tint/);
    expect(() => normalizeAsset(42)).toThrow(ShowcaseConfigError);
    expect(() => normalizeAsset(null)).toThrow(ShowcaseConfigError);
  });

  it('merges a partial patch over the current config without losing earlier fields', () => {
    const a = normalizeConfig({ assets: ['miner'], height: 12, camera: { yaw: 30, pitch: 20 } });
    const b = normalizeConfig({ height: 40, camera: { pitch: 45 } }, a);
    expect(b.height).toBe(40);
    expect(b.camera.yaw).toBe(30);
    expect(b.camera.pitch).toBe(45);
    expect(b.assets).toEqual([{ type: 'miner' }]);
    expect(a.height).toBe(12); // base untouched
    expect(normalizeConfig({}, a)).toEqual(a);
    expect(normalizeConfig(undefined, a)).toEqual(a);
  });

  it('validates camera, colour, booleans and pixel ratio', () => {
    expect(() => normalizeConfig({ camera: { pitch: 90 } })).toThrow(/pitch/);
    expect(() => normalizeConfig({ camera: { distance: 0 } })).toThrow(/distance/);
    expect(() => normalizeConfig({ camera: { fov: 3 } })).toThrow(/fov/);
    expect(() => normalizeConfig({ camera: { target: [1, 2] } })).toThrow(/3 numbers/);
    expect(() => normalizeConfig({ camera: { eye: [1, 'x', 3] } })).toThrow(/finite/);
    expect(() => normalizeConfig({ background: 'blue' })).toThrow(/#rrggbb/);
    expect(() => normalizeConfig({ bloom: 'maybe' })).toThrow(ShowcaseConfigError);
    expect(() => normalizeConfig({ gap: -1 })).toThrow(/gap/);
    expect(() => normalizeConfig({ pixelRatio: 0 })).toThrow(/pixelRatio/);
    expect(() => normalizeConfig({ assets: 'miner' })).toThrow(/array/);
    expect(normalizeCamera(undefined)).toEqual({});
    expect(normalizeConfig({ background: '#112233', bloom: 'false', hud: 1 })).toMatchObject({ background: '#112233', bloom: false, hud: true });
  });

  it('keeps orbit fields and an explicit eye mutually exclusive when patching camera', () => {
    const orbit = normalizeConfig({ camera: { yaw: 30, pitch: 20, distance: 100 } });
    const withEye = normalizeConfig({ camera: { eye: [0, 50, 80] } }, orbit);
    expect(withEye.camera).toEqual({ eye: [0, 50, 80] }); // stale orbit fields dropped
    const backToOrbit = normalizeConfig({ camera: { yaw: 10, pitch: 5, distance: 70 } }, withEye);
    expect(backToOrbit.camera).toEqual({ yaw: 10, pitch: 5, distance: 70 }); // stale eye dropped
    const targetOnly = normalizeConfig({ camera: { target: [1, 2, 3] } }, withEye);
    expect(targetOnly.camera).toEqual({ eye: [0, 50, 80], target: [1, 2, 3] });
    const mixed = normalizeConfig({ camera: { eye: [0, 50, 80], yaw: 30 } });
    expect(mixed.camera.eye).toEqual([0, 50, 80]); // eye wins over orbit fields in the same patch
    expect(mixed.camera.yaw).toBeUndefined();
  });

  it('expands shorthands', () => {
    expect(expandAssetToken('all')).toEqual([...SHOWCASE_ASSET_IDS]);
    expect(expandAssetToken('ores')).toEqual([...SHOWCASE_ORE_IDS]);
    expect(expandAssetToken('miner')).toEqual(['miner']);
  });
});

describe('showcase URL parameters', () => {
  it('parses a scene JSON blob and validates it through normalizeConfig', () => {
    const scene = { assets: [{ type: 'relay', lift: 20 }], height: 15, camera: { yaw: 0, pitch: 0, distance: 80 }, play: false };
    const parsed = parseShowcaseQuery('?scene=' + encodeURIComponent(JSON.stringify(scene)));
    expect(parsed).toEqual(scene);
    expect(normalizeConfig(parsed).assets[0].lift).toBe(20);
    expect(() => parseShowcaseQuery('?scene={broken')).toThrow(/not valid JSON/);
  });

  it('parses typed asset tokens with placements and lifts', () => {
    const q = parseShowcaseQuery('?asset=miner@10,-4&asset=relay@0,6,20&assets=wind,robot&height=12&yaw=45&pitch=18&distance=90&bloom=0&bg=%23112233');
    expect(q.assets).toEqual([
      { type: 'miner', x: 10, z: -4 }, { type: 'relay', x: 0, z: 6, lift: 20 }, { type: 'wind' }, { type: 'robot' },
    ]);
    expect(q.height).toBe(12);
    expect(q.camera).toEqual({ yaw: 45, pitch: 18, distance: 90 });
    expect(q.bloom).toBe(false);
    expect(q.background).toBe('#112233');
    const normalized = normalizeConfig(q);
    expect(normalized.assets.length).toBe(4);
    expect(normalized.camera.distance).toBe(90);
    expect(() => parseShowcaseQuery('?asset=miner@1')).toThrow(/Invalid placement/);
    expect(() => parseShowcaseQuery('?asset=miner@a,b')).toThrow(/asset "miner@a,b" x.*finite number/);
    expect(() => parseShowcaseQuery('?asset=nope')).not.toThrow(); // validated later by normalizeConfig
    expect(() => normalizeConfig(parseShowcaseQuery('?asset=nope'))).toThrow(/unknown asset/);
  });

  it('applies view presets and lets explicit angles override them', () => {
    expect(parseShowcaseQuery('?view=top').camera).toEqual({ yaw: 0, pitch: 88 });
    expect(parseShowcaseQuery('?view=front&pitch=30').camera).toEqual({ yaw: 0, pitch: 30 });
    expect(() => parseShowcaseQuery('?view=diagonal')).toThrow(/Unknown view/);
    expect(parseShowcaseQuery('?target=1,2,3&eye=4,5,6').camera).toEqual({ target: [1, 2, 3], eye: [4, 5, 6] });
    expect(parseShowcaseQuery('?dpr=1.5').pixelRatio).toBe(1.5);
    expect(parseShowcaseQuery('?hud=true&play=true&pedestal=false&grid=0')).toMatchObject({ hud: true, play: true, pedestal: false, grid: false });
  });
});

describe('orbit camera math', () => {
  it('places the eye on a sphere around the target', () => {
    const eye = orbitEye([1, 2, 3], 0, 0, 10);
    expect(eye[0]).toBeCloseTo(1); expect(eye[1]).toBeCloseTo(2); expect(eye[2]).toBeCloseTo(13);
    const iso = orbitEye([0, 0, 0], 35, 25, 100);
    expect(Math.hypot(iso[0], iso[1], iso[2])).toBeCloseTo(100);
    expect(iso[1]).toBeCloseTo(Math.sin(25 * Math.PI / 180) * 100);
    const top = orbitEye([0, 0, 0], 0, 88, 50);
    expect(top[1]).toBeCloseTo(Math.sin(88 * Math.PI / 180) * 50);
  });
});
