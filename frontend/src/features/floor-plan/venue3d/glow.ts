import type { Material } from 'three';

/** How strongly the lamps of the venue light it up: 0 by day. */
export const roomGlow = { value: 0 };

/**
 * Makes a material take part in the evening light of the room. Dozens of real
 * lamps would bring a till to its knees; surfaces that answer the light
 * themselves cost nothing.
 */
export function warmed<M extends Material>(material: M): M {
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (s, r) => {
    before.call(material, s, r);
    s.uniforms.uGlow = roomGlow;
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.72, 0.46) * uGlow;');
  };
  // Wrapped twice or not at all, the source of the hook alone looks the same.
  const key = `warmed:${before.toString()}`;
  material.customProgramCacheKey = () => key;
  return material;
}
