/**
 * The files of a ZIP archive (PKWARE APPNOTE 6.3: end of central directory, central directory,
 * local headers), stored or deflated, as Blender's Python `zipfile` writes them. No ZIP64,
 * no encryption: an import package is two files.
 */
import { inflateRawSync } from "node:zlib";

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
/** Unpacked size limit per file, against archives that expand without bound. */
const MAX_FILE = 512 * 1024 * 1024;

/** File name to contents, or why the archive cannot be read. */
export function readZip(
  bytes: Uint8Array,
): { ok: true; files: Map<string, Uint8Array> } | { ok: false; problem: string } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fail = (problem: string) => ({ ok: false as const, problem });
  let end = -1;
  for (let at = bytes.byteLength - 22; at >= Math.max(0, bytes.byteLength - 22 - 0xffff); at--) {
    if (view.getUint32(at, true) === EOCD) {
      end = at;
      break;
    }
  }
  if (end < 0) return fail("The package is not a ZIP archive.");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files = new Map<string, Uint8Array>();
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.byteLength || view.getUint32(at, true) !== CENTRAL) {
      return fail("The package's ZIP directory is damaged.");
    }
    const method = view.getUint16(at + 10, true);
    const compressed = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const extra = view.getUint16(at + 30, true);
    const comment = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + extra + comment;
    if (name.endsWith("/")) continue;
    if (local + 30 > bytes.byteLength || view.getUint32(local, true) !== LOCAL) {
      return fail(`${name}: damaged entry.`);
    }
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + compressed);
    if (size > MAX_FILE) return fail(`${name} is larger than ${MAX_FILE / 1024 / 1024} MB.`);
    if (method === 0) files.set(name, data);
    else if (method === 8) {
      try {
        files.set(name, new Uint8Array(inflateRawSync(data, { maxOutputLength: MAX_FILE })));
      } catch {
        return fail(`${name} cannot be unpacked.`);
      }
    } else return fail(`${name} uses an unsupported compression method.`);
  }
  return { ok: true, files };
}
