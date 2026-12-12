/**
 * GeoTIFF terrain (ADR-0021): the first image of a TIFF 6.0 file (Cloud Optimized GeoTIFFs
 * included, whose first image is the full resolution), its first band, in strips or tiles,
 * uncompressed, LZW or Deflate, with or without a predictor; placed by the GeoTIFF tags
 * (OGC 19-008r4: ModelTiepoint and ModelPixelScale, the projected and vertical CRS keys).
 * GDAL's no-data tag marks cells without a height; a strip or tile a sparse file leaves out has
 * none in any of its cells.
 */
import { checkedGrid, type GridResult, MAX_CELLS } from "./terrain.ts";

const TAG = {
  width: 256,
  height: 257,
  bitsPerSample: 258,
  compression: 259,
  stripOffsets: 273,
  samplesPerPixel: 277,
  rowsPerStrip: 278,
  stripByteCounts: 279,
  planarConfiguration: 284,
  predictor: 317,
  tileWidth: 322,
  tileLength: 323,
  tileOffsets: 324,
  tileByteCounts: 325,
  sampleFormat: 339,
  pixelScale: 33550,
  tiepoint: 33922,
  transformation: 34264,
  geoKeys: 34735,
  noData: 42113,
} as const;

/** GeoKey ids (OGC 19-008r4 §7.1). */
const KEY = { rasterType: 1025, geographic: 2048, projected: 3072, vertical: 4096 } as const;
const PIXEL_IS_POINT = 2;
/** Bytes of each TIFF field type, by type number. */
const SIZE: Record<number, number> = {
  1: 1,
  2: 1,
  3: 2,
  4: 4,
  5: 8,
  6: 1,
  7: 1,
  8: 2,
  9: 4,
  10: 8,
  11: 4,
  12: 8,
};

