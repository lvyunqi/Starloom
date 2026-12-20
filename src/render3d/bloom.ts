import { Vector2 } from 'three';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

/** Keep invalid HDR samples out of the blur pyramid. Even a single NaN can
 * spread across hundreds of pixels in each direction through the five mips. */
export function createBloom(width: number, height: number) {
  const bloom = new UnrealBloomPass(new Vector2(width, height), 0.22, 0.5, 0.9);
  // Use the existing bright-pass target and uniforms, without an extra draw.
  bloom.materialHighPassFilter.fragmentShader = `
    uniform sampler2D tDiffuse;
    uniform vec3 defaultColor;
    uniform float defaultOpacity, luminosityThreshold, smoothWidth;
    varying vec2 vUv;
    void main() {
      vec4 sampleColor = texture2D(tDiffuse, vUv);
      vec4 base = vec4(defaultColor, defaultOpacity);
      if (any(isnan(sampleColor)) || any(isinf(sampleColor))) {
        gl_FragColor = base;
        return;
      }
      float weight = smoothstep(luminosityThreshold, luminosityThreshold + smoothWidth, luminance(sampleColor.rgb));
      gl_FragColor = mix(base, sampleColor, weight);
    }
  `;
  return bloom;
}
