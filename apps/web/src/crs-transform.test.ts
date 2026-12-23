import type { Vec3 } from "@epsq/geometry";
import { afterEach, describe, expect, it, vi } from "vitest";
import { transform } from "./crs-transform.ts";

const points = Array.from({ length: 45_000 }, (_, i): Vec3 => [i, 0, 0]);
const answering = (reply: (points: Vec3[], request: number) => Response) => {
  const sizes: number[] = [];
  vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { points: Vec3[] };
    sizes.push(body.points.length);
    return reply(body.points, sizes.length);
  });
  return sizes;
};

afterEach(() => vi.unstubAllGlobals());

describe("transform", () => {
  it("sends many points in as many requests as the server takes, and keeps their order", async () => {
    const sizes = answering((sent) => Response.json({ points: sent }));
    expect(await transform(points, "ecef")).toEqual(points);
    expect(sizes).toEqual([20_000, 20_000, 5_000]);
  });

  it("gives nothing when one request fails", async () => {
    answering((sent, request) =>
      request === 2
        ? Response.json({ error: "no" }, { status: 500 })
        : Response.json({ points: sent }),
    );
    expect(await transform(points, "ecef")).toBeUndefined();
  });
});
