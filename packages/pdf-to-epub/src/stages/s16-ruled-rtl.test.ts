import { expect, it } from "vitest";
import { line, page } from "../../test/lines.ts";
import type { FloatRegion, PathBox } from "../types.ts";
import { ruledRtlTables } from "./s16-ruled-rtl.ts";

function form() {
  const box = { x: 10, y: 10, width: 400, height: 570 };
  const f: FloatRegion = { id: "f", kind: "table", box, text: "", pageIndex: 0 };
  const lines = [line("فهرست", 250, 40)];
  const paths: PathBox[] = [];
  const rule = (x: number, y: number, width: number, height: number) =>
    paths.push({ box: { x, y, width, height }, stroke: true, fill: false });
  for (let y = 50; y < 110; y += 20) {
    for (const x of [30, 140, 250, 360]) rule(x, y, 0.5, 20);
    for (const x of [30, 140, 250]) rule(x, y, 110, 0.5);
    lines.push(line("یک", 50, y + 13), line("دو", 160, y + 13), line("نام", 290, y + 13));
  }
  for (const x of [30, 140, 250]) rule(x, 110, 110, 0.5);
  for (const l of lines) {
    l.dir = "rtl";
    l.float = "f";
    l.furniture = "float";
    for (const r of l.runs) r.style.bold = r.x >= 250;
  }
  return { p: page(0, lines, { paths }), f };
}
it("releases a heading and reads the rightmost cell first", () => {
  const { p, f } = form();
  const result = ruledRtlTables(p, f, 10);
  expect(result?.[0]?.grid?.rows[0]?.map((c) => c.lines[0]?.text)).toEqual(["نام", "دو", "یک"]);
  expect(p.lines[0]?.float).toBeUndefined();
});
it("leaves ambiguous forms intact", () => {
  for (const change of [
    ({ p }: ReturnType<typeof form>) => p.paths?.pop(),
    ({ p }: ReturnType<typeof form>) => {
      if (p.lines[1]) p.lines[1].dir = "ltr";
    },
    ({ p }: ReturnType<typeof form>) => p.lines.pop(),
  ]) {
    const data = form();
    change(data);
    expect(ruledRtlTables(data.p, data.f, 10)).toBeUndefined();
    expect(data.p.lines[0]?.float).toBe("f");
  }
});

import { placeFloats } from "./s16-floats.ts";

function choiceForm() {
  const data = form();
  const { p } = data;
  const l = line("سه", 90, 63);
  l.dir = "rtl";
  l.furniture = "float";
  l.float = "f";
  p.lines.splice(2, 0, l);
  for (const x of [68, 108])
    p.paths?.push({ box: { x, y: 55, width: 10, height: 10 }, stroke: true, fill: false });
  return data;
}
it("keeps an unpaired mark in the original picture", () => {
  const { p, f } = choiceForm();
  p.paths?.pop();
  expect(ruledRtlTables(p, f, 10)).toBeUndefined();
  expect(p.lines[0]?.float).toBe("f");
});
it("draws each original mark, or reverts to a single picture without orphan assets", async () => {
  for (const fail of [true, false]) {
    const { p, f } = choiceForm();
    const floats = ruledRtlTables(p, f, 10) ?? [];
    expect(floats[0]?.grid?.rows[0]?.[2]?.choices?.map((c) => c.label)).toEqual(["سه", "یک"]);
    let calls = 0;
    const r = await placeFloats({
      blocks: [],
      floats,
      bodySize: 10,
      columnWidth: () => 350,
      render: async () => {
        if (++calls === 2 && fail) return undefined;
        return { rgba: { width: 8, height: 8, data: new Uint8ClampedArray(8 * 8 * 4).fill(128) } };
      },
    });
    expect(r.blocks[0]?.kind === "figure" && !!r.blocks[0].grid).toBe(!fail);
    expect(Object.keys(r.images)).toHaveLength(fail ? 1 : 2);
    expect(r.bytes).toBe(Object.values(r.images).reduce((n, im) => n + im.bytes.length, 0));
    expect(Object.values(r.images).every((im) => im.href.endsWith(".png"))).toBe(true);
  }
});

it("leaves a filled square with no corresponding outline in the picture", () => {
  const { p, f } = form();
  p.paths?.push({ box: { x: 68, y: 55, width: 10, height: 10 }, stroke: false, fill: true });
  expect(ruledRtlTables(p, f, 10)).toBeUndefined();
});
