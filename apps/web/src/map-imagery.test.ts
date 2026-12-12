import type { Vec3 } from "@epsq/geometry";
import { describe, expect, it } from "vitest";
import {
  boxOf,
  chooseSrid,
  getMapUrl,
  groundFrame,
  latticeOver,
  placeIn,
  resolutionOf,
  serviceFault,
  tilesFor,
  tileUrl,
  uvsIn,
  xyzMatrices,
} from "./map-imagery.ts";

/** WGS 84 latitude, longitude and height to Earth-centred. */
function ecef(lat: number, lon: number, h: number): Vec3 {
  const [a, e2] = [6378137, 0.00669437999014];
  const [phi, lambda] = [(lat * Math.PI) / 180, (lon * Math.PI) / 180];
  const n = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  return [
    (n + h) * Math.cos(phi) * Math.cos(lambda),
    (n + h) * Math.cos(phi) * Math.sin(lambda),
    (n * (1 - e2) + h) * Math.sin(phi),
  ];
}

describe("groundFrame", () => {
  it("points up along the ellipsoid's normal, east and north across it", () => {
    const { east, north, up } = groundFrame(ecef(52.5, 13.4, 34));
    const [phi, lambda] = [(52.5 * Math.PI) / 180, (13.4 * Math.PI) / 180];
    const expected = [
      Math.cos(phi) * Math.cos(lambda),
      Math.cos(phi) * Math.sin(lambda),
      Math.sin(phi),
    ];
    for (const [i, c] of up.entries()) expect(c).toBeCloseTo(expected[i] ?? 0, 7);
    expect(east[2]).toBe(0);
    expect(north[2]).toBeGreaterThan(0);
  });
});

describe("latticeOver and placeIn", () => {
  it("places points by interpolating the lattice, heights aside", () => {
    const origin = ecef(52.5, 13.4, 34);
    const points = [ecef(52.501, 13.401, 40), ecef(52.499, 13.399, 30), ecef(52.5005, 13.3995, 80)];
    const lattice = latticeOver(points, origin, 4);
    expect(lattice.points).toHaveLength(25);
    // A service whose CRS is a linear map of the plan: placing must be exact.
    const plan = (p: Vec3) => {
      const d: Vec3 = [p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]];
      const dot = (a: Vec3) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2];
      return [dot(lattice.east), dot(lattice.north)] as const;
    };
    const service = (p: Vec3): Vec3 => {
      const [x, y] = plan(p);
      return [2 * x + 0.5 * y + 1000, 3 * y - x + 5, 0];
    };
    const placed = placeIn(lattice, lattice.points.map(service), points);
    placed.forEach((p, i) => {
      const expected = service(points[i] ?? origin);
      expect(p[0]).toBeCloseTo(expected[0], 6);
      expect(p[1]).toBeCloseTo(expected[1], 6);
    });
    // A point 46 m above the origin lies on the same spot in plan.
    const [above] = placeIn(lattice, lattice.points.map(service), [ecef(52.5, 13.4, 80)]);
    expect(above?.[0]).toBeCloseTo(1000, 3);
  });
});

describe("uvsIn and boxOf", () => {
  it("puts the box's corners at the image's corners, v up", () => {
    const points: [number, number][] = [
      [10, 20],
      [30, 60],
      [20, 40],
    ];
    expect([...uvsIn(points, boxOf(points))]).toEqual([0, 0, 1, 1, 0.5, 0.5]);
  });
});

