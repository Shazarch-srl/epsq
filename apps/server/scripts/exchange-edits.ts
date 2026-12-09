/**
 * Commits each editing function through the editing API, as the editor sends it, into the
 * connected database (PG* environment variables): a new, empty 3DCityDB that exchange.sh then
 * exports and reads back (ADR-0023). A new domain operation joins it in the change that adds
 * it. `node apps/server/scripts/exchange-edits.ts`
 */
import { randomUUID } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import {
  classChange,
  groupOperations,
  MERGE,
  type NewFeature,
  OPENINGS,
  type PropertyInput,
  ROOF_CORRECTION,
  SPLIT,
  SURFACE_CLASS_CHANGE,
} from "@epsq/core";
import {
  addFacadeImage,
  buildingPartsSource,
  classChangeSource,
  containedSurfaces,
  featureShell,
  loadRegistry,
  transformBetween,
} from "@epsq/db";
import {
  buildArea,
  buildBuilding,
  buildBuildingPart,
  buildObject,
  buildTree,
  classifySurfaces,
  correctRoof,
  extendBuilding,
  KEPT_BY_CONTINUING,
  mergeParts,
  type Opening,
  type Roof,
  readPart,
  shapeOpenings,
  splitPart,
  standingOpenings,
  toFootprint,
  type Vec3,
} from "@epsq/geometry";
import { NO_PROFILE } from "@epsq/validation";
import pg from "pg";
import { createEditing, type Editing } from "../src/editing.ts";
import { poolTransact } from "../src/transaction.ts";

const PERSON = "Exchange check";
/** Where the synthetic features stand, in the database's CRS; Berlin's in EPSG:25833. */
const [X, Y, GROUND] = [390000, 5820000, 34];
const HOUSE = "exchange-house";
const PIECE = "exchange-house-east";
const TERRACE = "exchange-terrace";
const HALL = "exchange-hall";
const SHOP = "exchange-shop";

const pool = new pg.Pool();
try {
  const editing = createEditing({
    registry: await loadRegistry(pool),
    profile: NO_PROFILE,
    transact: poolTransact(pool),
    newId: randomUUID,
    now: () => new Date(),
  });
  await editAll(editing);
} finally {
  await pool.end();
}

