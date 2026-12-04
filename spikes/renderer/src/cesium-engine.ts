import type { MeshBatch, Vec3 } from "@gromatica/geometry";
import {
  BoundingSphere,
  Cartesian2,
  Cartesian3,
  Cesium3DTileFeature,
  Cesium3DTileStyle,
  Cesium3DTileset,
  CesiumWidget,
  Color,
  ColorGeometryInstanceAttribute,
  ComponentDatatype,
  Geometry,
  GeometryAttribute,
  GeometryAttributes,
  GeometryInstance,
  Ion,
  Matrix4,
  PerInstanceColorAppearance,
  Primitive,
  PrimitiveType,
  ShowGeometryInstanceAttribute,
} from "cesium";
import type { Engine, Pose } from "./bench.ts";
import { classColor } from "./colors.ts";

interface InstanceId {
  readonly feature: number;
  readonly cls: number;
}

/**
 * CesiumJS: one batched Primitive with an instance per (feature, surface class). An edit hides
 * the feature's instances and draws its new geometry in a small Primitive of its own, the usual
 * pattern since Primitive geometry is immutable once built.
 */
export function cesiumEngine(container: HTMLElement): Engine {
  Ion.defaultAccessToken = "";
  const widget = new CesiumWidget(container, {
    baseLayer: false,
    useDefaultRenderLoop: false,
    skyBox: false,
    skyAtmosphere: false,
  });
  const scene = widget.scene;
  scene.rethrowRenderErrors = true;
  scene.globe.baseColor = Color.fromCssColorString("#dde3e6");
  let batch: MeshBatch | undefined;
  let origin: Vec3 = [0, 0, 0];
  let tileset: Cesium3DTileset | undefined;
  let base: Primitive | undefined;
  let originMatrix = Matrix4.IDENTITY;
  const edits = new Map<number, Primitive>();
  const ids = new Map<string, InstanceId>();

  const instances = (b: MeshBatch, feature: number, start: number, count: number) => {
    const byClass = new Map<number, number[]>();
    for (let t = 0; t < b.indices.length; t += 3) {
      const a = b.indices[t] ?? 0;
      if (a < start || a >= start + count) continue;
      const cls = b.classIndex[a] ?? 0;
      const list = byClass.get(cls) ?? [];
      list.push(a - start, (b.indices[t + 1] ?? 0) - start, (b.indices[t + 2] ?? 0) - start);
      byClass.set(cls, list);
    }
    const positions = Float64Array.from(b.positions.subarray(start * 3, (start + count) * 3));
    const normals = Float32Array.from(b.normals.subarray(start * 3, (start + count) * 3));
    return [...byClass].map(([cls, indices]) => {
      const key = `${feature}:${cls}`;
      const id = ids.get(key) ?? { feature, cls };
      ids.set(key, id);
      const attributes = new GeometryAttributes();
      attributes.position = new GeometryAttribute({
        componentDatatype: ComponentDatatype.DOUBLE,
        componentsPerAttribute: 3,
        values: positions,
      });
      attributes.normal = new GeometryAttribute({
        componentDatatype: ComponentDatatype.FLOAT,
        componentsPerAttribute: 3,
        values: normals,
      });
      const geometry = new Geometry({
        attributes,
        indices: Uint32Array.from(indices),
        primitiveType: PrimitiveType.TRIANGLES,
        boundingSphere: BoundingSphere.fromVertices(Array.from(positions)),
      });
      const [r, g, bl] = classColor(b.classes[cls] ?? "");
      return new GeometryInstance({
        geometry,
        modelMatrix: originMatrix,
        id,
        attributes: {
          color: ColorGeometryInstanceAttribute.fromColor(new Color(r, g, bl, 1)),
          show: new ShowGeometryInstanceAttribute(true),
        },
      });
    });
  };

  const appearance = () => new PerInstanceColorAppearance({ flat: false, translucent: false });

  return {
    name: "CesiumJS 1.148",
    async load(b) {
      batch = b;
      origin = b.origin;
      originMatrix = Matrix4.fromTranslation(new Cartesian3(...b.origin));
      const all: GeometryInstance[] = [];
      let start = 0;
      for (let f = 0; f < b.features.length; f++) {
        let end = start;
        while (end < b.featureIndex.length && b.featureIndex[end] === f) end++;
        all.push(...instances(b, f, start, end - start));
        start = end;
      }
      // Hand-built Geometry cannot be processed in Cesium's workers, so batching runs on the
      // main thread (asynchronous: false); the primitive is ready after one render.
      base = scene.primitives.add(
        new Primitive({
          geometryInstances: all,
          appearance: appearance(),
          asynchronous: false,
          releaseGeometryInstances: false,
        }),
      ) as Primitive;
      widget.render();
    },
    async loadTiles(url, o) {
      origin = o;
      tileset = await Cesium3DTileset.fromUrl(url, { maximumScreenSpaceError: 16 });
      scene.primitives.add(tileset);
    },
    tilesLoaded: () => tileset?.tilesLoaded ?? false,
    setPose(pose: Pose) {
      scene.camera.setView({
        destination: Cartesian3.add(
          new Cartesian3(...origin),
          new Cartesian3(...pose.position),
          new Cartesian3(),
        ),
        orientation: {
          direction: new Cartesian3(...pose.direction),
          up: new Cartesian3(...pose.up),
        },
      });
    },
    render() {
      widget.render();
    },
    applyEdit(feature, start, count) {
      if (batch === undefined || base === undefined) return;
      for (let cls = 0; cls < batch.classes.length; cls++) {
        const id = ids.get(`${feature}:${cls}`);
        const attributes = id === undefined ? undefined : base.getGeometryInstanceAttributes(id);
        if (attributes !== undefined)
          attributes.show = ShowGeometryInstanceAttribute.toValue(false);
      }
      const previous = edits.get(feature);
      if (previous !== undefined) scene.primitives.remove(previous);
      edits.set(
        feature,
        scene.primitives.add(
          new Primitive({
            geometryInstances: instances(batch, feature, start, count),
            appearance: appearance(),
            asynchronous: false,
          }),
        ) as Primitive,
      );
    },
    pickCenter() {
      if (batch === undefined) return {};
      const canvas = scene.canvas;
      const center = new Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2);
      const picked = scene.pick(center) as { id?: InstanceId } | undefined;
      const world = scene.pickPosition(center);
      const o = batch.origin;
      const position: Vec3 | undefined =
        world === undefined ? undefined : [world.x - o[0], world.y - o[1], world.z - o[2]];
      return { feature: picked?.id?.feature, ...(position === undefined ? {} : { position }) };
    },
    pickTileObjectId() {
      // drillPick looks through the editable meshes, so only tile features are considered.
      const canvas = scene.canvas;
      const center = new Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2);
      const feature = (scene.drillPick(center) as unknown[]).find(
        (picked) => picked instanceof Cesium3DTileFeature,
      );
      if (!(feature instanceof Cesium3DTileFeature)) return undefined;
      const objectid: unknown = feature.getProperty("objectid");
      return typeof objectid === "string" ? objectid : undefined;
    },
    hideInTiles(objectids) {
      if (tileset === undefined) return;
      // A style is re-evaluated per feature as tiles load; `${objectid}` reads its metadata.
      const conditions = [...objectids].map((id) => `\${objectid} !== ${JSON.stringify(id)}`);
      tileset.style = new Cesium3DTileStyle({ show: conditions.join(" && ") || "true" });
    },
  };
}
