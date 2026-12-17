// The Starloom engineer robot: a chunky, friendly mech built from primitives with an animated walk cycle.
import * as THREE from 'three';

export interface RobotModel {
  group: THREE.Group;
  body: THREE.Group;
  legL: THREE.Group; legR: THREE.Group;
  armL: THREE.Group; armR: THREE.Group;
  head: THREE.Group;
  antenna: THREE.Mesh;
  glow: THREE.Sprite;
  /** jetpack exhaust flames (two cones + glow sprite); visible only in flight */
  jet: THREE.Group;
}

function mat(color: number, opts: { metal?: number; rough?: number; emissive?: number; emissiveIntensity?: number } = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color, metalness: opts.metal ?? 0.35, roughness: opts.rough ?? 0.42,
    emissive: opts.emissive ?? 0x000000, emissiveIntensity: opts.emissiveIntensity ?? 0,
    flatShading: false,
  });
}

function soften(g: THREE.BufferGeometry, color: number, opts?: Parameters<typeof mat>[1]): THREE.Mesh {
  g.computeVertexNormals();
  return new THREE.Mesh(g, mat(color, opts));
}

function sphereSprite(color: string): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, color); grad.addColorStop(0.35, color.replace('rgb', 'rgba').replace(')', ',0.5)')); grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** Build a robot facing +Z, standing on y=0. Height about 8.4 units. */
export function buildRobot(): RobotModel {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const white = 0xf1f4f7, cream = 0xe3e7ec, orange = 0xff8a3d, deep = 0x2a3648, steel = 0x91a2b6, teal = 0x2ec8d8;

  // ---------------- torso ----------------
  const hip = new THREE.Group(); hip.position.y = 3.35; body.add(hip);
  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.7, 1.15), mat(deep, { rough: 0.5 }));
  pelvis.position.y = -0.1; hip.add(pelvis);

  const torso = new THREE.Group(); torso.position.y = 0; hip.add(torso);
  const chest = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.15, 1.7, 12), mat(white, { rough: 0.35, metal: 0.25 }));
  chest.position.y = 0.85; chest.scale.z = 0.82; torso.add(chest);
  const belly = new THREE.Mesh(new THREE.CylinderGeometry(1.17, 1.0, 0.6, 12), mat(deep, { rough: 0.45 }));
  belly.position.y = -0.05; belly.scale.z = 0.82; torso.add(belly);
  // chest plate & glowing core
  const plate = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.85, 0.22), mat(orange, { rough: 0.4, metal: 0.3 }));
  plate.position.set(0, 1.0, 1.12); torso.add(plate);
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.14, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.45, 2.2, 2.6), toneMapped: false }));
  core.rotation.x = Math.PI / 2; core.position.set(0, 1.0, 1.24); torso.add(core);
  const coreRing = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.06, 8, 20), mat(deep));
  coreRing.position.set(0, 1.0, 1.24); torso.add(coreRing);
  // collar
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 0.95, 0.35, 12), mat(steel, { rough: 0.4 }));
  collar.position.y = 1.75; collar.scale.z = 0.85; torso.add(collar);
  // shoulder pauldrons
  for (const side of [-1, 1]) {
    const pad = new THREE.Mesh(new THREE.SphereGeometry(0.62, 12, 10), mat(orange, { rough: 0.35 }));
    pad.position.set(side * 1.55, 1.55, 0); pad.scale.set(1.05, 0.85, 1.15); torso.add(pad);
    const pad2 = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.56, 0.16, 12), mat(deep));
    pad2.position.set(side * 1.86, 1.55, 0); pad2.rotation.z = Math.PI / 2; torso.add(pad2);
  }

  // ---------------- backpack ----------------
  const pack = new THREE.Group(); pack.position.set(0, 1.1, -1.0); torso.add(pack);
  const packMain = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.7, 0.7), mat(cream, { rough: 0.5 }));
  pack.add(packMain);
  const packCap = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 1.35, 10), mat(teal, { rough: 0.3 }));
  packCap.rotation.z = Math.PI / 2; packCap.position.y = 0.65; pack.add(packCap);
  for (const side of [-1, 1]) {
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.95, 10), mat(orange, { rough: 0.3 }));
    tank.position.set(side * 0.45, -0.35, -0.5); pack.add(tank);
    const glow = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.9, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 1.6, 2.2), toneMapped: false }));
    glow.position.set(side * 0.45, -0.35, -0.5); pack.add(glow);
  }
  const packVent = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.18, 0.1), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.45, 1.4, 1.8), toneMapped: false }));
  packVent.position.set(0, -0.55, -0.4); pack.add(packVent);

  const shell=mat(0xffae45,{rough:.32,metal:.45});
  const glowStrip=new THREE.MeshBasicMaterial({color:0x7bfff1,toneMapped:false});
  for(const side of [-1,1]) {
    const fin=new THREE.Mesh(new THREE.BoxGeometry(.45,1.85,.82),shell);
    fin.position.set(side*1.14,.23,-.38); fin.rotation.z=-side*.31;pack.add(fin);
    const jetPod=new THREE.Mesh(new THREE.CylinderGeometry(.34,.45,.72,12),mat(deep));
    jetPod.position.set(side*1.03,-.72,-.4);pack.add(jetPod);
    const band=new THREE.Mesh(new THREE.CylinderGeometry(.43,.44,.12,12),glowStrip);
    band.position.set(side*1.03,-.96,-.4);pack.add(band);
    const cap=new THREE.Mesh(new THREE.BoxGeometry(1.35,.48,1.67),shell);
    cap.position.set(side*1.7,2,0);cap.rotation.z=-side*.21;torso.add(cap);
  }
  const spine=new THREE.Mesh(new THREE.BoxGeometry(.48,1.62,.26),mat(deep));
  spine.position.set(0,.1,-.68);pack.add(spine);
  for(let i=0;i<4;i++) {
    const bar=new THREE.Mesh(new THREE.BoxGeometry(.34,.12,.05),glowStrip);
    bar.position.set(0,.55-i*.29,-.84);pack.add(bar);
  }
  // ---------------- head ----------------
  const head = new THREE.Group(); head.position.y = 2.3; torso.add(head);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 0.35, 10), mat(deep)); neck.position.y = 0.1; head.add(neck);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.95, 18, 14), mat(white, { rough: 0.3, metal: 0.3 }));
  helmet.scale.set(1.12, 0.95, 1.0); helmet.position.y = 0.85; head.add(helmet);
  // visor: dark glass with a glowing cyan band
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.76, 16, 12, -0.95, 1.9, 0.95, 1.25), mat(0x101c2c, { rough: 0.15, metal: 0.6 }));
  visor.position.set(0, 0.86, 0.18); visor.scale.set(1.1, 0.92, 1.0); head.add(visor);
  const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.17, 0.1), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 2.2, 2.6), toneMapped: false }));
  eyeL.position.set(-0.32, 0.98, 0.9); eyeL.rotation.y = 0.35; head.add(eyeL);
  const shield=new THREE.Mesh(new THREE.BoxGeometry(1.57,.34,.29),mat(deep,{metal:.8,rough:.12}));
  shield.position.set(0,.95,.85);head.add(shield);
  const scan=new THREE.Mesh(new THREE.BoxGeometry(1.27,.09,.08),glowStrip);
  scan.position.set(0,.97,1.02);head.add(scan);
  const eyeR = eyeL.clone(); eyeR.position.x = 0.32; eyeR.rotation.y = -0.35; head.add(eyeR);
  // ear pods
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 12), mat(orange, { rough: 0.35 }));
    ear.rotation.z = Math.PI / 2; ear.position.set(side * 1.03, 0.85, 0); head.add(ear);
    const earLight = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.28, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 1.6, 2.0), toneMapped: false }));
    earLight.rotation.z = Math.PI / 2; earLight.position.set(side * 1.12, 0.85, 0); head.add(earLight);
  }
  // antenna
  const antenna = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 2.6, 3.0), toneMapped: false }));
  antenna.position.set(0.45, 2.05, -0.15); head.add(antenna);
  const antRod = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 0.9, 6), mat(steel));
  antRod.position.set(0.45, 1.62, -0.15); head.add(antRod);

  // ---------------- arms ----------------
  const makeArm = (side: number): THREE.Group => {
    const pivot = new THREE.Group(); pivot.position.set(side * 1.62, 1.55, 0); torso.add(pivot);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.28, 1.05, 10), mat(white, { rough: 0.4 }));
    upper.position.y = -0.62; pivot.add(upper);
    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8), mat(deep)); elbow.position.y = -1.2; pivot.add(elbow);
    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.36, 1.15, 10), mat(orange, { rough: 0.4 }));
    forearm.position.y = -1.82; pivot.add(forearm);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), mat(steel)); hand.position.y = -2.45; pivot.add(hand);
    pivot.rotation.x = -0.15;
    return pivot;
  };
  const armL = makeArm(-1), armR = makeArm(1);

  // ---------------- legs ----------------
  const makeLeg = (side: number): THREE.Group => {
    const pivot = new THREE.Group(); pivot.position.set(side * 0.55, 3.1, 0); body.add(pivot);
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.4, 1.3, 10), mat(white, { rough: 0.4 }));
    thigh.position.y = -0.65; pivot.add(thigh);
    const knee = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.5, 10), mat(deep));
    knee.rotation.z = Math.PI / 2; knee.position.y = -1.32; pivot.add(knee);
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.5, 1.3, 10), mat(cream, { rough: 0.45 }));
    shin.position.y = -1.95; pivot.add(shin);
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.5, 1.35), mat(deep, { rough: 0.5 }));
    boot.position.set(0, -2.72, 0.18); pivot.add(boot);
    const toe = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.28, 0.4), mat(orange, { rough: 0.4 }));
    toe.position.set(0, -2.76, 0.82); pivot.add(toe);
    return pivot;
  };
  const legL = makeLeg(-1), legR = makeLeg(1);

  // feet glow ring
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.7, 2.05, 28), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.9, 1.15), transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.08; group.add(ring);

  // soft glow sprite around body for readability
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: sphereSprite('rgb(120,220,255)'), color: 0x5fd8ff, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.scale.set(9, 11, 1); glow.position.y = 4.4; group.add(glow);

  // ---------------- jetpack thruster plumes (flight only) ----------------
  const jet = new THREE.Group();
  const makeFlame = (color: number, core: number) => {
    const outer = new THREE.Mesh(new THREE.ConeGeometry(0.34, 2.4, 10, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
    outer.rotation.x = Math.PI; outer.position.y = -1.2; outer.name = 'flameOuter';
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.17, 1.5, 8, 1, true), new THREE.MeshBasicMaterial({ color: core, toneMapped: false, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
    inner.rotation.x = Math.PI; inner.position.y = -0.75; inner.name = 'flameInner';
    const g = new THREE.Group(); g.add(outer); g.add(inner); return g;
  };
  const flameL = makeFlame(0x35b8ff, 0xd8f6ff); flameL.position.set(-0.55, 3.05, -1.08); jet.add(flameL);
  const flameR = makeFlame(0x35b8ff, 0xd8f6ff); flameR.position.set(0.55, 3.05, -1.08); jet.add(flameR);
  // small halo sprite for the jets
  const jetGlow = new THREE.Mesh(new THREE.SphereGeometry(0.62, 12, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 1.8, 2.4), toneMapped: false, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
  jetGlow.position.set(0, 2.9, -0.85); jetGlow.scale.set(1.3, 0.9, 1.1); jet.add(jetGlow);
  jet.visible = false; group.add(jet);

  group.traverse(o => { o.frustumCulled = false; });

  return { group, body, legL, legR, armL, armR, head, antenna, glow, jet };
}

/** Animate the walk cycle. speed01 in 0..1 (0 = idle), phase accumulates. */
export function poseRobot(r: RobotModel, phase: number, speed01: number, time: number, mode: 'ground' | 'fly' = 'ground'): void {
  if (mode === 'fly') {
    // hover / cruise pose: legs trail slightly back and bent, arms swept out like wings, gentle bobbing
    const sway = Math.sin(time * 3.1) * 0.05;
    r.legL.rotation.x = 0.32 + sway; r.legR.rotation.x = 0.22 - sway;
    r.legL.rotation.z = 0; r.legR.rotation.z = 0;
    r.armL.rotation.x = -0.25; r.armR.rotation.x = -0.25;
    r.armL.rotation.z = 0.62 + sway; r.armR.rotation.z = -0.62 - sway;
    r.body.position.y = 0.25 + Math.sin(time * 2.6) * 0.12;
    r.head.rotation.y = Math.sin(time * 0.9) * 0.16;
    r.head.rotation.x = -0.12 + Math.sin(time * 1.9) * 0.03;
    r.antenna.scale.setScalar(1 + Math.sin(time * 7) * 0.22);
    r.glow.material.opacity = 0.3;
    return;
  }
  const swing = Math.sin(phase) * 0.72 * speed01;
  const swing2 = Math.sin(phase + Math.PI) * 0.72 * speed01;
  r.legL.rotation.x = swing; r.legR.rotation.x = swing2;
  r.legL.rotation.z = 0; r.legR.rotation.z = 0;
  r.armL.rotation.x = -swing * 0.85 - 0.12; r.armR.rotation.x = -swing2 * 0.85 - 0.12;
  r.armL.rotation.z = 0.08; r.armR.rotation.z = -0.08;
  const bob = Math.abs(Math.sin(phase)) * 0.28 * speed01 + Math.sin(time * 2.1) * 0.06 * (1 - speed01);
  r.body.position.y = bob;
  r.head.rotation.y = Math.sin(time * 0.8) * 0.12 * (1 - speed01);
  r.head.rotation.x = -0.05 + Math.sin(time * 1.7) * 0.03;
  r.antenna.scale.setScalar(1 + Math.sin(time * 5) * 0.18);
  r.glow.material.opacity = 0.16 + Math.sin(time * 2.4) * 0.04;
}
