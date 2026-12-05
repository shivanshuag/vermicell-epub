import { describe, expect, it } from "vitest";
import { line, page } from "../../test/lines.ts";
import type { Block, FloatRegion } from "../types.ts";
import { textInPictures } from "./s17-quality.ts";

const title: Block = {
  kind: "heading",
  id: "h1",
  pageIndex: 0,
  level: 1,
  navLabel: "A short guide",
  chapterStart: true,
  source: "style",
  content: [{ kind: "text", text: "A short guide" }],
  box: { x: 60, y: 40, width: 200, height: 20 },
};
const figure = {
  id: "float-p0-1",
  pageIndex: 0,
  kind: "figure",
  box: { x: 40, y: 80, width: 340, height: 480 },
  text: "",
} as FloatRegion;
const pictured = (texts: string[]) =>
  page(
    0,
    texts.map((t, i) => ({ ...line(t, 50, 100 + 14 * i), float: figure.id })),
    { floats: [figure] },
  );

describe("a book that is its pictures (W-190)", () => {
  it("gives up when the prose is all inside a figure", () => {
    const prose = Array.from(
      { length: 12 },
      (_, i) => `your doctor can tell you whether you may work again in week ${i}`,
    );
    expect(textInPictures([title], [pictured(prose)])?.rule).toBe("W-190");
  });

  it("keeps a schedule or chart whose picture holds only cells and labels", () => {
    const cells = Array.from({ length: 60 }, (_, i) => `eight weeks dose ${i}`);
    expect(textInPictures([title], [pictured(cells)])).toBeUndefined();
  });
});

describe("a text table counts as kept text (W-190, changed in WP-H)", () => {
  const prose = Array.from(
    { length: 12 },
    (_, i) => `your doctor can tell you whether you may work again in week ${i}`,
  );
  const cell = (text: string) => ({ content: [{ kind: "text" as const, text }] });
  const table = (rows: number): Block => ({
    kind: "figure",
    id: "float-p1-1",
    pageIndex: 1,
    box: { x: 40, y: 80, width: 340, height: 480 },
    imageId: "",
    width: 1,
    alt: "",
    float: "table",
    table: true,
    grid: {
      head: 0,
      rows: Array.from({ length: rows }, (_, i) => [
        cell(`${i}`),
        cell(`the clinic opens again on the first working day of week ${i}`),
      ]),
    },
  });

  it("keeps a book whose other pages hold their table as text", () => {
    expect(textInPictures([title, table(12)], [pictured(prose)])).toBeUndefined();
  });

  it("still gives up when the table is only a few cells", () => {
    expect(textInPictures([title, table(1)], [pictured(prose)])?.rule).toBe("W-190");
  });
});
