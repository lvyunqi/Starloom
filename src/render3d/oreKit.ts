import * as THREE from 'three';

export type OreId = import('../game/deposits').Resource;

export interface OreKit {
  /** One flat-shaded, vertex-coloured mesh per mineral. */
  bodies: Record<OreId, THREE.BufferGeometry>;
  /** Linear colours for an unlit, non-tone-mapped material. */
  glows: Record<OreId, THREE.BufferGeometry>;
}

type V3 = [number, number, number];
type Outline = [number, number][];
type Tint = number | THREE.Color;
const { Vector3 } = THREE;

// Write directly to a single triangle list so neighbouring faces can have
// different colours and hard normals, even along a very narrow bevel.
class Facets {
  private positions: number[] = [];
  private colors: number[] = [];
  private tint = new THREE.Color();

  triangle(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color: Tint, gain = 1) {
    this.positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    const { r, g, b: blue } = this.tint.set(color).multiplyScalar(gain);
    for (let i = 0; i < 3; i++) this.colors.push(r, g, blue);
  }

  // Outlines run counterclockwise as seen from +Y.
  cap(ring: THREE.Vector3[], color: Tint) {
    for (let i = 2; i < ring.length; i++) this.triangle(ring[0], ring[i - 1], ring[i], color);
  }

  band(low: THREE.Vector3[], high: THREE.Vector3[], color: Tint, gain = 1) {
    for (let i = 0; i < low.length; i++) {
      const j = (i + 1) % low.length;
      this.triangle(low[i], low[j], high[j], color, gain);
      this.triangle(low[i], high[j], high[i], color, gain);
    }
  }

  solid(geometry: THREE.BufferGeometry, center: V3, scale: V3, rotation: V3, color: Tint) {
    const transform = new THREE.Matrix4().compose(new Vector3(...center),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)), new Vector3(...scale));
    const p = geometry.getAttribute('position');
    const index = geometry.index;
    const vertex = (v: THREE.Vector3, i: number) =>
      v.fromBufferAttribute(p, index ? index.getX(i) : i).applyMatrix4(transform);
    const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = new Vector3();
    for (let i = 0; i < (index?.count ?? p.count); i += 3) {
      vertex(a, i);
      vertex(b, i + 1);
      vertex(c, i + 2);
      THREE.Triangle.getNormal(a, b, c, n);
      this.triangle(a, b, c, color, 0.8 + 0.2 * n.y + 0.12 * n.x);
    }
  }

  // Seat small crystals in the actual exposed surface, including sloping faces.
  surface(x: number, z: number): V3 {
    const ray = new THREE.Ray(new Vector3(x, 10, z), new Vector3(0, -1, 0));
    const a = new Vector3(), b = new Vector3(), c = new Vector3(), hit = new Vector3();
    let y = 0;
    for (let i = 0; i < this.positions.length; i += 9) {
      a.fromArray(this.positions, i);
      b.fromArray(this.positions, i + 3);
      c.fromArray(this.positions, i + 6);
      if (ray.intersectTriangle(a, b, c, true, hit)) y = Math.max(y, hit.y);
    }
    return [x, y, z];
  }

  finish() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

class Deposit {
  readonly body = new Facets();
  readonly glow = new Facets();
  private seed: number;

  constructor(seed: number, host: number) {
    this.seed = seed;
    // The equatorial half-step is ~8.52. Each shelf crosses one tile edge
    // and sinks just below the curved ground at the outer lip.
    const shelves: Outline[] = [
      [[8.9, 5.1], [8.7, -3.8], [5.5, -7.5], [-1.8, -3], [-2.6, 1.3], [7.9, 7.2]],
      [[4.2, -8.7], [-6.6, -8.9], [-8.2, -6.7], [-4.4, 0.2], [1.8, 1.4], [7.1, -5.5]],
      [[1.4, 2.1], [-1.2, -3.6], [-6.3, -6.7], [-8.9, -5.3], [-8.7, 4.8], [-5.7, 7.6]],
      [[8.5, 7.9], [4.2, -0.9], [-2.6, -1], [-7.3, 5.5], [-4.7, 8.9], [6.6, 8.7]],
    ];
    for (const outline of shelves) {
      const foot = outline.map(([x, z]) => new Vector3(x, -0.36, z));
      const edge = foot.map(p => new Vector3(p.x, 0.14 + this.jitter(0.12), p.z));
      const top = edge.map(p => new Vector3(p.x * 0.84, 0.64 + this.jitter(0.24), p.z * 0.84));
      this.body.band(foot, edge, host, 0.65);
      this.body.band(edge, top, host, 0.88);
      this.body.cap(top, host);
      this.body.cap(foot.reverse(), host);
    }
  }

