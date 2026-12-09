import type { DirectionalLightShadow, Material } from "three";

const SUN_ANGULAR_RADIUS = 0.075;
const MAX_PENUMBRA_METRES = 3.5;

/** Filter the viewport's orthographic sun map according to the distance to its blockers. */
export function createSunPenumbra() {
  const scale = { value: 0 };

  return {
    /** Keep the filter and the depth offsets consistent with the resolution of the map. */
    fit(shadow: DirectionalLightShadow) {
      const { camera, mapSize } = shadow;
      const metresPerTexel = (camera.right - camera.left) / mapSize.x;
      const depthRange = camera.far - camera.near;
      scale.value = (SUN_ANGULAR_RADIUS * depthRange) / metresPerTexel;
      shadow.radius = Math.min(16, MAX_PENUMBRA_METRES / metresPerTexel);
      // The receiver-plane correction handles slope. A small offset covers raster
      // precision without pulling the shadow visibly away from a wall or roof edge.
      shadow.bias = -Math.min(0.08, 0.008 + 0.12 * metresPerTexel) / depthRange;
      shadow.normalBias = Math.min(0.045, 0.12 * metresPerTexel);
    },

    /** Keep Three's own shadow declarations and replace filtering on our receivers only. */
    receive(material: Material) {
      const compile = material.onBeforeCompile;
      const cacheKey = material.customProgramCacheKey();
      material.customProgramCacheKey = () => `${cacheKey}:sun-penumbra`;
      material.onBeforeCompile = (shader, renderer) => {
        compile.call(material, shader, renderer);
        shader.uniforms.sunPenumbraScale = scale;
        shader.fragmentShader = shader.fragmentShader.replace(
          "#include <shadowmap_pars_fragment>",
          sunShadowChunk,
        );
      };
    },
  };
}

const sunShadowChunk = /* glsl */ `
  #if defined(USE_SHADOWMAP) && defined(SHADOWMAP_TYPE_BASIC)
  #define getShadow threeGetShadow
  #endif
  #include <shadowmap_pars_fragment>
  #if defined(USE_SHADOWMAP) && defined(SHADOWMAP_TYPE_BASIC)
  #undef getShadow

  uniform float sunPenumbraScale;

  vec2 sunDisk(int i, int count, float rotation) {
    float angle = float(i) * 2.39996323 + rotation;
    return vec2(cos(angle), sin(angle)) * sqrt((float(i) + 0.5) / float(count));
  }

  float sunDepthGap(sampler2D map, vec3 receiver, vec2 gradient, ivec2 texel, vec2 size) {
    texel = clamp(texel, ivec2(0), ivec2(size) - 1);
    vec2 sampleUv = (vec2(texel) + 0.5) / size;
    // Measure the gap from the receiving plane at the sample, so a sloping roof cannot
    // count its own surface as a blocker just because a sample lies uphill.
    float depth = receiver.z + dot(gradient, sampleUv - receiver.xy);
    return depth - texelFetch(map, texel, 0).r;
  }

  float sunVisibility(sampler2D map, vec3 receiver, vec2 gradient, vec2 pixel, vec2 size) {
    vec2 p = pixel - 0.5;
    ivec2 texel = ivec2(floor(p));
    vec2 f = fract(p);
    float a = step(sunDepthGap(map, receiver, gradient, texel, size), 0.0);
    float b = step(sunDepthGap(map, receiver, gradient, texel + ivec2(1, 0), size), 0.0);
    float c = step(sunDepthGap(map, receiver, gradient, texel + ivec2(0, 1), size), 0.0);
    float d = step(sunDepthGap(map, receiver, gradient, texel + 1, size), 0.0);
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float getShadow(sampler2D map, vec2 size, float intensity, float bias,
                  float maxRadius, vec4 coord) {
    vec3 receiver = coord.xyz / coord.w;
    vec3 dx = dFdx(receiver), dy = dFdy(receiver);
    float det = dx.x * dy.y - dx.y * dy.x;
    vec2 gradient = abs(det) > 1e-10
      ? vec2(dx.z * dy.y - dy.z * dx.y, dx.x * dy.z - dy.x * dx.z) / det
      : vec2(0.0);
    if (receiver.z < 0.0 || receiver.z > 1.0 || any(lessThan(receiver.xy, vec2(0.0)))
        || any(greaterThan(receiver.xy, vec2(1.0)))) return 1.0;
    receiver.z += bias;

    vec2 pixel = receiver.xy * size;
    float centre = sunDepthGap(map, receiver, gradient, ivec2(pixel), size);
    float blockers = float(centre > 0.0);
    float gap = max(0.0, centre);
    // A wide search finds blockers even just outside the original hard shadow.
    for (int i = 0; i < 12; i++) {
      ivec2 texel = ivec2(floor(pixel + sunDisk(i, 12, 0.0) * maxRadius));
      float sampleGap = sunDepthGap(map, receiver, gradient, texel, size);
      blockers += float(sampleGap > 0.0);
      gap += max(0.0, sampleGap);
    }
    if (blockers == 0.0) {
      return mix(1.0, sunVisibility(map, receiver, gradient, pixel, size), intensity);
    }

    float radius = clamp(gap * sunPenumbraScale / blockers, 0.65, maxRadius);
    // Keep the tap pattern continuous in world space. Rotating it independently per
    // texel makes the penumbra look speckled, especially when zoomed into a roof.
    float light = 0.0;
    for (int i = 0; i < 16; i++) {
      light += sunVisibility(map, receiver, gradient,
        pixel + sunDisk(i, 16, 1.0) * radius, size);
    }
    return mix(1.0, light / 16.0, intensity);
  }
  #endif
`;
