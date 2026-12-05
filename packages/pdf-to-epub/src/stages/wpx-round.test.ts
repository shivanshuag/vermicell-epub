// WP-X round: no contents page after all (W-480), a maths letter is no word's first letter
// (W-481), close columns are measured by prose rows only (W-482).

import { describe, expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import { line as at, bodyText, line, page, run } from "../../test/lines.ts";
import type { Line, RawItem } from "../types.ts";
import { cleanRuns } from "./s2-characters.ts";
import { buildLines } from "./s3-lines.ts";
import { orderPage } from "./s6-reading-order.ts";
import { findContentsPages, linkContents } from "./s16-contents.ts";

describe("W-480 no contents page after all (WP-X)", () => {
  const on = (text: string, x: number, y: number, p = 1): Line => ({
    ...at(text, x, y, { pageIndex: p }),
  });
  // A form's numbered lines with dot leaders and the line number again at the right.
  const form = [3, 4, 8, 9, 10, 11, 12].map((n, i) =>
    on(`${n} Amount of the item on this line . . . . . . . . ${n}`, 60, 80 + 15 * i),
  );

  it("leaves an untitled page whose entries match and link nothing as text (should fire)", () => {
    const [contents] = findContentsPages([{ index: 1, lines: form, links: [] }]);
    expect(contents).toBeDefined();
    const out = linkContents(contents as never, [{ id: "h", pageIndex: 2, text: "Part II" }]);
    expect(out.notContents).toBe(true);
    expect(out.block).toBeUndefined();
  });

  it("keeps a titled contents page that matches nothing as a list (W-401, should not fire)", () => {
    const titled = [on("CONTENTS", 120, 50), ...form];
    const [contents] = findContentsPages([{ index: 1, lines: titled, links: [] }]);
    const out = linkContents(contents as never, [{ id: "h", pageIndex: 2, text: "Part II" }]);
    expect(out.notContents).toBeUndefined();
    expect(out.block?.kind).toBe("contents");
  });

  it("leaves a titled run over most of the book's pages as text (should fire)", () => {
    const pages = [0, 1, 2, 3].map((p) => ({
      index: p,
      lines: [
        ...(p === 0 ? [on("Contents", 120, 50, p)] : []),
        ...[0, 1, 2, 3, 4, 5].map((k) =>
          on(`Project number ${p}-${k} . . . . . . . . ${10 + k}`, 60, 80 + 15 * k, p),
        ),
      ],
      links: [],
    }));
    const [contents] = findContentsPages(pages);
    expect(contents?.pages).toEqual([0, 1, 2, 3]);
    const heads = [{ id: "h", pageIndex: 4, text: "Something else" }];
    expect(linkContents(contents as never, heads, { textPages: 5 }).notContents).toBe(true);
    // The same run in a book of forty pages is its contents.
    expect(linkContents(contents as never, heads, { textPages: 40 }).notContents).toBeUndefined();
  });
});

describe("W-481 a maths letter is no word's first letter (WP-X)", () => {
  const lines = (items: RawItem[]) => buildLines(cleanRuns(itemsPage(items)), 0);
  const body = [
    item("The body text of the page, set in its own size.", 50, 130),
    item("A second line of the body text on the page.", 50, 142),
  ];

  it("leaves a maths variable apart from its subscript (should not fire)", () => {
    const got = lines([
      item("𝐼", 50, 100, { size: 20 }),
      item("m]}", 60, 100, { size: 20 }),
      ...body,
    ]);
    expect(got.some((l) => l.text.startsWith("𝐼m"))).toBe(false);
  });

  it("leaves a letter apart from a line that starts below its baseline (should not fire)", () => {
    const got = lines([
      item("K", 50, 100, { size: 20 }),
      item("iCad files", 60, 104, { size: 20 }),
      ...body,
    ]);
    expect(got.map((l) => l.text)).not.toContain("KiCad files");
  });

  it("still puts a heading's first letter back on its word (W-443, should fire)", () => {
    const got = lines([
      item("K", 50, 100, { size: 20 }),
      item("iCad files", 60, 100, { size: 20 }),
      ...body,
    ]);
    expect(got.map((l) => l.text)).toContain("KiCad files");
  });
});

describe("W-482 close columns are measured by prose rows only (WP-X)", () => {
  // As W-421's test: rows S3 built as one line of two runs, 8 pt apart at 9.5 pt.
  const rows = (left: (k: number) => string, right: (k: number) => string) =>
    Array.from({ length: 12 }, (_, k) => {
      const y = 100 + 10.5 * k;
      const end = k === 4 ? 202 : 200.5;
      const a = run(left(k), 50, y, { size: 9.5, width: end - 50 });
      const b = run(right(k), 208.5, y, { size: 9.5, width: 140 });
      return line("", 50, y, { runs: [a, b] });
    });

  it("reads two justified columns of prose one after the other (W-421, should fire)", () => {
    const layout = orderPage(
      page(
        0,
        rows(
          (k) => bodyText(0, k, 30),
          (k) => bodyText(1, k, 30),
        ),
      ),
    );
    expect(layout.columns).toBe(2);
  });

  it("keeps a table's rows whole when numbers meet the gap (should not fire)", () => {
    const layout = orderPage(
      page(
        0,
        rows(
          (k) => `s = ${k}, t = ${k + 1} .869 .263 .87${k}`,
          (k) => `.80${k} .953 .945 .771`,
        ),
      ),
    );
    expect(layout.columns).toBe(1);
  });
});
