import { describe, expect, it } from 'vitest';
import { createBloom } from '../src/render3d/bloom';

describe('camera bloom guard', () => {
  it('preserves the shared exposure settings and uses the existing bright pass', () => {
    const bloom = createBloom(1280, 720);
    try {
      expect(bloom.strength).toBe(0.22);
      expect(bloom.radius).toBe(0.5);
      expect(bloom.threshold).toBe(0.9);
      expect(bloom.materialHighPassFilter.uniforms).toBe(bloom.highPassUniforms);
      expect(bloom.renderTargetBright.width).toBe(640);
      expect(bloom.renderTargetBright.height).toBe(360);
    } finally {
      bloom.dispose();
    }
  });
});
