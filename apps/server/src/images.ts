/**
 * Pixels of the images the server straightens (ADR-0025): JPEG read with jpeg-js, and written
 * as JPEG or, where some are transparent, as PNG (W3C PNG, third edition).
 */
import { crc32, deflateSync } from "node:zlib";
import { err, ok, type Result } from "@epsq/core";
import type { Pixels } from "@epsq/geometry";
import jpeg from "jpeg-js";

/** The largest JPEG read, in megapixels, so that one photo cannot fill the memory. */
const MEGAPIXELS = 50;
const QUALITY = 90;

/** The pixels of a JPEG as viewers show it, or why they cannot be read here. */
export function readJpeg(bytes: Uint8Array): Result<Pixels, string> {
  let image: ReturnType<typeof decode>;
  try {
    image = decode(bytes);
  } catch (error) {
    return err(`its JPEG cannot be read (${error instanceof Error ? error.message : error})`);
  }
  // A camera held upright says so in Exif, and viewers turn the photo; its pixels here are not.
  if (image.exifBuffer !== undefined && turnedByExif(image.exifBuffer)) {
    return err("its Exif data turns it");
  }
  const { width, height, data } = image;
  return ok({
    width,
    height,
    data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength),
  });
}

const decode = (bytes: Uint8Array) =>
  // `exifBuffer` is what jpeg-js answers beside what its types say.
  jpeg.decode(bytes, { useTArray: true, maxResolutionInMP: MEGAPIXELS }) as ReturnType<
    typeof jpeg.decode
  > & { readonly exifBuffer?: Uint8Array };

/** Whether Exif's Orientation (tag 0x0112 of the first IFD) is other than upright. */
function turnedByExif(exif: Uint8Array): boolean {
  // jpeg-js gives what follows "Exif\0": one more zero, then the TIFF header.
  if (exif.byteLength < 11) return false;
  const tiff = new DataView(exif.buffer, exif.byteOffset + 1, exif.byteLength - 1);
  const little = tiff.getUint16(0) === 0x4949;
  const ifd = tiff.getUint32(4, little);
  if (ifd + 2 > tiff.byteLength) return false;
  const entries = tiff.getUint16(ifd, little);
  for (let i = 0; i < entries; i++) {
    const at = ifd + 2 + 12 * i;
    if (at + 12 > tiff.byteLength) return false;
    if (tiff.getUint16(at, little) === 0x0112) return tiff.getUint16(at + 8, little) > 1;
  }
  return false;
}

/** An image to store: its bytes, media type and file extension. */
export interface EncodedImage {
  readonly bytes: Uint8Array;
  readonly mediaType: "image/jpeg" | "image/png";
  readonly extension: "jpg" | "png";
}

/** The pixels as a JPEG, or as a PNG, which keeps transparency, when they are not `opaque`. */
export function encodeImage(pixels: Pixels, opaque: boolean): EncodedImage {
  return opaque
    ? {
        bytes: new Uint8Array(jpeg.encode(pixels, QUALITY).data),
        mediaType: "image/jpeg",
        extension: "jpg",
      }
    : { bytes: png(pixels), mediaType: "image/png", extension: "png" };
}

function png({ width, height, data }: Pixels): Uint8Array {
  // Each row after its filter type: Sub, the difference from the pixel to the left.
  const row = width * 4;
  const rows = Buffer.alloc((row + 1) * height);
  for (let y = 0; y < height; y++) {
    const to = y * (row + 1);
    rows[to] = 1;
    for (let x = 0; x < row; x++) {
      const left = x < 4 ? 0 : (data[y * row + x - 4] ?? 0);
      rows[to + 1 + x] = ((data[y * row + x] ?? 0) - left) & 0xff;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8); // 8 bits a channel, RGBA, no interlace.
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk("IHDR", header),
      chunk("IDAT", deflateSync(rows)),
      chunk("IEND", Buffer.alloc(0)),
    ]),
  );
}

function chunk(type: string, content: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, "latin1"), content]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(content.length);
  const check = Buffer.alloc(4);
  check.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, check]);
}
