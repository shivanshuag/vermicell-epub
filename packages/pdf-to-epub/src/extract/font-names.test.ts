import { describe, expect, it } from "vitest";
import { greekCapitals, programNames } from "./font-names.ts";

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
/** A CFF index of short entries. */
const index = (entries: number[][]) => {
  if (!entries.length) return [0, 0];
  const offsets = [1];
  for (const e of entries) offsets.push((offsets.at(-1) as number) + e.length);
  return [0, entries.length, 1, ...offsets, ...entries.flat()];
};
const cff = (...names: string[]) => [
  ...[1, 0, 4, 1],
  ...index([ascii("ABCDEF+Maths")]),
  ...index([[0x8b, 0x0f]]),
  ...index(names.map(ascii)),
];
/** The same in an OpenType font of two tables. */
const openType = (table: number[]) => {
  const entry = (tag: string, at: number, length: number) => [
    ...ascii(tag),
    ...[0, 0, 0, 0, 0, 0, 0, at, 0, 0, 0, length],
  ];
  const head = [...ascii("OTTO"), 0, 2, 0, 0, 0, 0, 0, 0];
  return [...head, ...entry("cmap", 44, 0), ...entry("CFF ", 44, table.length), ...table];
};

describe("W-2296: the names in a font program", () => {
  it("reads a CFF table's own names, bare and in an OpenType font", () => {
    const table = cff("Medium", "beta", "Delta1");
    expect(programNames(new Uint8Array(table))).toEqual(["Medium", "beta", "Delta1"]);
    expect(programNames(new Uint8Array(openType(table)))).toEqual(["Medium", "beta", "Delta1"]);
  });

  it("reads a font that starts later in its buffer", () => {
    const bytes = new Uint8Array([9, 9, 9, ...openType(cff("Phi1"))]);
    expect(programNames(bytes.subarray(3))).toEqual(["Phi1"]);
  });

  it("gives nothing for other fonts and for a table cut short", () => {
    expect(programNames(new Uint8Array([0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]))).toEqual([]);
    expect(programNames(new Uint8Array(cff("Delta1").slice(0, 22)))).toEqual([]);
    expect(programNames(new Uint8Array())).toEqual([]);
  });

  it("knows the Greek capitals, in a font's other forms too", () => {
    expect(greekCapitals(["Medium", "beta", "Delta1", "Phi.alt", "Delta"])).toEqual(["Δ", "Φ"]);
    expect(greekCapitals(["Deltoid", "delta", "Pi12", "one", "constructor"])).toEqual([]);
  });
});
