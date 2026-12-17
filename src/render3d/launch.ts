import * as T from 'three';
import type { Galaxy, StarType } from '../game/galaxy';
import { dysonBuild } from '../game/dyson';
import { SAIL_GOAL } from '../game/data';
import { collectors, corona, sky } from './launchShaders';

const colors: Record<StarType, number> = {
  yellow: 0xffc56a, blue_giant: 0x62caff, red: 0xff6c46, radio: 0x99ffed, black_hole: 0xc496ff,
};

const planeVertex = `
  varying vec2 pos;
  void main() {
    pos = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }
`;

// One draw call per orbit. The short bright clusters travel with their sails.
function particles(count: number, radius: number, spread: number) {
  const geometry = new T.BufferGeometry();
  const vertices: number[] = [], lights: number[] = [];
  const random = () => T.MathUtils.seededRandom();
  for (let i = 0; i < count; i++) {
    const a = random() * 2 * Math.PI;
    const cluster = Math.pow(Math.max(0, Math.cos(7*a)), 18);
    if (radius) {
      const r = radius + (random() - .5) * spread;
      const offset = (random() - .5) * spread * random();
      vertices.push(r*Math.cos(a), r*Math.sin(a), offset);
    } else {
      vertices.push(random() - .5, random() - .5, 0);
    }
    lights.push(random(), random(), radius ? cluster : 0);
  }
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('light', new T.Float32BufferAttribute(lights, 3));
  const material = new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    uniforms: { time: { value: 0 }, scale: { value: 1 }, orbit: { value: radius ? 1 : 0 } },
    vertexShader: `
      uniform float time, scale, orbit;
      attribute vec3 light;
      varying vec3 tint;
      void main() {
        vec4 p = modelViewMatrix * vec4(position,1.);
        float intensity = pow(light.x,5.);
        gl_PointSize = scale*(1.3+intensity*4.+light.z*3.);
        gl_Position = projectionMatrix * p;
        tint = mix(vec3(.38,.7,1.),vec3(1.,.68,.37),step(.18,light.y));
        tint *= (.36+intensity+light.z)*(.83+.17*sin(time*2.+light.y*70.));
        tint *= mix(.55,1.,orbit);
      }
    `,
    fragmentShader: `
      varying vec3 tint;
      void main() {
        vec2 v = gl_PointCoord-.5;
        gl_FragColor = vec4(tint,exp(-dot(v,v)*18.));
      }
    `,
  });
  return new T.Points(geometry, material);
}

function orbit(radius: number, spread: number, angle: number, tilt: number) {
  const track = new T.Group();
  track.rotation.set(tilt, 0, angle, 'ZXY');
  const sails = particles(4200, radius, spread);
  track.add(sails);
  const line = new T.EllipseCurve(0, 0, radius, radius, 0, Math.PI * 2, false, 0);
  const rail = new T.Line(new T.BufferGeometry().setFromPoints(line.getPoints(256)),
    new T.LineBasicMaterial({ color: 0xffc182, transparent: true, opacity:.52, depthWrite:false, toneMapped:false }));
  track.add(rail);
  return { track, sails, rail };
}