/** Read a GeoTIFF's heights; Deflate needs the platform's DecompressionStream. */
export async function readGeoTiff(bytes: Uint8Array): Promise<GridResult> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 8) return refuse("The file is too short to be a TIFF.");
  const order = String.fromCharCode(bytes[0] as number, bytes[1] as number);
  if (order !== "II" && order !== "MM") return refuse("Not a TIFF file.");
  const little = order === "II";
  const magic = view.getUint16(2, little);
  if (magic === 43)
    return refuse("BigTIFF files are not read yet: save the tile as a classic GeoTIFF.");
  if (magic !== 42) return refuse("Not a TIFF file.");

  const tags = new Map<number, number[]>();
  const text = new Map<number, string>();
  const first = view.getUint32(4, little);
  if (first + 2 > bytes.length) return refuse("The TIFF's first image is outside the file.");
  const entries = view.getUint16(first, little);
  for (let i = 0; i < entries; i++) {
    const at = first + 2 + i * 12;
    if (at + 12 > bytes.length) return refuse("The TIFF's tags run past the end of the file.");
    const [tag, type, count] = [
      view.getUint16(at, little),
      view.getUint16(at + 2, little),
      view.getUint32(at + 4, little),
    ];
    const size = SIZE[type];
    if (size === undefined) continue;
    const start = size * count <= 4 ? at + 8 : view.getUint32(at + 8, little);
    if (start + size * count > bytes.length) return refuse("A TIFF tag points past the file.");
    if (type === 2) {
      text.set(
        tag,
        new TextDecoder().decode(bytes.subarray(start, start + count)).replace(/\0.*$/s, ""),
      );
      continue;
    }
    const values: number[] = [];
    for (let k = 0; k < count; k++) values.push(field(view, type, start + k * size, little));
    tags.set(tag, values);
  }
  const one = (tag: number, fallback?: number) => tags.get(tag)?.[0] ?? fallback;

  const columns = one(TAG.width);
  const rows = one(TAG.height);
  if (columns === undefined || rows === undefined) return refuse("The TIFF has no image size.");
  if (columns * rows > MAX_CELLS) {
    return checkedGrid({
      columns,
      rows,
      west: 0,
      north: 0,
      cellWidth: 1,
      cellHeight: 1,
      heights: new Float32Array(0),
    });
  }
  const bits = one(TAG.bitsPerSample, 1) as number;
  const format = one(TAG.sampleFormat, 1) as number;
  const samples = one(TAG.samplesPerPixel, 1) as number;
  const planar = one(TAG.planarConfiguration, 1) as number;
  const compression = one(TAG.compression, 1) as number;
  const predictor = one(TAG.predictor, 1) as number;
  const read = sampleReader(format, bits);
  if (read === undefined) {
    return refuse(
      `Heights of ${bits}-bit ${["", "unsigned", "signed", "floating-point"][format] ?? "unknown"} samples are not read.`,
    );
  }
  if (![1, 5, 8, 32946].includes(compression)) {
    return refuse(
      `The TIFF's compression (${compression}) is not read: save it uncompressed, with LZW or with Deflate.`,
    );
  }
  // Planar images keep each band apart: the first band's chunks come first.
  const perPixel = planar === 2 ? 1 : samples;
  const bytesPer = bits / 8;

  const tiled = tags.has(TAG.tileOffsets);
  const chunkWidth = tiled ? (one(TAG.tileWidth) as number) : columns;
  const chunkHeight = tiled
    ? (one(TAG.tileLength) as number)
    : (one(TAG.rowsPerStrip, rows) as number);
  const offsets = tags.get(tiled ? TAG.tileOffsets : TAG.stripOffsets);
  const counts = tags.get(tiled ? TAG.tileByteCounts : TAG.stripByteCounts);
  if (offsets === undefined || counts === undefined || !(chunkWidth > 0 && chunkHeight > 0)) {
    return refuse("The TIFF does not say where its image is.");
  }
  const across = Math.ceil(columns / chunkWidth);
  const down = Math.ceil(rows / chunkHeight);

  const noDataText = text.get(TAG.noData)?.trim() ?? "";
  const heights = new Float32Array(columns * rows);
  // A chunk a sparse file leaves out (GDAL's SPARSE_OK) holds no data, or zeros without the tag.
  if (noDataText !== "") heights.fill(Number.NaN);
  for (let chunk = 0; chunk < across * down; chunk++) {
    const [offset, length] = [offsets[chunk], counts[chunk]];
    if (offset === undefined || length === undefined || offset + length > bytes.length) {
      return refuse("The TIFF's image is cut short.");
    }
    if (offset === 0 && length === 0) continue;
    const chunkRows = tiled ? chunkHeight : Math.min(chunkHeight, rows - chunk * chunkHeight);
    const rowBytes = chunkWidth * perPixel * bytesPer;
    let data: Uint8Array;
    try {
      data = await decompress(
        compression,
        bytes.subarray(offset, offset + length),
        rowBytes * chunkRows,
      );
    } catch {
      return refuse("The TIFF's image could not be decompressed.");
    }
    if (data.length < rowBytes * chunkRows) return refuse("The TIFF's image is cut short.");
    const big =
      predictor === 3
        ? floatPredictor(data, { rows: chunkRows, columns: chunkWidth, perPixel, bytesPer })
        : undefined;
    const source = new DataView(
      (big ?? data).buffer,
      (big ?? data).byteOffset,
      rowBytes * chunkRows,
    );
    const [left, top] = [(chunk % across) * chunkWidth, Math.floor(chunk / across) * chunkHeight];
    for (let r = 0; r < chunkRows; r++) {
      const row = top + r;
      let previous = 0;
      for (let c = 0; c < chunkWidth; c++) {
        let value = read(
          source,
          (r * chunkWidth + c) * perPixel * bytesPer,
          big === undefined ? little : false,
        );
        // Horizontal differencing, on integer samples, within each row of the chunk.
        if (predictor === 2) value = c === 0 ? value : wrap(previous + value, format, bits);
        previous = value;
        const column = left + c;
        if (row < rows && column < columns) heights[row * columns + column] = value;
      }
    }
  }
  if (noDataText !== "") {
    const missing = Math.fround(Number(noDataText));
    for (let i = 0; i < heights.length; i++) if (heights[i] === missing) heights[i] = Number.NaN;
  }

  const scale = tags.get(TAG.pixelScale);
  const tie = tags.get(TAG.tiepoint);
  if (scale === undefined || tie === undefined) {
    return refuse(
      tags.has(TAG.transformation)
        ? "The GeoTIFF places its image with a transformation matrix, which is not read yet: save it with a tie point and pixel scale."
        : "The TIFF is not georeferenced: it has no tie point and pixel scale.",
    );
  }
  const [i = 0, j = 0, , x = 0, y = 0] = tie;
  const [cellWidth = 0, cellHeight = 0] = scale;
  const keys = geoKeys(tags.get(TAG.geoKeys));
  // A point raster's tie point is a cell's centre, an area raster's its corner.
  const centre = keys.get(KEY.rasterType) === PIXEL_IS_POINT ? 0.5 : 0;
  const srid = keys.get(KEY.projected) ?? keys.get(KEY.geographic);
  const verticalSrid = keys.get(KEY.vertical);
  return checkedGrid({
    columns,
    rows,
    west: x - (i + centre) * cellWidth,
    north: y + (j + centre) * cellHeight,
    cellWidth,
    cellHeight,
    heights,
    // 32767 is "user-defined" in GeoTIFF: no EPSG code to give.
    ...(srid === undefined || srid === 32767 ? {} : { srid }),
    ...(verticalSrid === undefined || verticalSrid === 32767 ? {} : { verticalSrid }),
  });
}

