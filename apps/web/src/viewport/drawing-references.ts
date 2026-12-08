import * as THREE from "three";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { type PlanPoint, type PlanSegment, snapTracesNear } from "./sketch.ts";

/** Show snap targets within about six snap tolerances of the pointer. */
const TRACE_REACH = 6;
/** Keep the overlay local when looking at the plane from far away. */
const MAX_TRACE_REACH = 40;

interface SnapTargets {
  readonly at: PlanPoint;
  readonly tolerance: number;
  readonly corners: (radius: number) => PlanPoint[];
  readonly edges: (radius: number) => PlanSegment[];
}

/** Draw nearby snap targets on the active drawing plane. */
export function createDrawingReferences(pixelRatio: number) {
  const edges = new LineSegments2(new LineSegmentsGeometry(), drawingDashMaterial(pixelRatio));
  const corners = new THREE.Points(new THREE.BufferGeometry(), traceCornerMaterial());
  edges.visible = corners.visible = false;
  const group = new THREE.Group();
  for (const object of [edges, corners]) {
    object.renderOrder = 9;
    object.frustumCulled = false;
    group.add(object);
  }

  return {
    group,
    setColor(color: THREE.Color) {
      edges.material.color.copy(color);
      corners.material.color.copy(color);
    },
    showTraces(targets: SnapTargets, place: (point: PlanPoint) => THREE.Vector3) {
      const { at, tolerance } = targets;
      const reach = Math.min(tolerance * TRACE_REACH, MAX_TRACE_REACH);
      const nearby = snapTracesNear(at, reach, {
        corners: targets.corners(reach),
        edges: targets.edges(reach),
      });
      edges.geometry.dispose();
      edges.geometry = new LineSegmentsGeometry().setPositions(
        nearby.edges.flatMap(([a, b]) => [...place(a).toArray(), ...place(b).toArray()]),
      );
      corners.geometry.dispose();
      corners.geometry = new THREE.BufferGeometry().setFromPoints(nearby.corners.map(place));
      edges.visible = nearby.edges.length > 0;
      corners.visible = nearby.corners.length > 0;
    },
    hideTraces() {
      edges.visible = false;
      corners.visible = false;
    },
    dispose() {
      for (const object of [edges, corners]) {
        object.geometry.dispose();
        object.material.dispose();
      }
    },
  };
}

/** Draw antialiased dashes with a fixed screen pattern for overlapping segments. */
export function drawingDashMaterial(pixelRatio: number): LineMaterial {
  const material = new LineMaterial({
    // The projected quad has room for a 1.2 CSS px stroke and its antialiased fringe.
    linewidth: 3,
    depthTest: false,
    depthWrite: false,
    transparent: true,
  });
  material.uniforms.pixelRatio = { value: pixelRatio };
  material.fragmentShader = /* glsl */ `
    uniform vec3 diffuse;
    uniform float opacity;
    uniform float pixelRatio;
    varying vec2 vUv;

    #include <logdepthbuf_pars_fragment>
    #include <clipping_planes_pars_fragment>

    float coverage(float distance, float pixelWidth) {
      float halfPixel = max(0.5 * pixelWidth, 0.000001);
      return 1.0 - smoothstep(-halfPixel, halfPixel, distance);
    }

    vec2 dashAxis(vec2 tangent) {
      vec2 along = abs(tangent);
      // Share a phase along the nearest screen axis or diagonal, including reversed edges.
      // tan(22.5°) is the threshold halfway between an axis and a diagonal.
      if (min(along.x, along.y) > 0.41421356 * max(along.x, along.y)) {
        return normalize(sign(tangent));
      }
      return along.x > along.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    }

    void main() {
      vec2 axis = dashAxis(vec2(dFdy(vUv.x), -dFdx(vUv.x)));
      float along = dot(gl_FragCoord.xy, axis) / pixelRatio;
      // Six CSS pixels on, four off, with the same phase in both directions.
      float dash = abs(mod(along, 10.0) - 5.0) - 3.0;
      float dashPixel = (abs(axis.x) + abs(axis.y)) / pixelRatio;
      float alpha = coverage(abs(vUv.x) - 0.4, fwidth(vUv.x))
        * coverage(abs(vUv.y) - 1.0, fwidth(vUv.y))
        * coverage(dash, dashPixel);
      vec4 diffuseColor = vec4(diffuse, opacity * alpha);
      #include <clipping_planes_fragment>
      #include <logdepthbuf_fragment>
      gl_FragColor = diffuseColor;
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `;
  return material;
}

/** Fade the rim of each dot over one device pixel at any display scale. */
function traceCornerMaterial(): THREE.PointsMaterial {
  const material = new THREE.PointsMaterial({
    size: 5,
    sizeAttenuation: false,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    fog: false,
  });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `
        float radius = length(gl_PointCoord - 0.5);
        float halfPixel = 0.5 * fwidth(radius);
        diffuseColor.a *= 1.0 - smoothstep(0.4 - halfPixel, 0.4 + halfPixel, radius);
        #include <opaque_fragment>
      `,
    );
  };
  return material;
}