export class StellarScene {
  yaw = 0;
  pitch = 0;
  zoom = 1;
  private readonly frame = { value: 1 };
  private readonly panels = { value: 1 };
  private readonly scene = new T.Scene();
  private readonly camera = new T.OrthographicCamera(-1, 1, 1, -1, .1, 50000);
  private readonly time = { value: 0 };
  private readonly preview = { value: 0 };
  private readonly background = new T.Mesh(new T.PlaneGeometry(1, 1), new T.ShaderMaterial({
    uniforms: { time: this.time, preview: this.preview },
    vertexShader: `
      varying vec2 pos;
      uniform vec2 offset, extent;
      void main() {
        pos = position.xy * extent - offset;
        gl_Position = vec4(position.xy*2.,.999,1.);
      }
    `,
    fragmentShader: sky, depthWrite:false,
  }));
  private readonly stars = particles(3200,0,0);
  private readonly dyson = new T.Group();
  private readonly equator = orbit(2.02,.085,.36,1.45);
  private readonly polar = orbit(1.24,.019,1.99,1.23);
  private readonly shell = new T.Mesh(new T.SphereGeometry(1,128,64),new T.ShaderMaterial({
    transparent:true, side:T.DoubleSide, depthWrite:false,
    uniforms: { frame:this.frame, panels:this.panels },
    vertexShader:`
      varying vec2 vUv;
      varying vec3 normalView;
      void main() {
        vUv = uv;
        normalView = normalMatrix * normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }
    `, fragmentShader:collectors,
  }));
  private readonly map = new T.Group();
  private readonly systems = new T.Group();
  private readonly grid = new T.GridHelper(2.4, 24, 0x81dbf3, 0x477ba1);
  private galaxy?: Galaxy;
  private readonly reduced = matchMedia('(prefers-reduced-motion: reduce)');

  private readonly sun = new T.Mesh(new T.PlaneGeometry(7, 4), new T.ShaderMaterial({
    uniforms:{ time:this.time }, vertexShader:planeVertex, fragmentShader:corona,
    transparent:true, blending:T.AdditiveBlending, depthWrite:false,
  }));

  constructor() {
    this.camera.position.z = 20000;
    this.background.frustumCulled = false;
    this.background.material.uniforms.offset = { value:new T.Vector2() };
    this.background.material.uniforms.extent = { value:new T.Vector2() };
    this.stars.position.z = -10000;
    this.stars.renderOrder = -2;
    this.sun.renderOrder = 1;
    this.dyson.add(this.shell, this.equator.track, this.polar.track, this.sun);
    this.grid.material.transparent = true;
    this.grid.material.opacity = .26;
    this.grid.material.depthWrite = false;
    this.map.add(this.grid, this.systems);
    this.scene.add(this.background, this.stars, this.dyson, this.map);
  }

  private buildMap(galaxy: Galaxy) {
    this.galaxy = galaxy;
    this.disposeGroup(this.systems);
    this.systems.clear();
    const stems:T.Vector3[] = [];
    for (const system of galaxy.systems) {
      const { x,y,z } = system.position;
      const home = system.id === galaxy.homeSystemId;
      const hole = system.starType === 'black_hole';
      const point = new T.Mesh(new T.PlaneGeometry(1,1),new T.ShaderMaterial({
        transparent:true, depthWrite:false,
        uniforms: { tint:{ value:new T.Color(colors[system.starType]).convertLinearToSRGB() },
          hole:{ value:Number(hole) }, home:{ value:Number(home) } },
        vertexShader:`
          varying vec2 pos;
          void main() {
            pos = position.xy;
            vec4 center = modelViewMatrix*vec4(0.,0.,0.,1.);
            center.xy += pos * length(modelMatrix[0].xyz) * (1.+modelMatrix[3].z*.0006);
            gl_Position = projectionMatrix * center;
          }
        `,
        fragmentShader:`
          varying vec2 pos;
          uniform vec3 tint;
          uniform float home, hole;
          void main() {
            float d = length(pos);
            float halo = exp(-d*9.);
            float ring = (1.-smoothstep(.005,.02,abs(d-.24)))*home;
            float core = 1.-smoothstep(.054,.091,d);
            vec3 col = mix(tint,vec3(1.),core*.8+ring*.5);
            if (hole>.5) {
              core = 1.-smoothstep(.005,.03,abs(d-.09));
              if (d<.074) { gl_FragColor = vec4(0.,0.,0.,1.); return; }
            }
            gl_FragColor = vec4(col,clamp(halo*1.8+core+ring,0.,1.));
          }
        `,
      }));
      // Compress the distant black hole without changing the direction to it.
      point.position.set(x,y,z).multiplyScalar(hole ? .96/Math.hypot(x,y,z) : 1/1550);
      point.userData.size = home ? 1.65 : system.starType==='blue_giant' ? 1.3 : 1;
      stems.push(point.position, new T.Vector3(point.position.x,0,point.position.z));
      this.systems.add(point);
    }
    this.systems.add(new T.LineSegments(new T.BufferGeometry().setFromPoints(stems),
      new T.LineBasicMaterial({color:0x84cfff,transparent:true,opacity:.38,depthWrite:false})));
  }

