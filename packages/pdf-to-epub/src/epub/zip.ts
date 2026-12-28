// A small ZIP reader and writer. Entries keep their compressed bytes, so a metadata update can
// copy every untouched file byte for byte without recompressing it (W-113). Every entry gets
// the same fixed timestamp (W-96).

import { deflateSync, inflateSync } from "fflate";

export interface ZipEntry {
  name: string;
  /** 0 stored, 8 deflated. */
  method: number;
  crc: number;
  size: number;
  /** The bytes as they sit in the archive. */
  raw: Uint8Array;
}

/** DOS date for 1980-01-01, the earliest a ZIP can hold; time 00:00:00. */
const DOS_DATE = (0 << 9) | (1 << 5) | 1;
const DOS_TIME = 0;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function entry(name: string, data: Uint8Array, compress = true): ZipEntry {
  const deflated = compress ? deflateSync(data, { level: 9 }) : undefined;
  const useDeflate = deflated !== undefined && deflated.length < data.length;
  return {
    name,
    method: useDeflate ? 8 : 0,
    crc: crc32(data),
    size: data.length,
    raw: useDeflate ? deflated : data,
  };
}

export function entryData(e: ZipEntry): Uint8Array {
  if (e.method === 0) return e.raw;
  if (e.method === 8) return inflateSync(e.raw, { out: new Uint8Array(e.size) });
  throw new Error(`${e.name}: unsupported ZIP compression method ${e.method}.`);
}

export function readZip(zip: Uint8Array): ZipEntry[] {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let end = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error("Not a ZIP file.");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const entries: ZipEntry[] = [];
  for (let n = 0; n < count; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error("The ZIP directory is damaged.");
    const method = view.getUint16(at + 10, true);
    const crc = view.getUint32(at + 16, true);
    const compressedSize = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = decoder.decode(zip.subarray(at + 46, at + 46 + nameLength));
    if (view.getUint32(local, true) !== 0x04034b50) throw new Error(`${name}: damaged ZIP entry.`);
    const dataStart =
      local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    entries.push({
      name,
      method,
      crc,
      size,
      raw: zip.subarray(dataStart, dataStart + compressedSize),
    });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

export function writeZip(entries: ZipEntry[]): Uint8Array {
  const parts = zipParts(entries);
  const bytes = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}

// W-2456: headers share storage. Entry data stays in its original buffer.
export function zipParts(entries: ZipEntry[]): Uint8Array[] {
  const parts: Uint8Array[] = [];
  const names = entries.map((e) => encoder.encode(e.name));
  const localSize = entries.reduce((n, _, i) => n + 30 + (names[i] as Uint8Array).length, 0);
  const centralSize = names.reduce((n, name) => n + 46 + name.length, 0);
  const out = new Uint8Array(localSize + centralSize + 22);
  const view = new DataView(out.buffer);
  const offsets: number[] = [];
  let bodyBytes = 0;
  let at = 0;
  entries.forEach((e, i) => {
    const name = names[i] as Uint8Array;
    offsets.push(at + bodyBytes);
    view.setUint32(at, 0x04034b50, true);
    view.setUint16(at + 4, 20, true);
    view.setUint16(at + 6, 0x0800, true); // UTF-8 names
    view.setUint16(at + 8, e.method, true);
    view.setUint16(at + 10, DOS_TIME, true);
    view.setUint16(at + 12, DOS_DATE, true);
    view.setUint32(at + 14, e.crc, true);
    view.setUint32(at + 18, e.raw.length, true);
    view.setUint32(at + 22, e.size, true);
    view.setUint16(at + 26, name.length, true);
    view.setUint16(at + 28, 0, true);
    out.set(name, at + 30);
    parts.push(out.subarray(at, at + 30 + name.length), e.raw);
    at += 30 + name.length;
    bodyBytes += e.raw.length;
  });
  const central = at;
  entries.forEach((e, i) => {
    const name = names[i] as Uint8Array;
    view.setUint32(at, 0x02014b50, true);
    view.setUint16(at + 4, 20, true);
    view.setUint16(at + 6, 20, true);
    view.setUint16(at + 8, 0x0800, true);
    view.setUint16(at + 10, e.method, true);
    view.setUint16(at + 12, DOS_TIME, true);
    view.setUint16(at + 14, DOS_DATE, true);
    view.setUint32(at + 16, e.crc, true);
    view.setUint32(at + 20, e.raw.length, true);
    view.setUint32(at + 24, e.size, true);
    view.setUint16(at + 28, name.length, true);
    view.setUint32(at + 42, offsets[i] as number, true);
    out.set(name, at + 46);
    at += 46 + name.length;
  });
  view.setUint32(at, 0x06054b50, true);
  view.setUint16(at + 8, entries.length, true);
  view.setUint16(at + 10, entries.length, true);
  view.setUint32(at + 12, at - central, true);
  view.setUint32(at + 16, central + bodyBytes, true);
  parts.push(out.subarray(central));
  return parts;
}

let table: Uint32Array | undefined;
export function crc32(bytes: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  // W-1257 (changed in WP-CY): an indexed loop; `for…of` over the bytes ran several times
  // slower, and every picture's bytes pass through here twice (its PNG chunk and its ZIP entry).
  const t = table;
  const n = bytes.length;
  let crc = -1;
  for (let i = 0; i < n; i++)
    crc = (t[(crc ^ (bytes[i] as number)) & 0xff] as number) ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}