const refuse = (problem: string): GridResult => ({ ok: false, problem });

function field(view: DataView, type: number, at: number, little: boolean): number {
  switch (type) {
    case 3:
      return view.getUint16(at, little);
    case 4:
      return view.getUint32(at, little);
    case 5:
      return view.getUint32(at, little) / view.getUint32(at + 4, little);
    case 6:
      return view.getInt8(at);
    case 8:
      return view.getInt16(at, little);
    case 9:
      return view.getInt32(at, little);
    case 10:
      return view.getInt32(at, little) / view.getInt32(at + 4, little);
    case 11:
      return view.getFloat32(at, little);
    case 12:
      return view.getFloat64(at, little);
    default:
      return view.getUint8(at);
  }
}

type SampleReader = (view: DataView, at: number, little: boolean) => number;

function sampleReader(format: number, bits: number): SampleReader | undefined {
  const key = `${format}:${bits}`;
  const readers: Record<string, SampleReader> = {
    "1:8": (v, at) => v.getUint8(at),
    "1:16": (v, at, l) => v.getUint16(at, l),
    "1:32": (v, at, l) => v.getUint32(at, l),
    "2:8": (v, at) => v.getInt8(at),
    "2:16": (v, at, l) => v.getInt16(at, l),
    "2:32": (v, at, l) => v.getInt32(at, l),
    "3:32": (v, at, l) => v.getFloat32(at, l),
    "3:64": (v, at, l) => v.getFloat64(at, l),
  };
  return readers[key];
}

/** An integer sample after adding its neighbour, wrapped to its width as the writer did. */
function wrap(value: number, format: number, bits: number): number {
  const span = 2 ** bits;
  const unsigned = ((value % span) + span) % span;
  return format === 2 && unsigned >= span / 2 ? unsigned - span : unsigned;
}

/**
 * Undo the floating-point predictor (Adobe Photoshop TIFF Technical Note 3): each row holds
 * the samples' bytes as planes, most significant first, each differenced from the byte
 * `perPixel` before it, so a band from itself. Answers the samples big-endian.
 */