  // Local stream per mineral, independent of the game and build order.
  jitter(amount: number) {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return (this.seed / 0x80000000 - 1) * amount;
  }

  // Fracture a rock into a dark foot, a broken shoulder and a slanted cut.
  crag(x: number, z: number, radii: V3, yaw: number, slope: number,
       [base, side, top, edge]: [number, number, number, number]) {
    const [rx, h, rz] = radii;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const foot = [], shoulder = [], lip = [], crown = [];
    for (let i = 0; i < 6; i++) {
      const angle = -i * Math.PI / 3 + this.jitter(0.26);
      const u = Math.cos(angle), v = Math.sin(angle);
      const point = (size: number, y: number, lean = 0) => {
        const a = rx * (u * size + lean), b = rz * v * size;
        return new Vector3(x + c * a - s * b, y, z + s * a + c * b);
      };
      foot.push(point(0.88, -0.13));
      shoulder.push(point(1 + this.jitter(0.11), h * (0.37 + this.jitter(0.13))));
      const height = h * (0.84 + slope * u);
      const bevel = 0.08 + 0.04 * v;
      lip.push(point(0.54 + bevel, height - bevel * h, 0.13));
      crown.push(point(0.54, height, 0.13));
    }
    this.body.cap(foot.slice().reverse(), base);
    this.body.band(foot, shoulder, base);
    this.body.band(shoulder, lip, side);
    this.body.band(lip, crown, edge, 1.08);
    this.body.cap(crown, top);
  }

  private readonly fragment = new THREE.IcosahedronGeometry();

  chip(x: number, z: number, size: number, color: number) {
    this.body.solid(this.fragment, [x, size * 0.56, z],
      [size, size * 0.69, size * 0.8], [this.jitter(0.3), this.jitter(3), this.jitter(0.23)], color);
  }

  // Broken chips trail off the four shelves into neighbouring deposits.
  rubble(dark: number, mid: number, light: number) {
    for (const [x, z] of [[-7.32, 0.58], [7.35, 0.1], [-3.7, 7.29], [-3.25, -7.38],
                          [5.84, 5.92], [-5.98, -5.79], [2.84, -6.75], [-6.02, 5.08]]) {
      const size = 1.32 + this.jitter(0.26);
      const angle = this.jitter(Math.PI);
      const dx = Math.cos(angle) * 0.82, dz = Math.sin(angle) * 0.82;
      this.chip(x, z, size, this.jitter(1) > 0 ? dark : mid);
      this.chip(x + dx, z + dz, 0.85, light);
    }
  }

  shard(x: number, z: number, radii: V3, color: THREE.Color, yaw: number) {
    this.glow.solid(new THREE.OctahedronGeometry(), this.body.surface(x, z), radii,
      [this.jitter(0.38), yaw, this.jitter(0.42)], color);
  }
}

