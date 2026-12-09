import * as THREE from "three";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";

/** Geometry that can block diffuse light. Guides, imagery and 3D Tiles stay outside this layer. */
export const CONTACT_LAYER = 1;

const MAX_MAP_SIDE = 960;

/** Add soft contact shadows to Shaded while keeping the main render and its antialiasing. */
export function createContactShading(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
) {
  const supported = renderer.extensions.has("EXT_color_buffer_float");
  const size = new THREE.Vector2();
  const uniforms = {
    contactMap: { value: null as THREE.Texture | null },
    contactDepth: { value: null as THREE.Texture | null },
    contactNormal: { value: null as THREE.Texture | null },
    contactPixel: { value: new THREE.Vector2() },
    contactProjectionInverse: { value: camera.projectionMatrixInverse },
    contactEnabled: { value: false },
  };
  let pass: GTAOPass | undefined;

  const dispose = () => {
    if (pass === undefined) return;
    pass.dispose();
    // The bundled pass does not dispose these two materials.
    pass.gtaoMaterial.dispose();
    pass.blendMaterial.dispose();
    pass = undefined;
    uniforms.contactMap.value = null;
    uniforms.contactDepth.value = null;
    uniforms.contactNormal.value = null;
    uniforms.contactEnabled.value = false;
  };

  return {
    /** Ground is a backdrop, so its contact shadow is applied directly to its flat colour. */
    receive(
      material: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial,
      finish: "flat" | "beveled" = "flat",
    ) {
      const standard = material instanceof THREE.MeshStandardMaterial;
      const chunk = standard ? "#include <aomap_fragment>" : "#include <opaque_fragment>";
      material.customProgramCacheKey = () => `contact-shading:${finish}`;
      material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.fragmentShader = shader.fragmentShader.replace(
          "#include <common>",
          `#include <common>
          uniform sampler2D contactMap;
          uniform highp sampler2D contactDepth;
          uniform vec2 contactPixel;
          uniform bool contactEnabled;

          float contactLight() {
            if (!contactEnabled) return 1.0;
            vec2 uv = gl_FragCoord.xy * contactPixel;
            float depth = texture2D(contactDepth, uv).x;
            // Match the surface in the smaller depth buffer so its shadow does not bleed
            // onto the backdrop or onto geometry shown below see-through terrain.
            float tolerance = 0.000001 + fwidth(gl_FragCoord.z) * 2.0;
            if (depth >= 1.0 || abs(depth - gl_FragCoord.z) > tolerance) return 1.0;
            return texture2D(contactMap, uv).r;
          }
          ${finish === "beveled" ? bevelNormals : ""}`,
        );
        shader.fragmentShader = shader.fragmentShader.replace(
          chunk,
          standard
            ? `${chunk}\nreflectedLight.indirectDiffuse *= mix(1.0, contactLight(), 0.9);`
            : `outgoingLight *= mix(1.0, contactLight(), 0.4);\n${chunk}`,
        );
        if (finish === "beveled") {
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <normal_fragment_maps>",
            "#include <normal_fragment_maps>\nnormal = contactBevel(normal, -vViewPosition);",
          );
        }
      };
    },

    /** Compute only the occlusion texture, leaving the colour render to the viewport. */
    update() {
      if (!supported) return;
      renderer.getDrawingBufferSize(size);
      if (size.x === 0 || size.y === 0) return;
      const scale = Math.min(0.5, MAX_MAP_SIDE / Math.max(size.x, size.y));
      const width = Math.max(1, Math.round(size.x * scale));
      const height = Math.max(1, Math.round(size.y * scale));
      if (pass === undefined) {
        pass = new GTAOPass(scene, camera, width, height);
        pass.output = GTAOPass.OUTPUT.Off;
        // EPSq's local coordinates are metres. Keep the effect close to corners and joints.
        pass.updateGtaoMaterial({ radius: 10, thickness: 7, samples: 12, scale: 1.5 });
        pass.updatePdMaterial({ radius: 4, samples: 8 });
        uniforms.contactMap.value = pass.gtaoMap;
        uniforms.contactDepth.value = pass.depthTexture;
        uniforms.contactNormal.value = pass.normalTexture;
        uniforms.contactEnabled.value = true;
      } else if (pass.width !== width || pass.height !== height) {
        pass.setSize(width, height);
      }
      uniforms.contactPixel.value.set(1 / size.x, 1 / size.y);

      const layers = camera.layers.mask;
      const shadowMap = renderer.shadowMap.enabled;
      camera.layers.set(CONTACT_LAYER);
      renderer.shadowMap.enabled = false;
      try {
        // Off only builds the map and never reads or writes the final colour buffers.
        pass.render(renderer, pass.gtaoRenderTarget, pass.pdRenderTarget, 0, false);
      } finally {
        camera.layers.mask = layers;
        renderer.shadowMap.enabled = shadowMap;
        renderer.setRenderTarget(null);
      }
    },
    dispose,
  };
}

