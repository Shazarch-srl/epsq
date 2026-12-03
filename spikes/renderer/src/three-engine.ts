import type { MeshBatch, Vec3 } from "@groma/geometry";
import * as THREE from "three";
import type { Engine, Pose } from "./bench.ts";
import { classColor } from "./colors.ts";

/** three.js: one indexed mesh in the batch frame; edits update a sub-range of the buffer. */
export function threeEngine(canvas: HTMLCanvasElement): Engine {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xdde3e6);
  const camera = new THREE.PerspectiveCamera(
    45,
    canvas.clientWidth / canvas.clientHeight,
    1,
    20000,
  );
  const raycaster = new THREE.Raycaster();
  let mesh: THREE.Mesh | undefined;
  let batch: MeshBatch | undefined;

  return {
    name: `three.js r${THREE.REVISION}`,
    async load(b) {
      batch = b;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(b.positions, 3));
      geometry.setAttribute("normal", new THREE.BufferAttribute(b.normals, 3));
      const colors = new Float32Array(b.classIndex.length * 3);
      for (const [i, cls] of b.classIndex.entries()) {
        colors.set(classColor(b.classes[cls] ?? ""), i * 3);
      }
      geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      geometry.setIndex(new THREE.BufferAttribute(b.indices, 1));
      geometry.computeBoundingSphere();
      mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }));
      scene.add(mesh);
      const up = new THREE.Vector3(...b.origin).normalize();
      const sun = new THREE.DirectionalLight(0xffffff, 2.2);
      sun.position.copy(
        up
          .clone()
          .add(new THREE.Vector3(0.3, 0.2, 0))
          .multiplyScalar(1000),
      );
      scene.add(sun, new THREE.AmbientLight(0xffffff, 0.9));
    },
    setPose(pose: Pose) {
      camera.position.set(...pose.position);
      camera.up.set(...pose.up);
      camera.lookAt(
        pose.position[0] + pose.direction[0],
        pose.position[1] + pose.direction[1],
        pose.position[2] + pose.direction[2],
      );
      camera.updateMatrixWorld();
    },
    render() {
      renderer.render(scene, camera);
    },
    applyEdit(_feature, start, count) {
      const position = mesh?.geometry.getAttribute("position");
      if (!(position instanceof THREE.BufferAttribute)) return;
      position.clearUpdateRanges();
      position.addUpdateRange(start * 3, count * 3);
      position.needsUpdate = true;
    },
    pickCenter() {
      if (mesh === undefined || batch === undefined) return {};
      raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
      const hit = raycaster.intersectObject(mesh)[0];
      if (hit?.face == null) return {};
      const position: Vec3 = [hit.point.x, hit.point.y, hit.point.z];
      const feature = batch.featureIndex[hit.face.a];
      return feature === undefined ? { position } : { feature, position };
    },
  };
}
