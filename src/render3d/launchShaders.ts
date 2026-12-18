// Launch shaders work in display colors, independent of the factory's exposure.
const noise = `
  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float noise2(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f*f*(3.-2.*f);
    return mix(mix(hash(i), hash(i+vec2(1,0)), f.x),
               mix(hash(i+vec2(0,1)), hash(i+1.), f.x), f.y);
  }
`;

export const sky = noise + `
  varying vec2 pos;
  uniform float time, preview;
  void main() {
    float r = length(pos);
    vec2 p = mat2(.93,-.36,.36,.93)*pos;
    float dust = noise2(p*3.)*.52 + noise2(p*8.)*.26 + noise2(p*19.)*.13 + noise2(p*44.)*.09;
    float cloud = pow(dust, 3.) * exp(-abs(p.y+.44-dust)*1.7);
    vec3 night = vec3(.019,.029,.061) + vec3(.12,.29,.45)*cloud;
    vec3 amber = vec3(.048,.028,.032) + vec3(.12,.05,.011)*exp(-r*.67)
               + mix(vec3(.19,.32,.53),vec3(.66,.34,.13),smoothstep(-1.7,.45,p.x))*cloud;
    amber += vec3(.16,.088,.026)*exp(-abs(r-1.)*6.);
    vec3 mapSky = mix(night,amber,.2)*.25+vec3(.045,.025,.008)*cloud;
    mapSky += vec3(.012,.006,.002)*exp(-r*1.5);
    gl_FragColor = vec4(mix(amber,mapSky,preview),1.);
  }
`;

// A turbulent limb, scattered light and a narrow anamorphic streak.
const solarLight = noise + `
  vec3 sunlight(vec2 pos, float time) {
    float r = length(pos);
    vec2 ray = pos/max(r,.001);
    float flow = noise2(ray*8.+r*3.-time*.24);
    float plume = flow*.6 + noise2(ray*44.+flow*3.-time*.32)*.4;
    float pulse = 1.+.025*sin(time*1.3)+.015*cos(time*2.3);
    float limb = .094 + .006*noise2(pos*68.+time*.45);
    vec3 light = vec3(1.,.93,.77)*(1.-smoothstep(limb-.01,limb+.004,r));
    light += vec3(1.,.59,.09)*exp(-max(0.,r-limb)*(14.-plume*7.))*pulse;
    light += vec3(1.,.40,.056)*exp(-r*3.8)*(.48+plume*.56);
    light += vec3(1.,.36,.06)*pow(plume,3.)*exp(-abs(r-.14)*5.);
    light += vec3(.9,.23,.04)*exp(-abs(r-.11-.055*flow)*96.)*plume;
    light += vec3(1.,.53,.19)*exp(-abs(pos.y)*125.-abs(pos.x)*1.7)*.55;
    light += vec3(.38,.13,.02)*exp(-abs(pos.y)*23.-r*.93)*pulse;
    return light;
  }
`;

export const corona = solarLight + `
  varying vec2 pos;
  uniform float time;
  void main() {
    float edge=1.-smoothstep(.9,2.05,length(pos));
    gl_FragColor = vec4(sunlight(pos,time),edge);
  }
`;

export const worldSurface = noise + `
  // Two neighbouring slices of a continuous 3D lattice, sampled on the unit sphere.
  float field(vec3 v) {
    vec2 xy=v.xy+floor(v.z)*vec2(37.,17.);
    float t=fract(v.z);
    return mix(noise2(xy),noise2(xy+vec2(37.,17.)),t*t*(3.-2.*t));
  }
  uniform float time, kind, opacity;
  uniform vec3 sun;
  varying vec3 surface, eye;
  varying float altitude;
  void main(){
    vec3 n=normalize(eye);
    float rim=1.-max(0.,n.z);
    vec3 p=normalize(surface);
    float day=dot(p,normalize(sun));
    float grain=field(p*33.)*.55+field(p*89.)*.45;
    vec3 air=vec3(.24,.72,1.);
    vec3 base;
    if(kind<.5){
      vec3 sea=mix(vec3(.015,.08,.22),vec3(.06,.63,.72),smoothstep(-.19,.01,altitude));
      vec3 land=mix(vec3(.68,.68,.39),vec3(.13,.44,.24),smoothstep(.0,.1,altitude));
      base=mix(sea,land,smoothstep(-.015,.01,altitude))*(.72+.55*grain);
      base=mix(base,vec3(.87,.96,1.),smoothstep(.91,.99,abs(surface.y)+grain*.04));
      vec3 wind=p*5.+vec3(time*.026,0.,0.);
      float cloud=field(wind)*.48+field(wind*2.8+grain*.6)*.32+grain*.2;
      base=mix(base,vec3(.9,.95,1.),smoothstep(.54,.78,cloud)*.82);
      base+=vec3(.72,.88,1.)*pow(max(day,0.),24.)*.25*(1.-smoothstep(-.06,.01,altitude));
    }else if(kind<1.5){
      air=vec3(1.,.26,.04);
      base=mix(vec3(.37,.09,.04),vec3(1.,.54,.06),grain);
    }else{
      air=vec3(1.,.7,.36);
      float band=sin(surface.y*38.+field(p*4.+time*.04)*3.);
      base=mix(vec3(.68,.32,.18),vec3(1.,.85,.62),.52+.32*band+.14*grain);
    }
    if(kind>2.5) {
      float rock=field(p*5.)*.66+.34*grain;
      air=vec3(.31,.73,.94);
      if(kind<3.5) base=mix(vec3(.012,.1,.28),vec3(.07,.69,.73),rock);
      else if(kind<4.5) base=mix(vec3(.02,.29,.53),vec3(.23,.58,.24),smoothstep(.39,.47,rock));
      else if(kind<5.5) base=mix(vec3(.32,.56,.7),vec3(.93,.96,1.),rock);
      else {
        air=vec3(.87,.67,.49);
        base=(kind<6.5?vec3(.92,.61,.32):vec3(.56,.49,.45))*(.44+rock);
      }
    }
    float daylight=smoothstep(-.12,.10,day);
    float diffuse=daylight*(.31+.73*sqrt(max(0.,day)));
    vec3 light=base*(vec3(.041,.059,.095)+diffuse);
    float dusk=1.-smoothstep(0.,.22,abs(day));
    light+=dusk*vec3(.10,.046,.022)*(.5+rim);
    light+=air*(.12*rim+.74*pow(rim,3.))*smoothstep(-.25,.32,day);
    gl_FragColor=vec4(light,opacity);
  }
`;