/** One change set per editing function, each sourced and committed. */
async function editAll(editing: Editing) {
  const source = must(
    await editing.createSource(PERSON, {
      kind: "manual",
      title: "Exchange check: every editing function on synthetic features",
    }),
  );
  const commit = async (intent: string, operations: { name: string; params: unknown }[]) => {
    const { id } = must(await editing.create(PERSON, intent)).changeSet;
    must(await editing.addSource(PERSON, id, source.id));
    must(await editing.appendAll(PERSON, id, operations));
    const validated = must(await editing.validate(PERSON, id));
    if (validated.changeSet.status !== "validated") {
      throw new Error(`${intent}: ${JSON.stringify(validated.findings)}`);
    }
    must(await editing.commit(PERSON, id));
    console.log(`Committed "${intent}"`);
  };
  const create = (feature: NewFeature) => ({ name: "create-feature", params: { feature } });
  const set = (objectid: string, property: string, values: PropertyInput[]) => ({
    name: "set-property",
    params: { objectids: [objectid], property, values },
  });
  let ids = 0;
  const newId = () => `exchange-${++ids}`;
  const flat: Roof = { type: "flat" };

  // A gable-roofed house, a terrace of two parts, a hall, a shop, a tree, a bench and a land use
  // area.
  const terrace: NewFeature = {
    objectid: TERRACE,
    className: "bldg:Building",
    geometries: [],
    children: [
      { property: "bldg:buildingPart", feature: part(`${TERRACE}-west`, 30, 0, 10, 8, 6) },
      { property: "bldg:buildingPart", feature: part(`${TERRACE}-east`, 40, 0, 10, 8, 6) },
    ],
  };
  await commit("Create a house, a terrace, a hall, a shop, a tree, a bench and an area", [
    create(building(HOUSE, 0, 0, 20, 10, 6, { type: "gable", ridgeHeight: 9 })),
    create(terrace),
    create(building(HALL, 60, 0, 12, 12, 8, flat)),
    create(building(SHOP, 90, 0, 12, 8, 6, flat)),
    create(
      tool(
        buildTree({
          objectid: "exchange-tree",
          at: [X - 6, Y + 5, GROUND],
          height: 12,
          trunkDiameter: 0.5,
          crownDiameter: 8,
          crown: "round",
        }),
      ),
    ),
    create(
      tool(
        buildObject({
          objectid: "exchange-bench",
          className: "frn:CityFurniture",
          at: [X + 5, Y - 4, GROUND],
          shape: { kind: "box", width: 1.8, depth: 0.6, height: 0.45, rotation: 30 },
        }),
      ),
    ),
    create(
      tool(
        buildArea({
          objectid: "exchange-square",
          className: "luse:LandUse",
          outline: footprint(-10, -10, 90, 30),
          height: GROUND,
          lod: 1,
        }),
      ),
    ),
    set(HOUSE, "core:name", [{ type: "core:Code", value: "Exchange house" }]),
  ]);

  await commit("Set and remove attributes", [
    set(HOUSE, "bldg:function", [{ type: "core:Code", value: "31001_1000" }]),
    set(HOUSE, "bldg:storeysAboveGround", [{ type: "core:Integer", value: 2 }]),
    set(HOUSE, "con:height", [
      {
        type: "con:Height",
        children: [
          { name: "con:highReference", type: "core:Code", value: "highestRoofEdge" },
          { name: "con:lowReference", type: "core:Code", value: "lowestGroundPoint" },
          { name: "con:status", type: "core:String", value: "measured" },
          { name: "con:value", type: "core:Measure", value: 9, qualifiers: { uom: "m" } },
        ],
      },
    ]),
    set(HOUSE, "core:externalReference", [
      {
        type: "core:ExternalReference",
        children: [{ name: "core:targetResource", type: "core:URI", value: "urn:cadastre:4711" }],
      },
    ]),
    set(HOUSE, "core:name", []),
  ]);

  const house = correctRoof({
    objectid: HOUSE,
    className: "bldg:Building",
    part: await shapeOf(HOUSE),
    eavesHeight: 5,
    roof: { type: "hip", ridgeHeight: 10 },
    newId,
  });
  await commit("Correct the house's roof", [
    {
      name: "reshape-feature",
      params: {
        feature: tool(house),
        generator: { ...ROOF_CORRECTION, inputs: { roof: "hip", eaves: 5, ridge: 10 } },
      },
    },
  ]);

  const cut = splitPart({
    objectid: HOUSE,
    className: "bldg:Building",
    part: await shapeOf(HOUSE),
    cut: [
      [X + 12, Y - 2],
      [X + 12, Y + 12],
    ],
    continuing: "left",
    roofs: { left: { eavesHeight: 6, roof: flat }, right: { eavesHeight: 4, roof: flat } },
    newObjectid: PIECE,
    newId,
  });
  if (!cut.ok) throw new Error(JSON.stringify(cut.problems));
  await commit("Split the house", [
    {
      name: "split-feature",
      params: {
        feature: cut.continuing,
        pieces: [cut.created],
        notInherited: [...KEPT_BY_CONTINUING],
        generator: { ...SPLIT, inputs: { continuing: "left" } },
      },
    },
  ]);

  const joined = mergeParts({
    objectid: `${TERRACE}-west`,
    className: "bldg:BuildingPart",
    part: await shapeOf(`${TERRACE}-west`),
    merged: [await shapeOf(`${TERRACE}-east`)],
    eavesHeight: 6,
    roof: flat,
    newId,
  });
  await commit("Merge the terrace's parts", [
    {
      name: "merge-features",
      params: {
        feature: tool(joined),
        merged: [`${TERRACE}-east`],
        generator: { ...MERGE, inputs: { continuing: `${TERRACE}-west` } },
      },
    },
  ]);

  const version = await currentRow(HALL);
  const snapshot = await buildingPartsSource(pool, await loadRegistry(pool), version);
  if (!snapshot.ok) throw new Error(snapshot.problem);
  const parts = [part(`${HALL}-annex`, 72, 2, 6, 8, 4)];
  const extended = extendBuilding(snapshot.snapshot, parts, true);
  if (!extended.ok) throw new Error(extended.problem);
  await commit("Add a part to the hall", [
    {
      name: "add-building-parts",
      params: { feature: extended.feature, baseVersion: version, parts, virtual: true },
    },
  ]);

  // Openings in the shop's south wall (ADR-0024): placed, one moved, one removed.
  const opened = async (openings: Opening[], inputs: Record<string, unknown>) => {
    const shell = await featureShell(pool, await currentRow(SHOP));
    if (shell === undefined) throw new Error(`${SHOP} has no shell`);
    const shaped = shapeOpenings({
      objectid: SHOP,
      className: "bldg:Building",
      shell,
      openings: new Map([[`${SHOP}-wall-1`, openings]]),
      newId,
    });
    return {
      name: "reshape-feature",
      params: { feature: tool(shaped), generator: { ...OPENINGS, inputs } },
    };
  };
  const door: Opening = {
    objectid: `${SHOP}-door`,
    kind: "door",
    offset: 2,
    sill: 0,
    width: 1.2,
    height: 2.2,
  };
  const pane: Opening = {
    objectid: `${SHOP}-window`,
    kind: "window",
    offset: 5,
    sill: 1,
    width: 2,
    height: 1.5,
  };
  await commit("Put a door and a window in the shop", [
    await opened([door, pane], { opening: pane.objectid }),
  ]);
  // A rectified image of the shop's south wall laid as a texture (ADR-0025), 10 px per metre:
  // the edits that follow keep it on the wall's new rings and on the window.
  const [top, base] = [GROUND + 6, GROUND];
  // Top left, top right, bottom left, bottom right: the image's corners in that order.
  const corners: Vec3[] = [
    [X + 90, Y, top],
    [X + 102, Y, top],
    [X + 90, Y, base],
    [X + 102, Y, base],
  ];
  const facade = await addFacadeImage(pool, {
    name: "Shop, south facade",
    surface: `${SHOP}-wall-1`,
    mediaType: "image/png",
    image: png(120, 60),
    width: 120,
    height: 60,
    points: (await transformBetween(pool, corners, "database", 4978)).map((at, i) => ({
      image: [(i % 2) * 120, Math.floor(i / 2) * 60],
      at,
    })),
    source: { kind: "derived", title: "Shop, south facade, rectified" },
    person: PERSON,
  });
  await commit("Lay a photo on the shop's south wall", [
    {
      name: "texture-surface",
      params: { objectid: `${SHOP}-wall-1`, theme: "Facade photos", image: facade.id },
    },
  ]);
  await commit("Move the shop's window", [
    await opened([door, { ...pane, offset: 8 }], { opening: pane.objectid }),
  ]);
  await commit("Take the shop's door out", [
    await opened([{ ...pane, offset: 8 }], { removed: door.objectid }),
  ]);
  const hipped = correctRoof({
    objectid: SHOP,
    className: "bldg:Building",
    part: await shapeWithOpenings(SHOP),
    eavesHeight: 5,
    roof: { type: "hip", ridgeHeight: 9 },
    newId,
  });
  await commit("Correct the shop's roof, keeping its window", [
    {
      name: "reshape-feature",
      params: {
        feature: tool(hipped),
        generator: { ...ROOF_CORRECTION, inputs: { roof: "hip", eaves: 5, ridge: 9 } },
      },
    },
  ]);

  // The surface class tool: the house's walls become a closure and an interior wall, its
  // flat roof an outer floor.
  const houseShell = await featureShell(pool, await currentRow(HOUSE));
  if (houseShell === undefined) throw new Error(`${HOUSE} has no shell`);
  const ofClass = (className: string) =>
    houseShell.surfaces.filter((s) => s.className === className).map((s) => s.objectid);
  const [closure, interior] = ofClass("con:WallSurface");
  const [outerFloor] = ofClass("con:RoofSurface");
  if (closure === undefined || interior === undefined || outerFloor === undefined) {
    throw new Error(`${HOUSE} lacks two walls and a roof`);
  }
  const classes = {
    [closure]: "core:ClosureSurface",
    [interior]: "con:InteriorWallSurface",
    [outerFloor]: "con:OuterFloorSurface",
  };
  const classified = classifySurfaces({
    objectid: HOUSE,
    className: "bldg:Building",
    shell: houseShell,
    classes: new Map(Object.entries(classes)),
    newId,
  });
  await commit("Give the house's surfaces other classes", [
    {
      name: "reshape-feature",
      params: {
        feature: tool(classified),
        generator: { ...SURFACE_CLASS_CHANGE, inputs: { classes } },
      },
    },
  ]);

  await commit(
    "Group the house and its tree",
    groupOperations({
      objectid: "exchange-group",
      name: "House and tree",
      members: [HOUSE, "exchange-tree"],
    }).map((o) => ({ name: o.name, params: o.params })),
  );

  // The class change (ADR-0028): the shop, with its window and photo, recorded as another
  // construction; what only a building has stays with its last version.
  const shopVersion = await currentRow(SHOP);
  const shop = await classChangeSource(pool, shopVersion);
  if (shop === undefined) throw new Error(`${SHOP} is not current`);
  const other = classChange(await loadRegistry(pool), shop, "con:OtherConstruction");
  if (!other.ok) throw new Error(other.error);
  await commit("Record the shop as another construction", [
    {
      name: "change-feature-class",
      params: {
        objectid: SHOP,
        baseVersion: shopVersion,
        className: "con:OtherConstruction",
        newObjectid: `${SHOP}-construction`,
        dropped: other.value.dropped,
      },
    },
  ]);
}