function iron() {
  const d = new Deposit(0xfe26, 0x3a4656);
  const steel = 0x8ea3bd, blue = 0x6b809b, silver = 0xaebfd4;
  // Parallel fractures rise towards the centre, with a shorter reverse fault.
  const ridge = (x: number, z: number, size: V3, yaw: number, face: number) =>
    d.crag(x, z, size, yaw, 0.22, [0x475771, face, steel, 0xcbddeb]);
  ridge(-2.1, -1.4, [3.45, 5.0, 2.4], -0.78, blue);
  ridge(-4.7, 1.1, [2.65, 3.25, 1.65], -0.96, steel);
  ridge(1.1, 1.5, [3.9, 4.1, 2.35], 2.22, blue);
  ridge(3.7, -3.4, [3.3, 3.2, 2.05], -0.6, steel);
  ridge(-1.9, 4.5, [3.0, 2.45, 1.7], 2.4, blue);
  ridge(5.8, 1.1, [2.4, 2.1, 1.4], -1.1, blue);
  d.chip(-1.2, -5.3, 2.1, blue);
  d.chip(-5.6, -3.4, 1.95, steel);
  d.chip(-6.5, -1.8, 1.2, silver);
  d.chip(2.7, 5.1, 2.2, blue);
  d.chip(4.1, 5.8, 1.25, steel);
  d.chip(-0.9, 6.85, 1.35, silver);
  d.chip(6.95, -2.2, 1.6, steel);
  d.chip(6.88, 6.03, 1.88, blue);
  d.rubble(0x526580, blue, silver);

  const cube = new THREE.BoxGeometry();
  d.body.solid(cube, [-1.85, 2.6, 1.12], [2.2, 2.6, 2.1], [0.38, 0.68, -0.28], silver);
  d.body.solid(cube, [-3.2, 1.8, 2.25], [1.35, 1.5, 1.45], [0.42, 0.74, -0.34], steel);
  d.body.solid(cube, [1.2, 2.3, -3.55], [2.1, 2.25, 2.2], [-0.36, -0.3, 0.48], silver);
  d.body.solid(cube, [4.25, 1.45, 2.55], [1.6, 1.9, 1.75], [-0.23, 0.42, -0.58], steel);
  const ice = new THREE.Color(0.6, 1.1, 1.5);
  for (const [x, z, size] of [[-2.4, 1.55, 0.8], [-2.95, 1.12, 0.46], [1.85, -3.8, 0.71], [4.4, 3.05, 0.55]]) {
    d.glow.solid(cube, d.body.surface(x, z), [size, size, size], [0.42, 0.6 + d.jitter(0.6), -0.48], ice);
  }
  return d;
}

function copper() {
  const d = new Deposit(0x291d, 0x3d4a46);
  const copper = 0xd9783a, gold = 0xf09a52, oxide = 0xb85b2e, teal = 0x3fa38a;
  const host: [number, number, number, number] = [0x303d3b, 0x465952, 0x587367, 0x65877a];
  d.crag(-2.6, 1.3, [4.35, 2.8, 3.35], 0.7, 0.16, host);
  d.crag(2.9, -2.5, [4.4, 2.6, 3.3], -0.42, 0.17, host);
  d.crag(2.8, 3.6, [3.15, 1.85, 2.6], 0.4, 0.13, host);
  d.crag(-3.7, -4.3, [2.8, 1.75, 2.1], -0.35, 0.14, host);

  // Offset, intergrown nodules, with verdigris left in the pockets between them.
  const nugget = new THREE.DodecahedronGeometry();
  const lump = (x: number, y: number, z: number, size: number, color: number) =>
    d.body.solid(nugget, [x, y, z], [size, size * 0.83, size * 0.91],
      [d.jitter(0.6), d.jitter(3), d.jitter(0.65)], color);
  lump(-2.3, 2.45, 1.4, 2.55, copper);
  lump(-1.65, 3.92, 0.65, 1.56, gold);
  lump(-4.42, 1.73, 2.13, 1.72, oxide);
  lump(-2.78, 2.1, 3.38, 1.54, gold);
  lump(-0.1, 1.55, 1.72, 1.35, copper);
  lump(2.46, 2.3, -2.2, 2.41, oxide);
  lump(3.24, 3.4, -2.7, 1.52, copper);
  lump(3.9, 2.2, -0.91, 1.37, gold);
  lump(1.06, 2.36, -1.17, 1.48, gold);
  lump(4.65, 1.08, -4.84, 1.72, copper);
  lump(2.9, 1.73, 3.83, 1.65, copper);
  lump(1.72, 1.52, 4.42, 1.05, gold);
  lump(-3.3, 1.48, -4.35, 1.72, copper);
  lump(-4.6, 1.22, -3.76, 0.95, gold);
  d.chip(-5.35, -0.46, 1.66, teal);
  d.chip(-0.43, -3.41, 1.38, teal);
  d.chip(4.47, 2.93, 1.56, teal);
  d.chip(6.6, -1.5, 1.55, oxide);
  d.chip(-6.6, 3.2, 1.42, copper);
  d.chip(-1, 5.8, 1.42, oxide);
  d.chip(0.32, 6.51, 0.94, gold);
  d.chip(0.83, -6.08, 1.66, copper);
  d.chip(6.47, 5.68, 1.93, copper);
  d.chip(3.6, 6.85, 1.35, gold);
  d.rubble(0x566b5e, oxide, copper);
  const amber = new THREE.Color(1.5, 0.75, 0.3);
  d.shard(-2.6, 2.8, [0.64, 1.18, 0.52], amber, 0.7);
  d.shard(-3.25, 2.9, [0.37, 0.72, 0.35], amber, -0.5);
  d.shard(3.05, -1.36, [0.53, 1.08, 0.54], amber, -0.12);
  d.shard(-3.6, -4.2, [0.43, 0.7, 0.39], amber, 0.4);
  return d;
}

