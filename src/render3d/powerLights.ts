import {glassGeometry,researchGlass,researchAlloy,researchLight,researchAura,matrixTint,auraGeometry} from './researchLight';
import {floorAt} from '../game/labs';
import * as THREE from 'three';
import {isPole, type GridReport, type PowerStats} from '../game/powerGrid';
import type {GameState,Tile} from '../game/types';

// Empty networks may be 100% efficient with zero generation. Buildings without
// a circuit entry (passive storage, etc.) keep their original luminous trim.
export const unpowered = (r?: PowerStats) => !!r && r.supply <= 0;
export const inactiveProducer = (t:Tile) => 'recipe' in t && !['miner','well','pump'].includes(t.type) && !t.working;

type LampGroup = {mesh: THREE.InstancedMesh; tiles: Tile[]};
const mastTips: Partial<Record<Tile['type'],number>> = {pole:18.48, pylon:32.48, spaceRelay:40.1};

export class PowerLights {
  private clock = {value:0};
  readonly glazing=glassGeometry();
  readonly glass=researchGlass(this.clock);
  readonly casing=researchAlloy(this.clock);
  readonly core=researchLight(this.clock);
  readonly aura=researchAura(this.clock);
  readonly field=auraGeometry();
  private tint=new THREE.Color();
  private groups: LampGroup[] = [];
  private next = 0;
  private lastNetwork?: GridReport['byTile'];
  // instanceColor stores outage flag, mast flag and a stable phase, respectively.
  // Replacing the actual vertex colour keeps even blue-only lamps bright red.
  readonly material = new THREE.ShaderMaterial({
    vertexColors:true, toneMapped:false, uniforms:{clock:this.clock},
    vertexShader:`
      uniform float clock;
      varying vec3 lamp;
      void main() {
        lamp = color * 0.62;
        if (instanceColor.x > 0.5) {
          float warning = 0.5 + 0.5 * sin(clock * 4.2);
          lamp = vec3(1.0, 0.012, 0.008) * (0.63 + 1.75 * warning * warning);
        } else if (instanceColor.y > 0.5) {
          float wave = 0.5 + 0.5 * cos(position.y * 0.51 - clock * 2.8 + instanceColor.z);
          lamp *= 0.84 + 1.7 * wave * wave;
        }
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader:`
      varying vec3 lamp;
      void main() {
        gl_FragColor = vec4(lamp, 1.);
        #include <colorspace_fragment>
      }
    `
  });

  // One camera-facing corona batch for all mast types. No point lights or bloom pass.
  private haloMaterial = new THREE.ShaderMaterial({
    uniforms:{clock:this.clock},transparent:true,depthWrite:false,toneMapped:false,
    blending:THREE.AdditiveBlending,
    vertexShader:`
      uniform float clock;
      varying vec2 radial;
      varying vec3 tint;
      void main() {
        vec4 p = modelViewMatrix * instanceMatrix[3];
        float red = instanceColor.x;
        float pulse = 0.5 + 0.5 * sin(mix(clock*2.8+instanceColor.z, clock*4.2, red));
        radial = uv * 2. - 1.;
        tint = mix(vec3(.06,.65,1.), vec3(1.,.012,.006), red) * (0.55 + 0.45*pulse);
        p.xy += position.xy * (6.5 + 2.0 * pulse);
        gl_Position = projectionMatrix * p;
      }
    `,
    fragmentShader:`
      varying vec2 radial;
      varying vec3 tint;
      void main() {
        float soft = max(0.,1.-length(radial));
        gl_FragColor = vec4(tint,soft*soft*.55);
        #include <colorspace_fragment>
      }
    `
  });
  private plane = new THREE.PlaneGeometry();
  private halos?: THREE.InstancedMesh;

  reset() {
    this.groups.length = 0;
    this.lastNetwork = undefined;
    this.halos?.removeFromParent();
    this.halos?.dispose();
    this.halos = undefined;
  }

  bind(mesh: THREE.InstancedMesh, locations: {x:number;y:number;storey?:number}[], state: GameState) {
    const tiles = locations.map(p => floorAt(state.tiles[p.x+','+p.y],p.storey)!);
    const flags = new THREE.Color();
    tiles.forEach((t,i) => mesh.setColorAt(i, flags.setRGB(0, Number(isPole(t.type)), (t.x*.7+t.y*.3)%6.28)));
    mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.groups.push({mesh,tiles});
  }

  mountHalos(scene: THREE.Scene) {
    const masts = this.groups.filter(g=>isPole(g.tiles[0].type));
    const count = masts.reduce((n,g)=>n+g.tiles.length,0);
    if (!count) return;
    const halos = this.halos = new THREE.InstancedMesh(this.plane,this.haloMaterial,count);
    const pose = new THREE.Matrix4(), point = new THREE.Vector3(), flags = new THREE.Color();
    const tiles: Tile[] = [];
    for (const group of masts) group.tiles.forEach((t,i)=>{
      group.mesh.getMatrixAt(i,pose);
      point.set(0,mastTips[t.type]!,0).applyMatrix4(pose);
      halos.setMatrixAt(tiles.length,pose.makeTranslation(point));
      group.mesh.getColorAt(i,flags);
      halos.setColorAt(tiles.length,flags);
      tiles.push(t);
    });
    this.groups.push({mesh:halos,tiles});
    scene.add(halos);
    return halos;
  }

  update(grid: GridReport, time: number, remapped=false) {
    this.clock.value = time;
    if (!remapped && this.lastNetwork === grid.byTile && time < this.next) return false;
    this.lastNetwork = grid.byTile;
    this.next = time + .12;
    for (const {mesh,tiles} of this.groups) {
      const flags = mesh.instanceColor!;
      let dirty = false;
      for (let i=0;i<mesh.count;i++) {
        const t=tiles[mesh.userData.sources?.[i]??i];
        const dark = Number(unpowered(grid.byTile.get(t))||inactiveProducer(t));
        if (t.type==='lab') {
          const {r,g,b}=matrixTint(t,!!dark,this.tint);
          if(remapped || flags.getX(i)!==Math.fround(r) || flags.getY(i)!==Math.fround(g) || flags.getZ(i)!==Math.fround(b)){
            flags.setXYZ(i,r,g,b);
            dirty=true;
          }
        } else if (remapped || flags.getX(i) !== dark) {
          flags.setXYZ(i,dark,Number(isPole(t.type)),(t.x*.7+t.y*.3)%6.28);
          dirty = true;
        }
      }
      if (dirty) flags.needsUpdate = true;
    }
    return true;
  }
}
