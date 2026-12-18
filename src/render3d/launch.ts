import * as T from 'three';
import type { Galaxy, StarType, EcologyMode } from '../game/galaxy';
import {atlasLayout,globe, orbitAt,poseGlobe} from './orbits';
import { dysonBuild } from '../game/dyson';
import { SAIL_GOAL } from '../game/data';
import { collectors, corona, sky, stellarLight } from './launchShaders';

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
function particles(count: number, radius: number, spread: number, volume = false) {
  const geometry = new T.BufferGeometry();
  const vertices: number[] = [], lights: number[] = [];
  const random = () => T.MathUtils.seededRandom();
  for (let i = 0; i < count; i++) {
    const a = random() * 2 * Math.PI;
    const cluster = Math.pow(Math.max(0, Math.cos(7*a)), 18);
    if (volume) {
      const r = 1.25 * Math.cbrt(random()), y = 2*random()-1;
      const d = r*Math.sqrt(1-y*y);
      vertices.push(d*Math.cos(a),r*y,d*Math.sin(a));
    } else if (radius) {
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
        float depth = clamp(2.3/gl_Position.w,.5,1.7);
        if (projectionMatrix[2][3] != 0.) gl_PointSize *= depth;
        tint = mix(vec3(.38,.7,1.),vec3(1.,.68,.37),step(.18,light.y));
        tint *= (.36+intensity+light.z)*(.83+.17*sin(time*2.+light.y*70.));
        tint *= mix(.55,1.,orbit);
        if (projectionMatrix[2][3] != 0.) tint *= depth*.68;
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
  private readonly outer=this.shell.clone();
  private readonly mapScene = new T.Scene();
  private readonly mapCamera = new T.PerspectiveCamera(45,1,.1,8);
  private readonly map = new T.Group();
  private readonly initialRotation = new T.Quaternion();
  private layoutKey = '';
  private viewportKey = '';
  private readonly systems = new T.Group();
  private readonly dust = particles(2800, 0, 0, true);
  private readonly markers: T.Mesh[] = [];
  private readonly planets: ReturnType<typeof globe>[] = [];
  private orbits!: T.LineSegments<T.BufferGeometry,T.LineBasicMaterial>;
  private labelElements: HTMLElement[] = [];
  private labelSizes:{width:number;height:number}[]=[];
  private galaxy?: Galaxy;
  private target={system:0,planet:0,known:true};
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
    this.outer.material=this.shell.material.clone();
    this.outer.scale.setScalar(1.14);
    this.outer.rotation.x=.49;
    this.dyson.add(this.outer,this.shell, this.equator.track, this.polar.track, this.sun);
    this.mapCamera.position.z = 2.3;
    this.mapCamera.updateMatrixWorld();
    this.mapScene.add(this.map);
    this.map.add(this.dust, this.systems);
    this.scene.add(this.background, this.stars, this.dyson);
  }

  private buildMap(galaxy: Galaxy,mode:EcologyMode) {
    this.galaxy = galaxy;
    this.disposeGroup(this.systems);
    this.systems.clear();
    this.markers.length = this.planets.length = 0;
    this.layoutKey = this.viewportKey = '';
    const marks: T.Vector3[] = [];
    for (const system of galaxy.systems) {
      const {x,y,z} = system.position;
      const home = system.id === galaxy.homeSystemId;
      const hole = system.starType === 'black_hole';
      const point = new T.Mesh(new T.PlaneGeometry(3.2,3.2),new T.ShaderMaterial({
        transparent:true, depthWrite:false, premultipliedAlpha:true,
        uniforms:{ time:this.time, tint:{value:new T.Color(colors[system.starType]).convertLinearToSRGB()},
          phase:{value:this.markers.length*5}, home:{value:Number(home)}, hole:{value:Number(hole)},
          radio:{value:Number(system.starType==='radio')}, visibility:{value:1},detail:{value:0} },
        vertexShader:planeVertex, fragmentShader:stellarLight,
      }));
      point.position.set(x,y,z).multiplyScalar(1/2000);
      point.userData.size = home ? 1.8 : hole || system.starType==='blue_giant' ? 1.05 : .8;
      point.renderOrder = 2;
      point.userData.home=home;
      this.markers.push(point);
      this.systems.add(point);
      if (this.target.known && system===galaxy.systems[this.target.system]) {
        const layout=atlasLayout(system);
        point.userData.disc=layout.starRadius;
        for (const [i,p] of system.planets.entries()) {
          const radius=layout.bodies[i].orbit;
          const ring = new T.EllipseCurve(0,0,radius,radius).getPoints(128);
          for (const [i,v] of ring.entries()) {
            if (i) marks.push(new T.Vector3(ring[i-1].x,0,ring[i-1].y),new T.Vector3(v.x,0,v.y));
          }
          const planet=globe(p,galaxy.seed,this.time,mode);
          planet.userData.body=p;
          planet.userData.size=layout.bodies[i].radius;
          planet.scale.setScalar(planet.userData.size);
          planet.userData.radius = radius;
          this.planets.push(planet);
          this.systems.add(planet);
        }
      }
    }
    const centre=this.markers[this.target.system].position;
    this.systems.add(this.orbits=new T.LineSegments(new T.BufferGeometry().setFromPoints(marks),
      new T.LineBasicMaterial({color:0xffd99d,opacity:.46,transparent:true,depthWrite:false,toneMapped:false})));
    this.orbits.position.copy(centre);
  }

  // Pick a starting view for this system with clear sight lines. Only the camera framing changes,
  // never the world coordinates or the relative spacing of the systems.
  private frameGalaxy(width:number, height:number) {
    const candidate = new T.Quaternion(), v = new T.Vector3();
    const positions = this.markers.map(() => new T.Vector2());
    const distance = this.mapCamera.position.z;
    let best = -Infinity;
    for (let i=0; i<96; i++) {
      candidate.setFromEuler(new T.Euler(.45+i*1.13,i*2.4,i*.69));
      let gap = Infinity, fit = Math.min(width,height)*.74;
      this.markers.forEach((marker,j) => {
        v.copy(marker.position).sub(this.markers[this.target.system].position).applyQuaternion(candidate);
        const p = positions[j].set(v.x,v.y).multiplyScalar(distance/(distance-v.z));
        fit = Math.min(fit, width*.43/Math.abs(p.x), height*.41/Math.abs(p.y));
        for (let k=0; k<j; k++) gap = Math.min(gap, p.distanceTo(positions[k]));
      });
      const score = fit*(gap+.2);
      if (score > best) { best = score; this.initialRotation.copy(candidate); }
    }
  }

  private updateMap(slot: HTMLElement, rect: DOMRect, rotation:T.Quaternion, zoom:number,seconds:number) {
    const {width,height} = rect;
    const viewport = width+'x'+height;
    const key = this.target.planet+viewport+'@'+zoom+':'+rotation.toArray().join(',')+'@'+seconds;
    if (key === this.layoutKey && slot.firstElementChild === this.labelElements[0]) return;
    this.layoutKey = key;
    if (this.viewportKey !== viewport) {
      this.frameGalaxy(width,height);
      this.viewportKey = viewport;
      this.labelElements = [];
    }
    const camera=this.mapCamera, distance=camera.position.z;
    const v=new T.Vector3(), side=Math.min(width,height);
    const focus=T.MathUtils.smoothstep(zoom,1.42,2.4);
    const far=1-T.MathUtils.smoothstep(zoom,.62,1.35);
    const above=new T.Quaternion().setFromEuler(new T.Euler(1.05+.52*focus,0,0));
    this.map.quaternion.copy(rotation).multiply(above.slerp(this.initialRotation,far));
    const starFocus=this.markers[this.target.system];
    const home=this.planets[this.target.planet]??starFocus;
    for(const planet of this.planets) {
      orbitAt(planet.userData.body,seconds,planet.position,this.galaxy!.systems[this.target.system]).setLength(planet.userData.radius).add(starFocus.position);
      planet.visible=far<1 && (planet===home || focus<1);
      planet.material.uniforms.opacity.value=(1-far)*(planet===home?1:1-focus);
    }
    // Translate in the rotated frame so the selected planet stays at the centre.
    this.map.position.copy(starFocus.position).lerp(home.position,focus).applyQuaternion(this.map.quaternion).negate();
    this.orbits.material.opacity=.55*(1-far)*(1-focus);
    this.dust.visible=far>0;
    let fit=side*.74;
    for(const marker of this.markers) {
      v.copy(marker.position).applyQuaternion(this.map.quaternion).add(this.map.position);
      const perspective=distance/(distance-v.z);
      fit=Math.min(fit,width*.42/Math.abs(v.x*perspective),height*.4/Math.abs(v.y*perspective));
    }
    const systemScale=side*1.12;
    const overview=T.MathUtils.lerp(systemScale,fit,far);
    const close=side*(home===starFocus?2.15:.325/home.userData.size)*Math.max(1,zoom/2.4);
    const size=overview*Math.pow(close/overview,focus);
    camera.aspect = width/height;
    camera.fov = T.MathUtils.radToDeg(2*Math.atan(height/(2*size*distance)));
    camera.updateProjectionMatrix();
    this.map.updateMatrixWorld();
    const labels=[...this.markers,...this.planets].map((point,index)=>{
      const star=index<this.markers.length;
      const local=point===starFocus;
      v.setFromMatrixPosition(point.matrixWorld);
      const depth=distance/(distance-v.z);
      if(star){
        point.quaternion.copy(this.map.quaternion).invert();
        const opacity=local?(home===starFocus?1:1-focus):far;
        point.visible=opacity>0;
        const uniforms=(point.material as T.ShaderMaterial).uniforms;
        uniforms.visibility.value=opacity;
        uniforms.detail.value=point===home?focus:0;
        const markerSize=Math.min(.29,side*.16/size)*point.userData.size/Math.sqrt(depth);
        // The stellar shader draws its photosphere at radius .097 in plane units.
        // Keep that disc larger than any planet until the local system fades.
        const systemSize=local&&point.userData.disc?point.userData.disc/.097:markerSize;
        const normalSize=T.MathUtils.lerp(systemSize,markerSize,far);
        point.scale.setScalar(point===home?T.MathUtils.lerp(normalSize,1,focus):normalSize);
      }
      v.project(camera);
      const hidden=star?(local?home!==starFocus&&focus>.25:far<.65):far>.32 || (point!==home && focus>.2);
      const radius=star?Math.max(4,.097*point.scale.x*size*depth):point.userData.size*size*depth;
      return {x:v.x*width/2,y:-v.y*height/2,index,home:local||point===home,hidden,radius};
    });
    slot.dataset.scale=focus>.25?(home===starFocus?'恒星':'行星'):far>.5?'宇宙':'星系';
    const sunLabel=slot.children[0] as HTMLElement|undefined;
    const title=far<.5&&this.target.system===0?'太阳':this.galaxy!.systems[0].name;
    if(sunLabel && sunLabel.textContent!==title) {
      sunLabel.textContent=title;
      this.labelElements=[];
    }
    this.placeLabels(slot,labels);
  }

  render(renderer:T.WebGLRenderer, slot:HTMLElement, galaxy:Galaxy|undefined, now:number, sails=SAIL_GOAL, rotation?:T.Quaternion, mapZoom=1, project?:{rockets:number;panels:number},seconds=0,mode:EcologyMode='varied',target={system:0,planet:0,known:true}) {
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
    this.dyson.visible = !galaxy;
    for (const points of [this.stars, this.equator.sails, this.polar.sails]) {
      points.material.uniforms.time.value = t;
      points.material.uniforms.scale.value = renderer.getPixelRatio() * (points === this.stars ? .8 : Math.min(1,radius/210));
    }
    if (galaxy) {
      const rebuild=galaxy!==this.galaxy||target.system!==this.target.system||target.known!==this.target.known;
      this.target=target;
      if(rebuild) this.buildMap(galaxy,mode);
      this.updateMap(slot,rect,rotation!,mapZoom,seconds);
      this.dust.rotation.y = -.013*t;
      this.dust.material.uniforms.time.value = t;
      this.dust.material.uniforms.scale.value = renderer.getPixelRatio()*.72;
      for(const planet of this.planets) poseGlobe(planet,planet.userData.body,seconds,this.galaxy!.systems[this.target.system]);
    } else {
      const build = dysonBuild(sails);
      this.outer.visible=!!project?.rockets;
      if(project) {
        this.outer.material.uniforms.frame.value=project.rockets/40;
        this.outer.material.uniforms.panels.value=project.panels/240;
        this.outer.rotation.y=-t*.036;
      }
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
    if (galaxy) {
      const viewport = renderer.getViewport(new T.Vector4());
      const clear = renderer.autoClear;
      renderer.autoClear = false;
      renderer.setViewport(rect.left,h-rect.bottom,rect.width,rect.height);
      renderer.render(this.mapScene,this.mapCamera);
      renderer.setViewport(viewport);
      renderer.autoClear = clear;
    }
  }

  private placeLabels(slot:HTMLElement, points:{x:number;y:number;index:number;home:boolean;hidden:boolean;radius:number}[]) {
    const width=slot.clientWidth, height=slot.clientHeight;
    const labels=Array.from(slot.children) as HTMLElement[];
    if (labels.length!==this.labelElements.length||labels.some((label,i)=>label!==this.labelElements[i])) {
      this.labelElements=labels;
      labels.forEach(label=>label.hidden=false);
      this.labelSizes=labels.map(label=>({width:label.offsetWidth,height:label.offsetHeight}));
    }
    const placed = [{left:-width/2,top:height/2-36,right:185-width/2,bottom:height/2}];
    const dirs=[[1,-1],[1,1],[-1,-1],[-1,1],[0,-1],[0,1],[1,0],[-1,0]] as const;
    const ordered=[...points].sort((a,b)=>Number(b.home)-Number(a.home));
    for (const point of ordered) {
      const label=labels[point.index];
      if (!label) continue;
      label.dataset.mx=String(point.x);label.dataset.my=String(point.y);
      label.dataset.radius=String(point.radius);
      label.hidden = Boolean(point.hidden) || Math.abs(point.x)>width/2 || Math.abs(point.y)>height/2;
      if (label.hidden) continue;
      const {width:w,height:h}=this.labelSizes[point.index];
      let best:{left:number;top:number;score:number;dx:number;dy:number}|undefined;
      for (let n=0;n<dirs.length;n++) {
        const [dx,dy]=dirs[(n+point.index)%dirs.length];
        for (const distance of [18,30,44,60,78].map(d=>d+Math.max(0,point.radius-12))) {
          const left=point.x+dx*distance-w*(1-dx)/2;
          const top=point.y+dy*distance-h*(1-dy)/2;
          const right=left+w,bottom=top+h;
          // Coordinates are relative to the viewport center because the stage itself
          // is centered at 50%/50%. Score clipping in that same coordinate space.
          const overflow=Math.max(0,5-(left+width/2))+Math.max(0,right-width/2+5)
            +Math.max(0,5-(top+height/2))+Math.max(0,bottom-height/2+5);
          let overlap=0;
          for (const rect of placed) {
            overlap+=Math.max(0,Math.min(right,rect.right)-Math.max(left,rect.left))
              *Math.max(0,Math.min(bottom,rect.bottom)-Math.max(top,rect.top));
          }
          let markerOverlap=0;
          for (const other of points) {
            if (other.index===point.index || other.hidden) continue;
            const x=Math.max(left,Math.min(other.x,right));
            const y=Math.max(top,Math.min(other.y,bottom));
            const d=Math.hypot(other.x-x,other.y-y);
            const clearance=Math.max(15,other.radius+5);
            if (d<clearance) markerOverlap+=(clearance-d)**2;
          }
          const score=overflow*160+overlap*18+markerOverlap*34+distance*.035+n*.001;
          if (!best||score<best.score) best={left,top,score,dx,dy};
        }
      }
      if (!best) continue;
      label.style.transform=`translate3d(${best.left}px,${best.top}px,0)`;
      const ax=best.dx>0?0:best.dx<0?w:w/2;
      const ay=best.dy>0?0:best.dy<0?h:h/2;
      const lx=point.x-best.left-ax,ly=point.y-best.top-ay;
      label.style.setProperty('--leader-x',`${ax}px`);
      label.style.setProperty('--leader-y',`${ay}px`);
      label.style.setProperty('--leader-length',`${Math.max(0,Math.hypot(lx,ly)-point.radius)}px`);
      label.style.setProperty('--leader-angle',`${Math.atan2(ly,lx)}rad`);
      label.classList.toggle('label-right',best.dx>0);
      placed.push({left:best.left,top:best.top,right:best.left+w,bottom:best.top+h});
    }
  }

  private disposeGroup(group:T.Object3D) {
    group.traverse(child => {
      if (child instanceof T.Mesh || child instanceof T.Line || child instanceof T.Points) {
        child.geometry.dispose();
        child.material.dispose();
      }
    });
  }
  dispose() { this.disposeGroup(this.scene); this.disposeGroup(this.mapScene); }
}