export const stellarLight = solarLight + `
  varying vec2 pos;
  uniform vec3 tint;
  uniform float time, phase, hole, radio, home, visibility, detail;
  void main() {
    float t = time+phase;
    float r = length(pos);
    vec3 light = sunlight(pos,t);
    vec3 color = mix(tint*light.r + light.b*.77,light,home);
    if (hole>.5) {
      vec2 p = mat2(.96,-.28,.28,.96)*pos;
      float disk = length(p*vec2(1.,4.8));
      float swirl = .78+.22*sin(atan(p.y,p.x)*3.+disk*60.-t*2.);
      color = tint*exp(-r*3.)*.38;
      color += vec3(1.,.53,.21)*(exp(-abs(disk-.24)*9.)*swirl+exp(-abs(r-.15)*44.));
      color += vec3(1.,.87,.73)*exp(-abs(r-.14)*115.);
      if (r<.128) { gl_FragColor=vec4(0.,0.,0.,visibility); return; }
    }
    if (radio>.5) {
      float axis = abs(pos.x+.28*pos.y);
      color += tint*exp(-axis*52.-r*2.8)*(.75+.45*sin(t*4.));
    }
    // A stellar close-up needs a finite corona instead of the bright point
    // flare used for distant markers. Leave the title scene untouched.
    if (detail>0. && hole<.5) {
      float grain=noise2(pos*112.+t*.12)*.58+noise2(pos*334.-t*.24)*.42;
      float limb=smoothstep(.075,.098,r);
      vec3 disc=mix(tint,vec3(1.,.73,.31),home)*(.79+.42*grain-.24*limb);
      disc+=vec3(.24,.24,.18)*pow(grain,2.);
      vec3 glow=color*.69*exp(-max(0.,r-.097)*19.);
      color=mix(color,mix(disc,glow,smoothstep(.092,.099,r)),detail);
    }
    float edge=1.-smoothstep(1.12,1.58,r);
    float alpha=edge*visibility;
    gl_FragColor=vec4(color*alpha,alpha*(1.-smoothstep(.06,.22,r)));
  }
`;

// Sixteen latitude bands, with narrower trusses and individually etched cells.
export const collectors = noise + `
  varying vec2 vUv;
  varying vec3 normalView;
  uniform float frame, panels;
  void main() {
    vec3 n = normalize(normalView);
    float rim = 1.-abs(n.z);
    vec2 cell = vUv*vec2(32.,16.);
    vec2 id = floor(cell);
    vec2 f = fract(cell);
    vec2 w = max(fwidth(cell), vec2(.0005));
    vec2 edge = min(f,1.-f);
    vec2 d = edge/w;
    float bar = min(d.x,d.y);
    float joint = length(d);
    float support = 1.-smoothstep(.10,.94,bar);
    float weld = exp(-joint*.55);
    float rail = exp(-bar*.51)*.25;
    // Eight paired collector wings leave windows between them, even at completion.
    float latitude = abs(id.y-7.5);
    float wing = mod(id.x+floor(latitude*.5),4.);
    float mask = float(wing<1. || (wing<2. && latitude>1.) || latitude>6.);
    vec2 tile = floor(f*vec2(5.,4.));
    float variation = hash(id*11.+tile);
    float installed = step((latitude-.5+variation)/8.,panels);
    float plate = mask * installed * step(.08,variation);
    vec2 seam = abs(fract(f*vec2(5.,4.))-.5);
    float gap = smoothstep(.42,.5,max(seam.x,seam.y));
    float foil = .5+.5*sin(125.66*f.x);
    float glint = pow(abs(dot(n,normalize(vec3(-.52,.74,.42)))),12.)
                + pow(abs(dot(n,normalize(vec3(.82,.16,.54)))),24.);
    vec3 metal = mix(vec3(.11,.17,.23),vec3(.58,.35,.17),step(.56,hash(id+8.)));
    metal += vec3(.85,.66,.44)*(glint*1.35+rim*.38);
    metal *= (.65+.34*variation+.05*foil)*(1.-.55*gap);
    vec3 truss = vec3(1.,.78,.53)*(.57+glint+rim*.32);
    vec3 color = mix(metal,truss,support)+vec3(1.,.61,.26)*(weld+rail);
    float alpha = max(plate*.95, support+rail+weld);
    alpha *= 1.-smoothstep(frame,frame+.013,abs(vUv.y-.5)*2.);
    if (!gl_FrontFacing) alpha *= .29;
    gl_FragColor = vec4(color,clamp(alpha,0.,1.));
  }
`;