/** A rectangle `w` × `d` m at (`dx`, `dy`) m from the origin. */
function footprint(dx: number, dy: number, w: number, d: number) {
  const [x, y] = [X + dx, Y + dy];
  const made = toFootprint([
    [x, y],
    [x + w, y],
    [x + w, y + d],
    [x, y + d],
  ]);
  if (!made.ok) throw new Error(JSON.stringify(made.problems));
  return made.footprint;
}

function building(
  objectid: string,
  dx: number,
  dy: number,
  w: number,
  d: number,
  eaves: number,
  roof: Roof,
): NewFeature {
  const built = buildBuilding({
    objectid,
    footprint: footprint(dx, dy, w, d),
    baseHeight: GROUND,
    eavesHeight: eaves,
    lod: 2,
    roof,
  });
  if (!built.ok) throw new Error(JSON.stringify(built.problems));
  return { ...built.feature, className: "bldg:Building" };
}

function part(objectid: string, dx: number, dy: number, w: number, d: number, h: number) {
  const built = buildBuildingPart({
    objectid,
    footprint: footprint(dx, dy, w, d),
    baseHeight: GROUND,
    eavesHeight: h,
    roof: { type: "flat" },
  });
  if (!built.ok) throw new Error(JSON.stringify(built.problems));
  return built.feature;
}

