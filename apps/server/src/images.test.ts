/** Images the server reads and writes to straighten photos. */
import { inflateSync } from "node:zlib";
import type { Pixels } from "@epsq/geometry";
import { describe, expect, it } from "vitest";
import { encodeImage, readJpeg } from "./images.ts";

/** 16 × 8 px: the left half red, the right half blue, the last pixel transparent if asked. */
function halves(transparent = false): Pixels {
  const data = new Uint8ClampedArray(
    Array.from({ length: 16 * 8 }, (_, i) =>
      i % 16 < 8 ? [255, 0, 0, 255] : [0, 0, 255, 255],
    ).flat(),
  );
  if (transparent) data.set([0, 0, 0, 0], data.length - 4);
  return { width: 16, height: 8, data };
}

/** `jpeg` with an Exif segment giving `orientation`, as cameras write it. */
function withOrientation(jpeg: Uint8Array, orientation: number): Uint8Array {
  const tiff = Buffer.from("4d4d002a00000008000101120003000000010000000000000000", "hex");
  tiff.writeUInt16BE(orientation, 18);
  const exif = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const head = Buffer.from([0xff, 0xe1, 0, exif.length + 2]);
  return Buffer.concat([jpeg.subarray(0, 2), head, exif, jpeg.subarray(2)]);
}

describe("readJpeg", () => {
  const { bytes } = encodeImage(halves(), true);

  it("reads the pixels of a JPEG", () => {
    const read = readJpeg(bytes);
    if (!read.ok) throw new Error(read.error);
    expect(read.value).toMatchObject({ width: 16, height: 8 });
    const [r = 0, , b = 0] = read.value.data;
    expect(r).toBeGreaterThan(200);
    expect(b).toBeLessThan(60);
  });

  it("refuses a photo Exif turns, whose pixels are not as viewers show them", () => {
    expect(readJpeg(withOrientation(bytes, 6))).toEqual({
      ok: false,
      error: "its Exif data turns it",
    });
    expect(readJpeg(withOrientation(bytes, 1)).ok).toBe(true);
  });

  it("says why it cannot read what is not a JPEG", () => {
    expect(readJpeg(new Uint8Array([1, 2, 3]))).toMatchObject({
      ok: false,
      error: expect.stringMatching(/^its JPEG cannot be read/),
    });
  });
});

describe("encodeImage", () => {
  it("writes opaque pixels as a JPEG and others as a PNG that keeps them", () => {
    expect(encodeImage(halves(), true)).toMatchObject({ mediaType: "image/jpeg" });
    const pixels = halves(true);
    const png = encodeImage(pixels, false);
    expect(png).toMatchObject({ mediaType: "image/png", extension: "png" });
    const file = Buffer.from(png.bytes);
    expect(file.toString("latin1", 1, 4)).toBe("PNG");
    expect([file.readUInt32BE(16), file.readUInt32BE(20)]).toEqual([16, 8]);
    // Undo the Sub filter of each row.
    const length = file.readUInt32BE(33);
    const rows = inflateSync(file.subarray(41, 41 + length));
    const out: number[] = [];
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 64; x++) {
        const left = x < 4 ? 0 : (out[y * 64 + x - 4] ?? 0);
        out.push(((rows[y * 65 + 1 + x] ?? 0) + left) & 0xff);
      }
    }
    expect(out).toEqual([...pixels.data]);
  });
});