function coal() {
  const d = new Deposit(0xc06, 0x191f2a);
  const jet = 0x171c24, coal = 0x262e3a, ash = 0x343d4b, sheen = 0x4a5668;
  const lump = (x: number, z: number, size: V3, yaw: number, edge: number) =>
    d.crag(x, z, size, yaw, 0.11, [jet, coal, ash, edge]);
  lump(-2.4, 0.45, [3.85, 4.05, 3.1], 0.38, sheen);
  lump(0.55, -3.15, [3.45, 3.12, 2.54], -0.82, ash);
  lump(3.8, 0.3, [3.35, 3.57, 2.6], 1.13, sheen);
  lump(1.4, 3.83, [3.58, 2.9, 2.24], 0.28, ash);
  lump(-4.8, -3.75, [2.35, 2.23, 1.94], -0.4, sheen);
  lump(-3.6, 4.64, [2.65, 1.94, 1.7], 2.6, coal);
  d.chip(0.6, 0.9, 2.5, jet);
  d.chip(4.8, -3.63, 2.35, ash);
  d.chip(5.4, -5.26, 1.24, coal);
  d.chip(5.74, 3.96, 2.0, coal);
  d.chip(4.3, 5.33, 1.2, ash);
  d.chip(-6.38, 2.1, 2.06, ash);
  d.chip(-6.98, -0.68, 1.62, coal);
  d.chip(-2.23, -5.68, 1.76, coal);
  d.chip(0.2, -6.87, 1.31, ash);
  d.chip(-0.38, 6.43, 1.54, coal);
  d.chip(6.76, 6.1, 1.74, ash);
  d.rubble(coal, ash, sheen);
  const spark = new THREE.Color(0.35, 0.8, 1.25);
  d.shard(-2.55, 0.94, [1.29, 0.23, 0.17], spark, -0.64);
  d.shard(-1.68, 1.44, [0.25, 0.51, 0.26], spark, 0.25);
  d.shard(3.86, -0.03, [0.87, 0.28, 0.2], spark, 0.8);
  return d;
}