const bevelNormals = /* glsl */ `
  uniform sampler2D contactNormal;
  uniform mat4 contactProjectionInverse;

  // A small bevel in the lighting only. Radius is in the viewport's local metres.
  const float bevelWidth = 0.32;
  const float bevelJoinReach = 0.88;

  vec4 bevelTap(vec3 normal, vec3 point, vec2 uv, ivec2 size) {
    ivec2 texel = ivec2(floor(uv * vec2(size)));
    if (any(lessThan(texel, ivec2(0))) || any(greaterThanEqual(texel, size))) return vec4(0.0);
    float depth = texelFetch(contactDepth, texel, 0).r;
    if (depth >= 1.0) return vec4(0.0);
    vec3 other = normalize(texelFetch(contactNormal, texel, 0).rgb * 2.0 - 1.0);
    float turn = dot(normal, other);
    if (turn > 0.92 || turn < -0.6) return vec4(0.0);

    vec2 sampleUv = (vec2(texel) + 0.5) / vec2(size);
    vec4 projected = contactProjectionInverse * vec4(sampleUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    vec3 delta = projected.xyz / projected.w - point;
    float toOther = dot(other, delta);
    // At a convex edge each point lies behind the other face. Preserve recessed corners
    // and reject shapes that only appear next to each other in the image.
    if (dot(normal, delta) >= 0.0 || toOther <= 0.0) return vec4(0.0);
    float distanceToEdge = toOther * inversesqrt(1.0 - turn * turn);
    // Widen the light transition without reaching across wider gaps between faces.
    float weight = (1.0 - smoothstep(0.0, bevelWidth, distanceToEdge)) *
      (1.0 - smoothstep(0.5 * bevelJoinReach, bevelJoinReach, length(delta)));
    return vec4(other * weight, weight);
  }

  vec3 contactBevel(vec3 normal, vec3 point) {
    if (!contactEnabled) return normal;
    ivec2 size = textureSize(contactDepth, 0);
    vec2 projection = vec2(contactProjectionInverse[0][0], contactProjectionInverse[1][1]);
    vec2 radius = 0.5 * bevelWidth / (-point.z * projection);
    float pixels = radius.y * float(size.y);
    float fade = smoothstep(0.8, 1.8, pixels);
    if (fade <= 0.0) return normal;
    vec2 uv = gl_FragCoord.xy * contactPixel;
    // Look past the lit band so its width comes from distance to the edge, not the
    // point at which the neighbouring face first appears in the smaller buffer.
    vec2 stepUv = min(1.75 * radius, 6.0 / vec2(size));
    vec4 blend = bevelTap(normal, point, uv + vec2(stepUv.x, 0.0), size)
      + bevelTap(normal, point, uv - vec2(stepUv.x, 0.0), size)
      + bevelTap(normal, point, uv + vec2(0.0, stepUv.y), size)
      + bevelTap(normal, point, uv - vec2(0.0, stepUv.y), size);
    return normalize(normal + 0.52 * fade * blend.xyz / max(1.0, blend.w));
  }
`;