describe("tilesFor", () => {
  const matrices = xyzMatrices();
  const box = { minX: 1490000, minY: 6890000, maxX: 1492000, maxY: 6892000 };

  it("takes the coarsest zoom at least as fine as asked, and the tiles over the box", () => {
    const block = tilesFor(matrices, box, 1, 256);
    expect(block?.matrix.id).toBe("18");
    expect(block !== undefined && resolutionOf(block.matrix)).toBeLessThanOrEqual(1);
    expect(block?.box.minX).toBeLessThanOrEqual(box.minX);
    expect(block?.box.maxY).toBeGreaterThanOrEqual(box.maxY);
    const count =
      block === undefined
        ? 0
        : (block.columns[1] - block.columns[0] + 1) * (block.rows[1] - block.rows[0] + 1);
    expect(count).toBe(196);
  });

  it("stays coarser when the finer would need too many tiles, and refuses a box outside", () => {
    expect(tilesFor(matrices, box, 1, 64)?.matrix.id).toBe("17");
    expect(Number(tilesFor(matrices, box, 0.1, 64)?.matrix.id)).toBeLessThan(19);
    const far = { minX: 3e7, minY: 0, maxX: 3.1e7, maxY: 1 };
    expect(tilesFor(matrices, far, 1, 64)).toBeUndefined();
  });

  it("fills a template with the tile's address", () => {
    const [, one = matrices[0]] = matrices;
    if (one === undefined) return;
    expect(
      tileUrl({ protocol: "xyz", url: "https://t.test/{z}/{x}/{y}.png", srid: 3857 }, one, 1, 0),
    ).toBe("https://t.test/1/1/0.png");
    const wmts = {
      protocol: "wmts" as const,
      url: "https://w.test",
      template: "https://w.test/{TileMatrix}/{TileRow}/{TileCol}",
      srid: 25833,
      matrices: [],
    };
    expect(tileUrl(wmts, { ...one, id: "GDIBE:25833:5" }, 3, 4)).toBe(
      "https://w.test/GDIBE%3A25833%3A5/4/3",
    );
  });
});

describe("getMapUrl", () => {
  const wms = {
    protocol: "wms" as const,
    url: "https://gdi.test/wms?map=dop",
    version: "1.3.0" as const,
    layers: "dop",
    styles: "",
    format: "image/png",
    srid: 25833,
  };
  const box = { minX: 392000, minY: 5819000, maxX: 393000, maxY: 5820000 };

  it("asks for the box east first in a projected CRS", () => {
    const url = new URL(getMapUrl(wms, box, 1024, 512));
    expect(url.searchParams.get("map")).toBe("dop");
    const again = new URL(
      getMapUrl({ ...wms, url: "https://gdi.test/wms?service=WMS&" }, box, 1, 1),
    );
    expect(again.searchParams.getAll("SERVICE")).toEqual(["WMS"]);
    expect(again.searchParams.has("service")).toBe(false);
    expect(url.searchParams.get("CRS")).toBe("EPSG:25833");
    expect(url.searchParams.get("BBOX")).toBe("392000,5819000,393000,5820000");
    expect(url.searchParams.get("WIDTH")).toBe("1024");
  });

  it("puts latitude first for EPSG:4326 in 1.3.0, not in 1.1.1", () => {
    const geo = { minX: 13.4, minY: 52.5, maxX: 13.5, maxY: 52.6 };
    const v13 = new URL(getMapUrl({ ...wms, srid: 4326 }, geo, 10, 10));
    expect(v13.searchParams.get("BBOX")).toBe("52.5,13.4,52.6,13.5");
    const v11 = new URL(getMapUrl({ ...wms, srid: 4326, version: "1.1.1" }, geo, 10, 10));
    expect(v11.searchParams.get("SRS")).toBe("EPSG:4326");
    expect(v11.searchParams.get("BBOX")).toBe("13.4,52.5,13.5,52.6");
  });
});

describe("chooseSrid", () => {
  it("prefers the model's CRS, then Web Mercator, then WGS 84", () => {
    expect(chooseSrid([4326, 3857, 25833], 25833)).toBe(25833);
    expect(chooseSrid([4326, 3857], 25833)).toBe(3857);
    expect(chooseSrid([4326], 25833)).toBe(4326);
    expect(chooseSrid([31468], 25833)).toBeUndefined();
  });
});

describe("serviceFault", () => {
  it("reads the words of a WMS and of a WMTS exception", () => {
    const wms =
      '<?xml version="1.0"?><ServiceExceptionReport version="1.3.0" xmlns="http://www.opengis.net/ogc"><ServiceException code="LayerNotDefined">\n  No such\n layer </ServiceException></ServiceExceptionReport>';
    expect(serviceFault(wms)).toBe("No such layer");
    expect(
      serviceFault(
        "<ows:Exception><ows:ExceptionText><![CDATA[Server busy]]></ows:ExceptionText></ows:Exception>",
      ),
    ).toBe("Server busy");
  });

  it("finds none in a page that is not an exception, or in an empty one", () => {
    expect(serviceFault("<html><body>Maintenance</body></html>")).toBeUndefined();
    expect(serviceFault("<ServiceException> </ServiceException>")).toBeUndefined();
  });
});