function stone() {
  const d = new Deposit(0x51ab, 0x5f584c);
  const sand = 0xb8b0a0, taupe = 0x9b917f, chalk = 0xd0c8b6;
  // Broken corners line up across bedding planes. Each successive course
  // steps back from a narrow dark undercut and ends in a pale chipped rim.
  const stack = (x: number, z: number, rx: number, rz: number, yaw: number, heights: number[]) => {
    const corners: Outline = [[1, 0.42], [0.85, -0.88], [-0.36, -1], [-1, -0.55],
      [-0.93, 0.68], [-0.6, 1], [0.58, 0.91]];
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const outline = corners.map(([u, v]) => {
      const a = rx * (u + d.jitter(0.08)), b = rz * (v + d.jitter(0.08));
      return new Vector3(c * a - s * b, 0, s * a + c * b);
    });
    const ring = (scale: number, y: number) =>
      outline.map(p => new Vector3(x + p.x * scale, y, z + p.z * scale));
    let floor = -0.12;
    heights.forEach((height, i) => {
      const scale = 1 - 0.12 * i;
      const foot = ring(scale - 0.09, floor);
      const ledge = ring(scale, floor + 0.28);
      const rim = ring(scale - 0.02, height - 0.23);
      const top = ring(scale - 0.14, height);
      d.body.cap(foot.slice().reverse(), 0x5f584c);
      d.body.band(foot, ledge, 0x5f584c);
      d.body.band(ledge, rim, i % 2 ? sand : taupe);
      d.body.band(rim, top, chalk);
      d.body.cap(top, i % 2 ? chalk : sand);
      x += d.jitter(0.3);
      z += d.jitter(0.25);
      floor = height - 0.06;
    });
  };
  stack(-1.8, -1.35, 3.53, 2.9, -0.36, [2.35, 3.61, 5.98]);
  stack(3.56, -2.37, 2.42, 3.23, -0.17, [2.39, 4.16]);
  stack(-3.73, 3.24, 2.67, 2.07, -0.48, [1.32, 3.28]);
  stack(1.55, 3.43, 2.82, 2.31, 0.32, [1.65, 2.61]);
  stack(-5.92, -2.46, 1.57, 2.36, 0.2, [1.86]);
  stack(6.22, 1.98, 1.52, 2.24, 0.51, [1.41]);
  d.chip(-2.42, -5.73, 1.95, taupe);
  d.chip(0.5, -5.52, 1.58, sand);
  d.chip(-6.75, 1.54, 1.51, sand);
  d.chip(-2.4, 6.28, 1.2, chalk);
  d.chip(4.89, 4.81, 1.7, taupe);
  d.chip(6.42, 6.14, 1.85, sand);
  d.chip(1.8, 6.92, 1.42, taupe);
  d.rubble(0x7c7466, taupe, sand);
  const quartz = new THREE.Color(0.9, 0.9, 0.85);
  d.shard(-3.29, 2.65, [0.46, 0.88, 0.4], quartz, 0.2);
  d.shard(-3.85, 2.83, [0.29, 0.53, 0.27], quartz, -0.51);
  return d;
}

let cache: OreKit | undefined;

export function getOreKit(): OreKit {
  if (cache) return cache;
  const fe = iron(), cu = copper(), carbon = coal(), rock = stone();
  const ti=new Deposit(118,0x554876);
  for(let i=0;i<7;i++) {
    const x=Math.sin(i*5)*4,z=Math.cos(i*5)*4;
    ti.crag(x,z,[2,4+i*.48,1.8],i,.32,[0x443860,0x8978a7,0xd5cefc,0xb699ff]);
    ti.shard(x,z,[.56,1,.56],new THREE.Color(.88,.67,1.4),i);
  }
  function well(water:boolean) {
    const d=new Deposit(98,water?0x305859:0x262536);
    d.body.solid(new THREE.CylinderGeometry(1,1,.24,24),[0,.9,0],[6,1,6],[0,0,0],water?0x267c9d:0x191225);
    d.glow.solid(new THREE.TorusGeometry(4,.17,5,24),[0,1.06,0],[1,1,1],[Math.PI/2,0,0],water?0x74f3ff:0xb78de9);
    d.glow.solid(new THREE.OctahedronGeometry(),[0,2.9,0],[1,1.7,1],[0,0,0],water?0x55e6ff:0x9454bd);
    return d;
  }
  const oil=well(false),water=well(true);
  cache = {
    bodies: {
      water:water.body.finish(), oil:oil.body.finish(),titanium_ore:ti.body.finish(),
      iron_ore: fe.body.finish(), copper_ore: cu.body.finish(),
      coal: carbon.body.finish(), stone: rock.body.finish(),
    },
    glows: {
      water:water.glow.finish(), oil:oil.glow.finish(),titanium_ore:ti.glow.finish(),
      iron_ore: fe.glow.finish(), copper_ore: cu.glow.finish(),
      coal: carbon.glow.finish(), stone: rock.glow.finish(),
    },
  };
  return cache;
}