async function currentRow(objectid: string): Promise<number> {
  const { rows } = await pool.query<{ id: string }>(
    "select id::text from citydb.feature where objectid = $1 and termination_date is null",
    [objectid],
  );
  const id = rows[0]?.id;
  if (id === undefined) throw new Error(`${objectid} has no current version`);
  return Number(id);
}

/** What the geometry tools read of a feature's current version. */
async function shapeOf(objectid: string) {
  const read = readPart((await containedSurfaces(pool, await currentRow(objectid))) ?? []);
  if (!read.ok) throw new Error(`${objectid}: ${JSON.stringify(read.problems)}`);
  return read.part;
}

/** As `shapeOf`, with the openings in its walls, which a new shape carries (ADR-0024). */
async function shapeWithOpenings(objectid: string) {
  const row = await currentRow(objectid);
  const shell = await featureShell(pool, row);
  if (shell === undefined) throw new Error(`${objectid} has no shell`);
  const standing = standingOpenings(shell);
  if (!standing.ok) throw new Error(`${objectid}: ${JSON.stringify(standing.problems)}`);
  const read = readPart((await containedSurfaces(pool, row)) ?? [], {}, standing.openings);
  if (!read.ok) throw new Error(`${objectid}: ${JSON.stringify(read.problems)}`);
  return read.part;
}

/** A `width` × `height` PNG, a gradient: an image small enough to read back byte for byte. */
function png(width: number, height: number): Uint8Array {
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = y * (width * 3 + 1) + 1 + x * 3;
      rows[o] = Math.round((x * 255) / width);
      rows[o + 1] = Math.round((y * 255) / height);
      rows[o + 2] = 160;
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2], 8); // 8 bits per channel, RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** The editing API's value, or a thrown error: this script stops at the first refusal. */
function must<T>(outcome: { ok: true; value: T } | { ok: false; error: unknown }): T {
  if (!outcome.ok) throw new Error(JSON.stringify(outcome.error));
  return outcome.value;
}

/** A geometry tool's feature, or a thrown error. */
function tool(
  made:
    | { readonly ok: true; readonly feature: NewFeature }
    | { readonly ok: false; readonly problems?: unknown; readonly problem?: unknown },
): NewFeature {
  if (!made.ok) throw new Error(JSON.stringify(made.problems ?? made.problem));
  return made.feature;
}