  render(renderer:T.WebGLRenderer, slot:HTMLElement, galaxy:Galaxy|undefined, yaw:number, pitch:number, now:number, sails=SAIL_GOAL) {
    const { clientWidth:w, clientHeight:h } = renderer.domElement;
    const rect = slot.getBoundingClientRect();
    if (!w || !h || !rect.width || !rect.height) return;
    const camera = this.camera;
    if (camera.right !== w/2 || camera.top !== h/2) {
      camera.left = -w/2; camera.right = w/2;
      camera.top = h/2; camera.bottom = -h/2;
      camera.updateProjectionMatrix();
    }
    const cx = rect.left + (rect.width-w)/2;
    const cy = (h-rect.height)/2 - rect.top;
    const radius = Math.min(rect.width*.365,rect.height*.33)*this.zoom;
    const t = this.time.value = this.reduced.matches ? 0 : now*.001;
    this.preview.value = Number(!!galaxy);
    const u = this.background.material.uniforms;
    u.extent.value.set(w/radius,h/radius);
    u.offset.value.set(cx/radius,cy/radius);
    this.stars.scale.set(w,h,1);
    this.map.visible = !!galaxy;
    this.dyson.visible = !galaxy;
    for (const points of [this.stars, this.equator.sails, this.polar.sails]) {
      points.material.uniforms.time.value = t;
      points.material.uniforms.scale.value = renderer.getPixelRatio() * (points === this.stars ? .8 : Math.min(1,radius/210));
    }
    if (galaxy) {
      if (galaxy !== this.galaxy) this.buildMap(galaxy);
      this.map.position.set(cx,cy,0);
      this.map.rotation.set(pitch,yaw,0,'XYZ');
      const size = Math.min(rect.width,rect.height)*.46;
      this.map.scale.setScalar(size);
      for (const point of this.systems.children) {
        if (point instanceof T.Mesh) point.scale.setScalar(point.userData.size * Math.min(.49,64/size));
      }
    } else {
      const build = dysonBuild(sails);
      this.frame.value = build.frame;
      this.panels.value = build.panels;
      this.shell.visible = build.frame > 0;
      for (const orbit of [this.equator,this.polar]) {
        orbit.track.visible = build.orbit > 0;
        orbit.rail.material.opacity = .52*build.orbit;
        orbit.sails.geometry.setDrawRange(0,Math.round(build.orbit*orbit.sails.geometry.attributes.position.count));
      }
      this.dyson.position.set(cx,cy,0);
      this.dyson.scale.setScalar(radius);
      this.dyson.rotation.set(this.pitch,this.yaw,0,'XYZ');
      // Keep the solar disc and flare facing the observer while orbiting.
      this.sun.quaternion.copy(this.dyson.quaternion).invert();
      this.shell.rotation.set(.22+.08*Math.sin(t*.11),t*.079,.36,'ZXY');
      this.equator.sails.rotation.z = t*.21;
      this.polar.sails.rotation.z = -t*.31;
    }
    renderer.render(this.scene,camera);
  }

  private disposeGroup(group:T.Object3D) {
    group.traverse(child => {
      if (child instanceof T.Mesh || child instanceof T.Line || child instanceof T.Points) {
        child.geometry.dispose();
        child.material.dispose();
      }
    });
  }
  dispose() { this.disposeGroup(this.scene); }
}