function floatPredictor(
  data: Uint8Array,
  chunk: {
    readonly rows: number;
    readonly columns: number;
    readonly perPixel: number;
    readonly bytesPer: number;
  },
): Uint8Array {
  const { rows, columns, perPixel, bytesPer } = chunk;
  const samples = columns * perPixel;
  const out = new Uint8Array(rows * samples * bytesPer);
  const rowBytes = samples * bytesPer;
  for (let r = 0; r < rows; r++) {
    const row = data.slice(r * rowBytes, (r + 1) * rowBytes);
    for (let k = perPixel; k < rowBytes; k++)
      row[k] = ((row[k] as number) + (row[k - perPixel] as number)) & 0xff;
    for (let s = 0; s < samples; s++) {
      for (let b = 0; b < bytesPer; b++)
        out[r * rowBytes + s * bytesPer + b] = row[b * samples + s] as number;
    }
  }
  return out;
}

async function decompress(
  compression: number,
  data: Uint8Array,
  expected: number,
): Promise<Uint8Array> {
  if (compression === 1) return data;
  if (compression === 5) return lzw(data, expected);
  const inflate = new DecompressionStream("deflate");
  const writer = inflate.writable.getWriter();
  // A corrupt stream fails the read below; the writer's own failure says nothing more.
  // A copy: the stream takes only bytes backed by a plain ArrayBuffer.
  writer.write(new Uint8Array(data)).catch(() => undefined);
  writer.close().catch(() => undefined);
  return new Uint8Array(await new Response(inflate.readable).arrayBuffer());
}

/**
 * TIFF's LZW (TIFF 6.0 §13): codes of 9 to 12 bits, most significant bit first, early change.
 * Answers what the data holds, up to `expected` bytes: fewer when it is cut short.
 */
function lzw(data: Uint8Array, expected: number): Uint8Array {
  const CLEAR = 256;
  const END = 257;
  const out = new Uint8Array(expected);
  let written = 0;
  let table: Uint8Array[] = [];
  const reset = () => {
    table = Array.from({ length: 258 }, (_, i) => Uint8Array.of(i));
  };
  reset();
  let width = 9;
  let bit = 0;
  let previous: Uint8Array | undefined;
  const next = () => {
    let code = 0;
    for (let k = 0; k < width; k++, bit++) {
      const byte = data[bit >> 3];
      if (byte === undefined) return END;
      code = (code << 1) | ((byte >> (7 - (bit & 7))) & 1);
    }
    return code;
  };
  const emit = (bytes: Uint8Array) => {
    out.set(bytes.subarray(0, Math.max(0, expected - written)), written);
    written += bytes.length;
  };
  for (;;) {
    const code = next();
    if (code === END) break;
    if (code === CLEAR) {
      reset();
      width = 9;
      previous = undefined;
      continue;
    }
    let entry = table[code];
    if (previous === undefined) {
      if (entry === undefined) throw new Error("LZW: a first code outside the table");
      emit(entry);
      previous = entry;
      continue;
    }
    if (entry === undefined) {
      // The code being defined right now: the previous string and its own first byte.
      entry = new Uint8Array(previous.length + 1);
      entry.set(previous);
      entry[previous.length] = previous[0] as number;
    }
    emit(entry);
    const added = new Uint8Array(previous.length + 1);
    added.set(previous);
    added[previous.length] = entry[0] as number;
    table.push(added);
    previous = entry;
    // Early change: the code width grows one code before the table fills it.
    if (table.length + 1 >= 2 ** width && width < 12) width++;
  }
  return out.subarray(0, Math.min(written, expected));
}

/** GeoKeyDirectory (OGC 19-008r4 §7.1.4) as key → value, for keys held in the directory. */
function geoKeys(directory: readonly number[] | undefined): Map<number, number> {
  const keys = new Map<number, number>();
  if (directory === undefined) return keys;
  const count = directory[3] ?? 0;
  for (let k = 0; k < count; k++) {
    const [id, location, , value] = directory.slice(4 + k * 4, 8 + k * 4);
    // Location 0: the value is in the directory itself; other locations hold texts or doubles.
    if (id !== undefined && location === 0 && value !== undefined) keys.set(id, value);
  }
  return keys;
}
