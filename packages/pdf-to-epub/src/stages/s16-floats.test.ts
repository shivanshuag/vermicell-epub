import { describe, expect, it } from "vitest";
import { bodyText, line, page, run } from "../../test/lines.ts";
import type { Block, Line, PageLines, PathBox } from "../types.ts";
import {
  chartLines,
  cropBox,
  detectFloats,
  detectPageFloats,
  floatMetrics,
  isDisplayType,
  outsideFloats,
  strayMathChars,
} from "./s16-floats.ts";
import { destinationHref } from "./s18-links.ts";

/** Prose lines of 64 characters (320pt wide at 10pt) from baseline y, 12pt apart. */
const prose = (pageIndex: number, from: number, n: number, y: number): Line[] =>
  Array.from({ length: n }, (_, k) =>
    line(bodyText(pageIndex, from + k, 64).padEnd(64, "x"), 50, y + 12 * k),
  );

const rule = (x: number, y: number, width: number): PathBox => ({
  box: { x, y, width, height: 0.5 },
  stroke: true,
  fill: false,
});

function metrics(p: PageLines) {
  return floatMetrics([p]);
}

describe("W-114 float regions (changed in paper round)", () => {
  it("keeps the narrow last column of a ruled table in its rows (W-1854)", () => {
    function read(values: string[], ends = [240, 254, 313], score = true) {
      const cells = values.flatMap((value, i) => {
        const y = 250 + 12 * i;
        return [
          line(i ? `Row ${i}` : "Variable", 80, y),
          ...(score ? [line(i ? `${i}.25` : "Score", 200, y)] : []),
          ...(value ? [line(value, 328, y)] : []),
        ];
      });
      const caption = line("Table 1: Results on the test set.", 50, 230);
      const p = page(0, [...prose(0, 0, 14, 60), caption, ...cells, ...prose(0, 20, 10, 340)], {
        paths: [
          ...[240, 254, 313].map((y) => rule(70, y, 255)),
          ...ends.map((y) => rule(325, y, 25)),
        ],
      });
      const f = detectPageFloats(p, metrics(p)).find((f) => f.kind === "table");
      return f?.grid?.rows.map((row) => row.map((cell) => cell.lines.map((l) => l.text).join("")));
    }
    const values = ["P", ".21", "", ".31", ".42", ".61"];
    expect(read(values)?.map((row) => row[2])).toEqual(values);
    expect(read(values, [240, 254, 278, 313])?.[0]).toEqual(["Variable", "Score"]);
    expect(read(values, [240])?.[0]).toEqual(["Variable", "Score"]);
    expect(read(["A", "B", "C", "D", "E", "F"])?.[0]).toEqual(["Variable", "Score"]);
    expect(read(values, undefined, false)?.map((row) => row[1])).toEqual(values);
  });

  it("keeps stacked tables separate when their labels have a painted background (W-114)", () => {
    const labels = [210, 338].map((y, i) => line(`Table ${i + 1}`, 73, y));
    const cells = labels.flatMap(({ baseline: y }, i) => [
      line("Scores by treatment.", 70, y + 12),
      ...[0, 1, 2, 3, 4].flatMap((r) => [
        line(`Group ${r}`, 70, y + 34 + r * 12),
        ...(i === 0 ? [line(`${r}.50`, 190, y + 34 + r * 12)] : []),
        line(`.${r}2`, 328, y + 34 + r * 12),
      ]),
    ]);
    const paths = labels.flatMap(({ baseline: y }, i) => [
      rule(70, y - 10, 280),
      { ...rule(70, y - 4, 41), strokeWidth: 12 },
      ...[y + 23, y + 38, y + 90].flatMap((row) =>
        i === 0 ? [rule(70, row, 280)] : [rule(70, row, 255), rule(325, row, 25)],
      ),
    ]);
    const p = page(
      0,
      [...prose(0, 0, 12, 45), ...labels, ...cells, ...prose(0, 20, 10, 460)].sort(
        (a, b) => a.baseline - b.baseline,
      ),
      { paths },
    );
    const tables = detectPageFloats(p, metrics(p)).filter((f) => f.kind === "table");
    expect(tables.map((f) => f.caption?.[0]?.text)).toEqual(["Table 1", "Table 2"]);
    expect(tables[1]?.grid?.rows.at(-1)?.at(-1)?.lines[0]?.text).toBe(".42");
  });

  it("finds a ruled table under its caption and keeps the caption as text", () => {
    const cells = [0, 1, 2, 3].map((r) => [
      line(`Row ${r}`, 80, 262 + 12 * r),
      line(`${r}.25`, 200, 262 + 12 * r),
      line(`${r}.50`, 300, 262 + 12 * r),
    ]);
    const caption = line("Table 1: Results on the test set.", 50, 230);
    const p = page(
      0,
      [...prose(0, 0, 14, 60), caption, ...cells.flat(), ...prose(0, 20, 10, 330)],
      {
        paths: [rule(70, 240, 280), rule(70, 252, 280), rule(70, 302, 280)],
      },
    );
    const floats = detectPageFloats(p, metrics(p));
    const table = floats.find((f) => f.kind === "table");
    expect(table).toBeDefined();
    expect(table?.caption?.[0]?.text).toMatch(/^Table 1/);
    for (const l of cells.flat()) {
      const got = p.lines.find((x) => x.text === l.text && x.baseline === l.baseline);
      expect(got?.furniture).toBe("float");
    }
    expect(p.lines.find((x) => x.text === caption.text)?.furniture).toBeUndefined();
    // Prose lines stay body text.
    expect(p.lines.filter((l) => !l.furniture).length).toBeGreaterThanOrEqual(25);
  });

  it("makes an inset display equation with its number a picture and keeps the number", () => {
    const eq = line("E = m c 2", 180, 250, { row: 250 });
    const no = line("(3)", 350, 250, { row: 250 });
    const p = page(0, [...prose(0, 0, 14, 60), eq, no, ...prose(0, 20, 14, 270)]);
    const floats = detectPageFloats(p, metrics(p));
    const e = floats.find((f) => f.kind === "equation");
    expect(e).toBeDefined();
    expect(e?.number).toBe("3");
    expect(e?.box.x).toBeLessThanOrEqual(180);
  });

  describe("W-2280 (WP-HC) a numbered display set flush with its column", () => {
    const maths = { bold: false, italic: true, mono: false, smallCaps: false, math: true };
    const build = (text: string, style?: typeof maths) => {
      const eq = line(text, 50, 250, { row: 250, ...(style ? { style } : {}) });
      const no = line("(11)", 350, 250, { row: 250 });
      const p = page(0, [...prose(0, 0, 14, 60), eq, no, ...prose(0, 20, 14, 270)]);
      return detectPageFloats(p, metrics(p)).find((f) => f.kind === "equation");
    };
    it("is a display with its number (should fire)", () => {
      expect(build("𝑣 + 𝛿𝜔 𝑣 + 𝜔2𝑣 + 𝛾𝑝𝑎 = 𝑎𝑣2 + 𝑏", maths)?.number).toBe("11");
    });
    it("leaves a flush line of prose ending in a number as text (should not fire)", () => {
      expect(build("as was shown in the derivation of")).toBeUndefined();
    });
  });

  it("takes a number set level with a fraction bar, on its own row, as the display's", () => {
    const maths = { bold: false, italic: true, mono: false, smallCaps: false, math: true };
    const top = line("∂ρ + ∂σ + ∂τ", 180, 246, { row: 246, style: maths });
    const no = line("(4)", 350, 252, { row: 252 });
    const bottomRow = line("∂t ∂s", 190, 258, { row: 258, style: maths });
    const bar: PathBox = {
      box: { x: 178, y: 248, width: 30, height: 0.4 },
      stroke: true,
      fill: false,
    };
    const p = page(0, [...prose(0, 0, 14, 60), top, no, bottomRow, ...prose(0, 20, 14, 280)], {
      paths: [bar],
    });
    const e = detectPageFloats(p, metrics(p)).find((f) => f.kind === "equation");
    expect(e?.number).toBe("4");
    expect(p.lines.find((l) => l.text === "(4)")?.furniture).toBe("float");
  });

  it("makes one picture of two displays side by side on a row (W-92, WP-Q)", () => {
    const maths = { bold: false, italic: true, mono: false, smallCaps: false, math: true };
    const lhs = line("m(F) =", 150, 250, { row: 250, style: maths });
    const top = line("n − 2 ∑ α", 186, 244, { row: 244, style: maths });
    const bot = line("k − 1 ∑ β", 186, 256, { row: 256, style: maths });
    const p = page(0, [...prose(0, 0, 14, 60), lhs, top, bot, ...prose(0, 20, 14, 280)]);
    const eqs = detectPageFloats(p, metrics(p)).filter((f) => f.kind === "equation");
    expect(eqs).toHaveLength(1);
    expect(eqs[0]?.box.x).toBeLessThanOrEqual(150);
  });

  it("takes a stray script just past a display's end into it (W-92, WP-Q)", () => {
    const maths = { bold: false, italic: true, mono: false, smallCaps: false, math: true };
    const d = line("K = ∑ c x + y", 160, 250, { row: 250, style: maths });
    const p = page(0, [...prose(0, 0, 14, 60), d, ...prose(0, 20, 14, 280)]);
    const i = { ...line("i", 0, 256, { row: 256, style: maths }), size: 7 };
    i.box = { x: d.box.x + d.box.width + 2, y: 249, width: 4, height: 6 };
    p.lines.push(i);
    const eqs = detectPageFloats(p, metrics(p)).filter((f) => f.kind === "equation");
    expect(eqs).toHaveLength(1);
    expect(i.furniture).toBe("float");
  });

  it("leaves a plain prose page alone", () => {
    const p = page(0, prose(0, 0, 40, 60));
    expect(detectPageFloats(p, metrics(p))).toEqual([]);
    expect(p.lines.every((l) => !l.furniture)).toBe(true);
  });

  it("groups a plot's paths and tick labels into one figure with its caption", () => {
    const paths: PathBox[] = [
      { box: { x: 90, y: 230, width: 240, height: 0.5 }, stroke: true, fill: false },
      { box: { x: 90, y: 230, width: 0.5, height: 120 }, stroke: true, fill: false },
      ...Array.from({ length: 8 }, (_, i) => ({
        box: { x: 100 + 28 * i, y: 240 + ((i * 13) % 90), width: 28, height: 10 },
        stroke: true,
        fill: false,
      })),
    ];
    const labels = [line("0", 80, 352), line("0.5", 200, 352), line("1", 320, 352)];
    const caption = line("Figure 2: Loss against steps.", 50, 375);
    const p = page(0, [...prose(0, 0, 13, 60), ...labels, caption, ...prose(0, 20, 14, 400)], {
      paths,
    });
    const floats = detectPageFloats(p, metrics(p));
    const fig = floats.find((f) => f.kind === "figure");
    expect(fig).toBeDefined();
    expect(fig?.caption?.[0]?.text).toMatch(/^Figure 2/);
    expect(
      p.lines
        .filter((l) => labels.some((x) => x.text === l.text && x.baseline === l.baseline))
        .every((l) => l.furniture === "float"),
    ).toBe(true);
    // An image inside the figure is drawn by the figure, not again on its own.
    const inside = { box: { x: 100, y: 240, width: 50, height: 50 } };
    const outside = { box: { x: 50, y: 500, width: 50, height: 50 } };
    expect(outsideFloats([inside, outside] as never, floats)).toEqual([outside]);
  });
});

describe("W-92 maths left outside sentences (changed in WP-Q)", () => {
  const maths = { bold: false, italic: true, mono: false, smallCaps: false, math: true };
  /** A line of prose words around an inline formula in a maths font. */
  const inline = (y: number) =>
    line("", 50, y, {
      runs: [
        run("such that the norm", 50, y),
        run("∥x∥ ≤ ∑ αᵢ", 150, y, { style: maths }),
        run("holds for every", 210, y),
      ],
    });
  /** A piece of a display the crop missed: a sum's limits, alone on its line. */
  const piece = (y: number) => line("∑ n→∞ ∥ ∈", 200, y, { style: maths });

  it("counts a maths line with no prose, and not inline maths in a sentence", () => {
    expect(strayMathChars(inline(100), {})).toBe(0);
    expect(strayMathChars(piece(100), {})).toBeGreaterThan(0);
    // One prose word ("Let") is no sentence.
    const let1 = line("", 50, 100, {
      runs: [run("Let", 50, 100), run("s, t ∈ [0, T], α ∈ ∑", 70, 100, { style: maths })],
    });
    expect(strayMathChars(let1, {})).toBeGreaterThan(0);
  });

  it("does not call a page of inline maths maths-heavy, but does one of stray pieces", () => {
    const tri = { triage: { kind: "text" } } as never;
    const inlinePage = page(
      0,
      Array.from({ length: 30 }, (_, k) => inline(60 + 12 * k)),
      tri,
    );
    const strayPage = page(
      1,
      [...prose(1, 0, 10, 60), ...Array.from({ length: 10 }, (_, k) => piece(200 + 12 * k))],
      tri,
    );
    const r = detectFloats([inlinePage, strayPage], { render: false });
    expect(r.textPages).toBe(2);
    expect(r.mathPages).toBe(1);
  });
});

describe("W-180 maths pieces drawn in a sentence's row, W-181 the book's share (WP-P)", () => {
  const maths = { bold: false, italic: true, mono: false, smallCaps: false, math: true };
  const tri = { triage: { kind: "text" } } as never;
  /** A sentence with a hat or script of its inline maths set as a line of its own beside it. */
  const rowWithPiece = (y: number): Line[] => {
    const text = prose(0, 0, 1, y)[0] as Line;
    const at = text.box.x + text.box.width - 20;
    return [text, line("θ̂θ", at, y - 2, { style: maths })];
  };

  it("does not count a maths piece level with the sentence it belongs to", () => {
    const lines = Array.from({ length: 12 }, (_, k) => rowWithPiece(60 + 12 * k)).flat();
    const r = detectFloats([page(0, lines, tri)], { render: false });
    expect(r.mathPages).toBe(0);
  });

  it("still counts the same piece on a row of its own (should fire)", () => {
    const lines = Array.from({ length: 12 }, (_, k) => {
      const [text, piece] = rowWithPiece(60 + 24 * k) as [Line, Line];
      return [text, line(piece.text, piece.box.x, piece.baseline + 12, { style: maths })];
    }).flat();
    const r = detectFloats([page(0, lines, tri)], { render: false });
    expect(r.mathPages).toBe(1);
  });

  it("gives the stray maths' share of the book's text", () => {
    const piece = (y: number) => line("∑ n→∞ ∥ ∈", 200, y, { style: maths });
    const heavy = page(0, [...prose(0, 0, 4, 60), piece(200), piece(212)], tri);
    const plain = page(1, prose(1, 0, 30, 60), tri);
    const r = detectFloats([heavy, plain], { render: false });
    expect(r.mathPages).toBe(1);
    expect(r.strayShare).toBeGreaterThan(0);
    expect(r.strayShare).toBeLessThan(0.05);
  });
});

describe("W-92 maths running on in a justified paragraph (changed in WP-M)", () => {
  const maths = { bold: false, italic: true, mono: false, smallCaps: false, math: true };
  const tri = { triage: { kind: "text" } } as never;
  /** "space U = Hk(T3, R), Y0 = φ(·), …": one prose word, then maths to the given right edge. */
  const mathLine = (y: number, x: number, right: number) =>
    line("", x, y, {
      runs: [
        run("space", x, y),
        run("U = Hᵏ(T³, ℝ), Y₀ = φ(·), H ∈ (¼, ⅓], α ∈ (¼, H) ∈", x + 30, y, {
          style: maths,
          width: right - x - 30,
        }),
      ],
    });
  const pageOf = (x: number, right: number) => {
    const lines: Line[] = [];
    for (let k = 0; k < 16; k++) {
      const y = 60 + 12 * k;
      lines.push(k % 2 ? mathLine(y, x, right) : (prose(0, k, 1, y)[0] as Line));
    }
    return page(0, lines, tri);
  };

  it("does not count a maths line that fills the column between sentences", () => {
    // The prose lines run 50 to 370–385; the frame is their union.
    expect(detectFloats([pageOf(50, 385)], { render: false }).mathPages).toBe(0);
  });

  it("still counts the same maths set apart, centred in the column (should fire)", () => {
    expect(detectFloats([pageOf(120, 300)], { render: false }).mathPages).toBe(1);
  });
});

describe("W-2290 words of the maths alphabets and maths in a sentence", () => {
  const maths = { bold: false, italic: true, mono: false, smallCaps: false, math: true };

  it("takes a full-width formula of quantities' names into its fraction's display", () => {
    const formula = (text: string) => {
      const over = line("𝑇𝑜𝑡𝑎𝑙 ( ) 61 ( ) 24", 110, 243, { row: 243, width: 200, style: maths });
      const row = line(text, 50, 251, { row: 251, width: 316, style: maths });
      const p = page(0, [...prose(0, 0, 14, 60), over, row, ...prose(0, 20, 14, 280)]);
      detectPageFloats(p, metrics(p));
      return p.lines.find((l) => l.text === text)?.furniture;
    };
    expect(formula("𝐺𝑎𝑖𝑛 = 1 − 𝐿𝑜𝑠𝑠𝑒𝑠 − 𝐷𝑖𝑟𝑒𝑐𝑡 × 𝑅𝑎𝑡𝑖𝑜 = 1.28 𝑘𝑔")).toBe("float");
    // the same row in words of prose is a sentence's
    expect(formula("where = 1 − the losses − direct × ratio = 1.28 kg")).toBeUndefined();
  });

  it("leaves a line of a paragraph that is mostly a formula in its sentence", () => {
    const text = "2026; 𝑀 ± 𝑆𝐷 = 26.0 ± 4.3 y; 24 women) participated after";
    // the right one of two columns, under text as wide as both
    const column = (x: number, from: number, y: number, n: number) =>
      Array.from({ length: n }, (_, k) =>
        line(bodyText(0, from + k, 30), x, y + 12 * k, { width: 150 }),
      );
    const equations = (row: Line, after = column(220, 60, 282, 2)) => {
      const left = column(50, 20, 240, 5);
      const right = [...column(220, 40, 246, 2), row, ...after];
      // S3 cuts the right column's lines from the left's at the gutter
      for (const l of right) l.tabBefore = true;
      const p = page(0, [...prose(0, 0, 14, 60), ...left, ...right]);
      return detectPageFloats(p, metrics(p)).filter((f) => f.kind === "equation");
    };
    expect(equations(line(text, 220, 270, { width: 150, style: maths }))).toEqual([]);
    // set in from the lines over and under it, it is a display
    expect(equations(line(text, 235, 270, { width: 120, style: maths }))).toHaveLength(1);
    // a line of maths after it is of the paragraph too, by the first
    const row = (y: number) => line(text, 220, y, { width: 150, style: maths });
    const more = line("(𝑡 = 5.0, 𝑝 = 4.7×10−7) and", 220, 282, { width: 150, style: maths });
    expect(equations(row(270), [more, line("were given here", 220, 294)])).toEqual([]);
    // two line pitches away it is set off
    expect(equations(row(282), column(220, 60, 306, 2))).toHaveLength(1);
  });

  it("draws two displays with a line of prose between them apart, however tall their font", () => {
    const tall = (text: string, y: number) => {
      const l = line(text, 90, y, { width: 150, style: maths });
      l.box = { ...l.box, y: y - 36, height: 66 };
      return l;
    };
    const drawn = (middle: Line[]) => {
      const rows = [tall("𝑆 = {𝑎 + 𝑏} × 𝑐", 250), ...middle, tall("𝑇 = {𝑑 + 𝑒} × 𝑓", 310)];
      const p = page(0, [...prose(0, 0, 14, 60), ...rows, ...prose(0, 20, 14, 342)]);
      return detectPageFloats(p, metrics(p)).filter((f) => f.kind === "equation");
    };
    const between = [
      line("denote the set of the values by", 50, 274),
      line("the run and the", 50, 286),
    ];
    expect(drawn(between)).toHaveLength(2);
    // "with" alone on its line parts them too
    expect(drawn([line("with", 50, 280)])).toHaveLength(2);
    // with nothing between them they are one
    expect(drawn([])).toHaveLength(1);
  });

  it("keeps a display whole beside another column's short line", () => {
    const row = (text: string, y: number) => {
      const l = line(text, 340, y, { width: 120, style: maths });
      l.box = { ...l.box, y: l.box.y - 12, height: l.box.height + 16 };
      return l;
    };
    const column = (x: number, from: number, y: number, n: number) =>
      Array.from({ length: n }, (_, k) =>
        line(bodyText(0, from + k, 44), x, y + 12 * k, { width: 220 }),
      );
    const left = [...column(50, 0, 60, 20), line("have that", 50, 300, { width: 40 })];
    const rows = [row("𝑆(𝑎) = {𝑎 + 𝑏} × 𝑐", 288), row("= 𝐷(𝑎) + 𝑒 × 𝑓", 312)];
    const right = [...column(300, 40, 60, 17), ...rows, ...column(300, 60, 340, 12)];
    const p = page(0, [...left, ...column(50, 80, 324, 12), ...right]);
    const found = detectPageFloats(p, metrics(p)).filter((f) => f.kind === "equation");
    expect(found).toHaveLength(1);
  });

  it("keeps a fraction whole that ends a sentence's line", () => {
    const over = line("𝑇 + 𝑆", 200, 273, { width: 40, style: maths });
    const under = line("𝐿 + 𝑅", 200, 287, { width: 40, style: maths });
    const row = line("for all of the times after", 50, 280, { width: 130 });
    const p = page(0, [...prose(0, 0, 14, 60), over, row, under, ...prose(0, 20, 14, 310)]);
    const found = detectPageFloats(p, metrics(p)).filter((f) => f.kind === "equation");
    expect(found.length).toBeLessThanOrEqual(1);
  });

  // A brace whose font hangs its glyph from a baseline a row over the rows it holds.
  const bracedPage = (over: string, x: number, width: number, end = "") => {
    const brace = line("⎫", 230, 247, { width: 8, style: maths });
    brace.box = { ...brace.box, y: 240, height: 45 };
    brace.runs = brace.runs.map((r) => ({ ...r, y: 240, height: 45 }));
    const rows = [0, 1, 2].map((k) =>
      line(`|𝑎${k}(𝑡)| + |𝑏(𝑡)| = 𝑐`, 120, 254 + 14 * k, { width: 100, style: maths }),
    );
    const text = line(over, x, 230, { width });
    const last = line("where the sum of all of them is at most", 50, 298, { width: 180 });
    const script = run("ℝ3", 232, 299, { style: maths, size: 7, script: "sub" });
    const under = end
      ? line("", 50, 298, { runs: [...last.runs, script, run(end, 242, 298)], row: last.row })
      : last;
    return page(0, [...prose(0, 0, 14, 60), text, brace, ...rows, under, ...prose(0, 20, 14, 316)]);
  };
  const drawn = (p: PageLines) => {
    detectPageFloats(p, metrics(p));
    return p.lines.filter((l) => l.furniture === "float").map((l) => l.text);
  };

  it("keeps the sentence over a display's brace as text, and the brace with its rows", () => {
    const got = drawn(bracedPage("𝑈(𝑡) = 𝑒𝐹 and 𝑢 = 𝑖(𝑈). Then there is 𝐶 such that", 50, 300));
    expect(got.join(" ")).not.toMatch(/Then there/);
    expect(got.join(" ")).toMatch(/⎫/);
    expect(got.filter((t) => /𝑏/u.test(t))).toHaveLength(3);
  });

  it("keeps a source URL over a brace out of the equation", () => {
    const url = "https://example.org/10.1234/collection.001.g002";
    const got = drawn(bracedPage(url, 50, 220));
    expect(got).not.toContain(url);
    expect(got.join(" ")).toMatch(/⎫/);
    expect(got.filter((t) => /𝑏/u.test(t))).toHaveLength(3);
  });

  it("keeps a sentence's last script and full stop out of the display over it", () => {
    const p = bracedPage("and so we have", 50, 80, ".");
    expect(drawn(p).join(" ")).not.toMatch(/ℝ/u);
    expect(p.lines.filter((l) => !l.furniture).some((l) => /most.*ℝ3.*\./u.test(l.text))).toBe(
      true,
    );
  });

  it("stops a display's crop at the page's foot, however tall its font", () => {
    const row = line("𝑆 = {𝑎 + 𝑏} × 𝑐", 90, 700, { width: 150, style: maths });
    row.box = { ...row.box, y: 664, height: 88 };
    row.float = "float-p0-1";
    const foot = line("1 3", 90, 750);
    foot.furniture = "page-number";
    const f = { id: "float-p0-1", pageIndex: 0, kind: "equation" as const, box: row.box, text: "" };
    const low = (p: PageLines) => {
      const c = cropBox(f, p, 10);
      return c.y + c.height;
    };
    expect(low(page(0, [row, foot]))).toBeLessThanOrEqual(foot.box.y + 1);
    expect(low(page(0, [row]))).toBeGreaterThan(750);
  });
});

describe("W-92 a display's big bracket under a line of text (changed in WP-M)", () => {
  const maths = { bold: false, italic: true, mono: false, smallCaps: false, math: true };
  // "M0 = M0(K1) ∈ N such that we have", then a display opening with a big TeX bracket: its
  // glyph hangs from a baseline 9 pt over the row's, just under the text line.
  const pageWith = (height: number) => {
    const lead = line("M0 = M0(K1) in N such that we have", 50, 236);
    const bracket = run("(", 160, 245, { style: maths, size: 10 });
    bracket.y = 237;
    bracket.height = height;
    const row = run("Y + Θ dx ≤ K ) ≥ 1/2", 170, 258, { style: maths });
    const display = line("", 160, 258, { runs: [bracket, row], row: 258 });
    return page(0, [...prose(0, 0, 14, 60), lead, display, ...prose(0, 20, 14, 290)]);
  };
  const eqs = (p: PageLines) =>
    detectPageFloats(p, metrics(p)).filter((f) => f.kind === "equation");

  it("draws the display when only its hanging bracket meets the text's line", () => {
    expect(eqs(pageWith(40))).toHaveLength(1);
  });

  it("still keeps the display as text when a sign of its own size meets it (should fire)", () => {
    expect(eqs(pageWith(10))).toHaveLength(0);
  });
});

describe("W-270 a display wider than a frame of displays", () => {
  const maths = { bold: false, italic: true, mono: false, smallCaps: false, math: true };
  // Three displays of body size, 240 pt wide, make a frame (200–440) of their own, past the
  // prose's right edge (about 400); a wider display row (150–470) under them sticks out of it
  // on both sides.
  const stacked = (y: number) =>
    line("m = N ∑ w ℓ + x y z = 1 ".repeat(2), 200, y, { style: maths });
  const wide = line("m11 = N ∑ w1ℓ2, m22 = N ∑ w2ℓ2, m12 = N ∑ w1ℓw2ℓ.".padEnd(64, " "), 150, 300, {
    style: maths,
  });

  it("measures the row against the frame that holds it whole and draws it", () => {
    const p = page(0, [
      ...prose(0, 0, 10, 60),
      stacked(200),
      ...prose(0, 10, 1, 220),
      stacked(240),
      ...prose(0, 11, 1, 260),
      stacked(280),
      wide,
      ...prose(0, 20, 10, 330),
    ]);
    const eqs = detectPageFloats(p, metrics(p)).filter((f) => f.kind === "equation");
    expect(eqs.some((f) => f.box.x <= 150 && f.box.x + f.box.width >= 460)).toBe(true);
  });
});

describe("W-114 / W-27 tinted and framed text (WP-B)", () => {
  const fill = (x: number, y: number, width: number, height: number): PathBox => ({
    box: { x, y, width, height },
    stroke: false,
    fill: true,
  });
  const edge = (x: number, y: number, width: number, height: number): PathBox => ({
    box: { x, y, width, height },
    stroke: true,
    fill: false,
  });

  it("reads a shaded panel of prose as text, not as a figure", () => {
    const inside = prose(0, 30, 4, 250);
    const p = page(0, [...prose(0, 0, 14, 60), ...inside, ...prose(0, 40, 12, 310)], {
      paths: [
        fill(44, 240, 332, 52),
        edge(44, 240, 332, 1),
        edge(44, 291, 332, 1),
        edge(44, 240, 1, 52),
        edge(375, 240, 1, 52),
        edge(44, 240, 3, 3),
      ],
    });
    const floats = detectPageFloats(p, metrics(p));
    expect(floats).toEqual([]);
    for (const l of inside)
      expect(p.lines.find((x) => x.text === l.text)?.furniture).toBeUndefined();
  });

  it("reads a thin frame round prose as an aside, not as a figure", () => {
    const inside = prose(0, 30, 4, 250);
    const p = page(0, [...prose(0, 0, 14, 60), ...inside, ...prose(0, 40, 12, 310)], {
      paths: [
        edge(44, 240, 332, 1),
        edge(44, 291, 332, 1),
        edge(44, 240, 1, 52),
        edge(375, 240, 1, 52),
      ],
    });
    expect(detectPageFloats(p, metrics(p))).toEqual([]);
  });

  it("still takes a shaded plot (bars on the fill) as a figure", () => {
    const bars = Array.from({ length: 8 }, (_, i) =>
      edge(100 + 28 * i, 240 + ((i * 13) % 90), 28, 10),
    );
    const labels = [line("0", 80, 352), line("0.5", 200, 352), line("1", 320, 352)];
    const caption = line("Figure 2: Loss against steps.", 50, 375);
    const p = page(0, [...prose(0, 0, 13, 60), ...labels, caption, ...prose(0, 20, 14, 400)], {
      paths: [fill(70, 225, 280, 135), ...bars],
    });
    expect(detectPageFloats(p, metrics(p)).some((f) => f.kind === "figure")).toBe(true);
  });

  // A journal paper whose tables are cell fills stacked in columns; the first column's fill holds
  // a row of short cells (name, year, count, type), the last a few wrapped lines. Read as text
  // tints, ten pages of 9 pt table lines became body text; the body size fell 10 -> 9, page 3
  // read as one column and its two columns' lines interleaved. The cells must stay a float.
  it("keeps a table of stacked shaded cells as a float (the stacked-fill interleave)", () => {
    const sz = { size: 9 };
    const cellLines: Line[] = [];
    const cells: PathBox[] = [];
    const rows = [
      [84, 19.5],
      [104, 41],
      [145, 118],
      [263, 217],
      [480, 129],
    ] as const;
    rows.forEach(([y, h], r) => {
      cells.push(fill(62, y, 278, h), fill(340, y, 98, h), fill(438, y, 107, h));
      const b = y + 13;
      cellLines.push(
        line(`Author${r}`, 68, b, sz),
        line(`${2016 + r}`, 120, b, sz),
        line(`${100 + r} (${20 + r})`, 147, b, sz),
        line("NR", 238, b, sz),
        line(`${40 + r}.4 (6${r}.7)`, 345, b, sz),
      );
      for (let k = 0; b + 11 * k < y + h - 4; k++)
        cellLines.push(line(`outcome ${r} line ${k} of the cell`, 449, b + 11 * k, sz));
    });
    const caption = line("Table 2. Continued", 62, 79, sz);
    const p = page(0, [caption, ...cellLines], { width: 595, height: 794, paths: cells });
    expect(detectPageFloats(p, metrics(p)).some((f) => f.kind === "table")).toBe(true);
    for (const l of cellLines)
      expect(p.lines.find((x) => x.text === l.text)?.furniture).toBe("float");
  });

  it("keeps a shaded table header row (three cells on one baseline) in its table", () => {
    const head = [line("Vaccine", 80, 262), line("Age", 200, 262), line("Dose", 300, 262)];
    const cells = [1, 2, 3, 4].map((r) => [
      line(`Row ${r}`, 80, 262 + 12 * r),
      line(`${r}.25`, 200, 262 + 12 * r),
      line(`${r}.50`, 300, 262 + 12 * r),
    ]);
    const caption = line("Table 1: Doses by age.", 50, 230);
    const all = [
      ...prose(0, 0, 14, 60),
      caption,
      ...head,
      ...cells.flat(),
      ...prose(0, 20, 10, 340),
    ];
    const p = page(0, all, {
      paths: [fill(70, 240, 280, 26), rule(70, 240, 280), rule(70, 266, 280), rule(70, 314, 280)],
    });
    expect(detectPageFloats(p, metrics(p)).some((f) => f.kind === "table")).toBe(true);
    for (const l of head) expect(p.lines.find((x) => x.text === l.text)?.furniture).toBe("float");
  });
});

describe("W-114 display type over a backdrop (changed in WP-F3)", () => {
  // A chapter opener's banner: bands of colour across the page top, the heading set on them
  // in display type (three times the body size).
  const band = (y: number): PathBox => ({
    box: { x: 40, y, width: 440, height: 20 },
    stroke: false,
    fill: true,
  });
  const banner = [20, 40, 60, 80, 100, 120].map(band);

  it("keeps a heading laid over a banner as text, and makes no picture of the banner", () => {
    const head = line("Foreword", 60, 100, { size: 30 });
    const p = page(0, [head, ...prose(0, 0, 20, 180)], { paths: banner });
    expect(detectPageFloats(p, metrics(p))).toEqual([]);
    expect(p.lines.find((l) => l.text === "Foreword")?.furniture).toBeUndefined();
  });

  it("still takes a figure's labels, set in the body size, into the picture", () => {
    const bars = Array.from(
      { length: 8 },
      (_, i): PathBox => ({
        box: { x: 100 + 28 * i, y: 240 + ((i * 13) % 90), width: 28, height: 10 },
        stroke: true,
        fill: false,
      }),
    );
    const labels = [line("0", 80, 352), line("0.5", 200, 352), line("Storm surge", 300, 352)];
    const head = line("Coastal risk", 100, 250, { size: 30 });
    const p = page(0, [...prose(0, 0, 13, 60), head, ...labels, ...prose(0, 20, 14, 400)], {
      paths: [
        { box: { x: 70, y: 225, width: 280, height: 135 }, stroke: false, fill: true },
        ...bars,
      ],
    });
    const fig = detectPageFloats(p, metrics(p)).find((f) => f.kind === "figure");
    expect(fig).toBeDefined();
    expect(p.lines.find((l) => l.text === "Storm surge")?.furniture).toBe("float");
    expect(p.lines.find((l) => l.text === "Coastal risk")?.furniture).toBeUndefined();
    // The picture starts below the heading: its crop neither holds nor cuts it.
    expect(fig?.box.y).toBeGreaterThanOrEqual(head.box.y + head.box.height);
  });

  it("keeps a big line among a figure's labels in the picture", () => {
    const bars = Array.from(
      { length: 8 },
      (_, i): PathBox => ({
        box: { x: 100 + 28 * i, y: 240 + ((i * 13) % 90), width: 28, height: 10 },
        stroke: true,
        fill: false,
      }),
    );
    const labels = [line("Index", 80, 236), line("0.5", 200, 352), line("Storm surge", 300, 352)];
    const big = line("Coastal risk", 100, 290, { size: 30 });
    const p = page(0, [...prose(0, 0, 13, 60), ...labels, big, ...prose(0, 20, 14, 400)], {
      paths: [
        { box: { x: 70, y: 225, width: 280, height: 135 }, stroke: false, fill: true },
        ...bars,
      ],
    });
    expect(detectPageFloats(p, metrics(p)).some((f) => f.kind === "figure")).toBe(true);
    expect(p.lines.find((l) => l.text === "Coastal risk")?.furniture).toBe("float");
  });

  it("does not take a big figure in an infographic for a heading", () => {
    expect(isDisplayType(line("45%", 60, 100, { size: 30 }), 10)).toBe(false);
    expect(isDisplayType(line("Child poverty", 60, 100, { size: 30 }), 10)).toBe(true);
    expect(isDisplayType(line("Child poverty", 60, 100, { size: 12 }), 10)).toBe(false);
  });
});

describe("W-152 a drawn chart's Artifact labels (new in WP-V)", () => {
  /** A framed line chart: a frame, two axes, three series and legend swatches. */
  const chart = (): PathBox[] => [
    { box: { x: 100, y: 300, width: 300, height: 180 }, stroke: true, fill: false },
    { box: { x: 120, y: 310, width: 0.5, height: 150 }, stroke: true, fill: false },
    { box: { x: 120, y: 460, width: 270, height: 0.5 }, stroke: true, fill: false },
    ...[0, 1, 2].map((i) => ({
      box: { x: 130, y: 320 + 10 * i, width: 250, height: 120 - 10 * i },
      stroke: true,
      fill: false,
    })),
    ...[0, 1].map((i) => ({
      box: { x: 140, y: 318 + 14 * i, width: 20, height: 0.5 },
      stroke: true,
      fill: false,
    })),
  ];
  const tagged = (l: Line): Line => ({ ...l, furniture: "artifact", furnitureRule: "W-05" });

  it("keeps the chart as a picture with its Artifact labels inside it", () => {
    const labels = [
      tagged(line("45", 104, 318)),
      tagged(line("0", 108, 462)),
      tagged(line("When income grows (left, %)", 164, 322)),
      tagged(line("Difference (right, %)", 164, 336)),
      tagged(line("Income decile", 220, 476)),
    ];
    const head = tagged(line("Staff working paper", 50, 30));
    const caption = line("Figure 18: Contribution to income by decile.", 50, 285);
    const p = page(
      0,
      [head, ...prose(0, 0, 15, 60), caption, ...labels, ...prose(0, 20, 14, 520)],
      { width: 612, height: 792, paths: chart() },
    );
    const floats = detectPageFloats(p, metrics(p));
    const fig = floats.find((f) => f.kind === "figure");
    expect(fig).toBeDefined();
    for (const l of labels) {
      const got = p.lines.find((x) => x.text === l.text && x.baseline === l.baseline);
      expect(got?.furniture).toBe("float");
      expect(got?.float).toBe(fig?.id);
    }
    // A running head at the page's edge stays furniture; prose stays text.
    expect(p.lines.find((x) => x.text === head.text)?.furniture).toBe("artifact");
    expect(p.lines.filter((l) => !l.furniture).length).toBeGreaterThanOrEqual(30);
  });

  it("leaves rules beside an Artifact running head out of the clusters", () => {
    const head = tagged(line("Staff working paper", 50, 30));
    const rules: PathBox[] = [0, 1, 2, 3, 4].map((i) => rule(50 + 60 * i, 34, 55));
    const p = page(0, [head, ...prose(0, 0, 30, 80)], { width: 612, height: 792, paths: rules });
    expect(detectPageFloats(p, metrics(p))).toEqual([]);
  });
});

describe("W-05 Artifact statements given back as text (WP-K2)", () => {
  it("gives back a flagged Artifact line no float took", () => {
    const lines = prose(0, 0, 10, 100);
    const said = line("The gap has closed by only a few points.", 50, 300, { size: 13 });
    said.furniture = "artifact";
    said.furnitureRule = "W-05";
    said.artifactSentence = true;
    const other = line("Share of women", 50, 330, { size: 13 });
    other.furniture = "artifact";
    other.furnitureRule = "W-05";
    const p = page(0, [...lines, said, other], { triage: { kind: "text" } as PageLines["triage"] });
    detectFloats([p], { render: false });
    const after = (t: string) => p.lines.find((l) => l.text === t)?.furniture;
    expect(after(said.text)).toBeUndefined();
    expect(after(other.text)).toBe("artifact");
  });
});

describe("W-361 vector charts among gridlines", () => {
  const curve = (x: number, y: number, width: number, height: number): PathBox => ({
    box: { x, y, width, height },
    stroke: true,
    fill: false,
  });
  // A chart: level gridlines, a column of tick numbers left of them, years under them.
  const ticks = [0, 1, 2, 3, 4].map((k) => line(String(8 - 2 * k), 52, 254 + 14 * k));
  const years = [0, 1, 2, 3].map((k) => line(String(2021 + k), 90 + 60 * k, 330, { row: 330 }));
  const legend = [line("North", 90, 344, { row: 344 }), line("South", 200, 344, { row: 344 })];
  const grid = [0, 1, 2, 3, 4].map((k) => rule(65, 250 + 14 * k, 240));
  const gridBox = { x: 65, y: 250, width: 240, height: 56 };

  it("reads ruled gridlines with a data line as a figure that takes its tick labels", () => {
    const p = page(0, [...prose(0, 0, 14, 60), ...ticks, ...years, ...legend], {
      paths: [...grid, curve(70, 255, 230, 40)],
    });
    const m = metrics(p);
    const rules = grid.map((g) => g.box);
    expect(chartLines(p, gridBox, rules, m)).toBe(1);
    const floats = detectPageFloats(p, m);
    expect(floats.some((f) => f.kind === "table")).toBe(false);
    const fig = floats.find((f) => f.kind === "figure");
    expect(fig).toBeDefined();
    for (const t of ticks) expect(p.lines.find((l) => l.text === t.text)?.float).toBe(fig?.id);
  });

  it("does not take a cell's frame, its edges on the rules, for a data line", () => {
    const p = page(0, prose(0, 0, 14, 60), { paths: [...grid, curve(65, 250, 240, 28)] });
    const rules = grid.map((g) => g.box);
    expect(chartLines(p, gridBox, rules, metrics(p))).toBe(0);
  });
});

describe("W-1265 a table set across two columns (new in WP-CR)", () => {
  // Two columns of prose on shared baselines: S3 joins each pair into one row, the right
  // column's line after a tab gap.
  const columns = (from: number, y: number, n: number): Line[] =>
    Array.from({ length: n }, (_, k) => [
      line(bodyText(0, from + k, 48).padEnd(48, "x"), 50, y + 12 * k, { row: 1000 + y + k }),
      {
        ...line(bodyText(0, from + 50 + k, 48).padEnd(48, "x"), 310, y + 12 * k, {
          row: 1000 + y + k,
        }),
        tabBefore: true,
      },
    ]).flat();
  const cells = (y: number) =>
    [0, 1, 2, 3, 4].flatMap((r) => [
      line(`Measure ${r}`, 60, y + 12 * r, { size: 9 }),
      line(`${r + 1}.5`, 300, y + 12 * r, { size: 9 }),
      line(`${r + 2}`, 500, y + 12 * r, { size: 9 }),
    ]);
  const taken = (p: PageLines, ls: Line[]) =>
    ls.filter((l) => p.lines.find((x) => x.text === l.text)?.furniture === "float");

  it("stops the table under its caption at the columns under it", () => {
    const caption = line("Table 1. Things measured in the survey.", 50, 70);
    const note = line("[m, meter; s, second]", 50, 86, { size: 8 });
    const below = columns(0, 160, 12);
    const rows = cells(104);
    const p = page(0, [caption, note, ...rows, ...below], { width: 612, height: 792 });
    const floats = detectPageFloats(p, metrics(p));
    const table = floats.find((f) => f.kind === "table");
    expect(table?.caption?.[0]?.text).toMatch(/^Table 1/);
    expect(taken(p, rows)).toHaveLength(rows.length);
    expect(taken(p, [note])).toHaveLength(1);
    expect(taken(p, below)).toHaveLength(0);
  });

  it("goes on through a table whose cells are prose in the columns' type (should not fire)", () => {
    const caption = line("Table 1. Things measured in the survey.", 50, 70);
    // Short cells over cells of running text in body type, in the columns' places.
    // (Changed in WP-CT) Each pair of cells starts side by side and ends at a stop, as a table's
    // cells do; columns whose lines all run on are W-1268's columns.
    const head = [line("Source", 50, 90), line("Findings", 310, 90)];
    const cell = (k: number, x: number, y: number, n: number) =>
      Array.from({ length: n }, (_, i) => {
        const t = bodyText(0, k + i, 44);
        const text = i === 0 ? `The ${t}` : i === n - 1 ? `${t}.` : t;
        return line(text.padEnd(48, "x"), x, y + 12 * i, { row: 2000 + Math.round(y) + i });
      });
    const body: Line[] = [];
    for (let r = 0; r < 4; r++) {
      const y = 102 + 30 * r;
      body.push(...cell(10 * r, 50, y, 2));
      body.push(...cell(10 * r + 5, 310, y, 2).map((l) => ({ ...l, tabBefore: true }) as Line));
    }
    const rows = [...head, ...body];
    const p = page(0, [caption, ...rows], { width: 612, height: 792 });
    detectPageFloats(p, metrics(p));
    expect(taken(p, rows).length).toBeGreaterThan(head.length);
  });

  it("takes a long small-print note under the caption, not the columns over it", () => {
    const above = columns(0, 60, 4);
    const caption = line("Table 2. Things measured in the survey.", 50, 120);
    const note = line("[m, meter; m2, square meter; m3, cubic meter; s, second; d, day]", 50, 136, {
      size: 8,
    });
    const rows = cells(154);
    const below = columns(20, 230, 12);
    const p = page(0, [...above, caption, note, ...rows, ...below], { width: 612, height: 792 });
    const floats = detectPageFloats(p, metrics(p));
    const table = floats.find((f) => f.kind === "table");
    expect(table?.caption?.[0]?.text).toMatch(/^Table 2/);
    expect(taken(p, rows)).toHaveLength(rows.length);
    expect(taken(p, [...above, ...below])).toHaveLength(0);
  });
});

describe("W-1761 figures that each end in a rule", () => {
  const picture = (id: string, y: number) => ({ id, box: { x: 50, y, width: 200, height: 100 } });
  const caption = (n: number, y: number) =>
    line(`Fig. ${n}. Results of trial ${n} by the hour, with the mean drawn.`, 50, y);
  const stacked = () =>
    page(0, [caption(1, 160), caption(2, 300), caption(3, 440), ...prose(0, 0, 10, 480)], {
      height: 640,
      images: [picture("a", 40), picture("b", 180), picture("c", 320)] as PageLines["images"],
      paths: [rule(50, 170, 320), rule(50, 310, 320), rule(50, 450, 320)],
    });

  it("gives each picture the caption under it", () => {
    const p = stacked();
    const figures = detectPageFloats(p, metrics(p)).sort((a, b) => a.box.y - b.box.y);
    expect(figures.map((f) => f.caption?.[0]?.text.slice(0, 6))).toEqual([
      "Fig. 1",
      "Fig. 2",
      "Fig. 3",
    ]);
    expect(figures.every((f) => f.box.height < 140)).toBe(true);
  });

  it("keeps a ruled table with a small picture in a cell whole (should not fire)", () => {
    const rows = [0, 1, 2, 3].flatMap((r) => [
      line(`Row ${r}`, 70, 262 + 24 * r),
      line(`${r}.25`, 200, 262 + 24 * r),
      line(`${r}.50`, 300, 262 + 24 * r),
    ]);
    const p = page(
      0,
      [...prose(0, 0, 14, 60), line("Table 1. Trials.", 50, 240), ...rows, ...prose(0, 20, 8, 380)],
      {
        images: [{ id: "i", box: { x: 120, y: 255, width: 9, height: 9 } }] as PageLines["images"],
        paths: [rule(50, 248, 320), rule(50, 270, 320), rule(50, 342, 320)],
      },
    );
    const tables = detectPageFloats(p, metrics(p)).filter((f) => f.kind === "table");
    expect(tables).toHaveLength(1);
    expect(tables[0]?.box.height).toBeGreaterThan(90);
  });
});

describe("W-2372 a sentence that ends in a float's name", () => {
  /** A framed page of definitions in small type; one ends in "See" and "Figure 3." below it. */
  const framed = (gap: number, above: string) => {
    const defs = [0, 1, 2, 3, 4, 5, 6].flatMap((k) => [
      line(
        `Part ${k}: a loop of tape or webbing that holds one thing to the other`,
        60,
        72 + 34 * k,
        {
          size: 8,
          width: 290,
        },
      ),
      line("at the edge of the cloth, and is sewn to it there.", 60, 82 + 34 * k, { size: 8 }),
    ]);
    const y = 82 + 34 * 7;
    const p = page(
      0,
      [
        ...defs,
        line(above, 60, y, { size: 8, width: 290 }),
        line("Figure 3.", 60, y + gap, { size: 8 }),
        line("Upright: a line through the links and the point of the chord.", 60, y + 40, {
          size: 8,
        }),
      ],
      {
        triage: { kind: "text" } as PageLines["triage"],
        images: [
          { id: "i", box: { x: 30, y: 40, width: 350, height: 360 } },
        ] as PageLines["images"],
      },
    );
    return detectPageFloats(p, { ...metrics(p), bodySize: 10 }).length;
  };
  const points = "The line from the first point to the farthest point of the part. See";

  it("is no caption, and its page no picture", () => {
    expect(framed(10, points)).toBe(0);
  });
  it("is one where it stands apart from the text above, or that ends in a stop", () => {
    expect(framed(20, points)).toBe(1);
    expect(framed(10, `${points} it.`)).toBe(1);
  });
});

describe("W-2076 a sentence that opens with a float's number", () => {
  const fonts = (readHyphens?: boolean) => ({
    F1: { id: "F1", name: "Body", ...(readHyphens ? { readHyphens } : {}) },
  });
  const cells = (y: number) =>
    [0, 1, 2, 3].flatMap((r) => [
      line(`Row ${r}`, 80, y + 12 * r),
      line(`${r}.25`, 200, y + 12 * r),
      line(`${r}.50`, 300, y + 12 * r),
    ]);
  /** A heading, a line that names a float, and a ruled table under it. */
  const under = (opening: string, readHyphens: boolean) => {
    const p = page(
      0,
      [
        ...prose(0, 0, 14, 60),
        line("3.4.8. Model-Strong Bullish Phase", 50, 226, { font: "F1" }),
        line(opening, 60, 242, { font: "F1" }),
        ...cells(272),
        ...prose(0, 20, 10, 340),
      ],
      {
        fonts: fonts(readHyphens),
        triage: { kind: "text" } as PageLines["triage"],
        paths: [rule(70, 250, 280), rule(70, 262, 280), rule(70, 312, 280)],
      },
    );
    const { floats } = detectFloats([p], { render: true });
    const caption = floats.find((f) => f.kind === "table")?.caption?.map((l) => l.text);
    return { caption, tables: floats.filter((f) => f.kind === "table").length };
  };
  const sentence = "Figure 4-3 reveals that the models fall far short in the strong phase";

  it("is no caption where the hyphen was read from its outline", () => {
    const got = under(sentence, true);
    expect(got.tables).toBe(1);
    expect(got.caption).toBeUndefined();
  });
  it("leaves the heading above it in the text, with a table over both", () => {
    const over = (readHyphens: boolean) => {
      const p = page(
        0,
        [
          ...prose(0, 0, 8, 60),
          ...cells(182),
          line("3.4.8. Model-Strong Bullish Phase", 50, 238, { font: "F1" }),
          line(sentence, 60, 256, { font: "F1" }),
          ...prose(0, 20, 18, 268),
        ],
        {
          fonts: fonts(readHyphens),
          triage: { kind: "text" } as PageLines["triage"],
          paths: [rule(70, 160, 280), rule(70, 172, 280), rule(70, 222, 280)],
        },
      );
      const { floats } = detectFloats([p], { render: true });
      const heading = p.lines.find((l) => l.text.startsWith("3.4.8.")) as Line;
      return { tables: floats.map((f) => [f.kind, f.caption?.length]), heading };
    };
    const got = over(true);
    expect(got.tables).toEqual([["table", undefined]]);
    expect(got.heading.furniture).toBeUndefined();
    // the fault: the sentence as the table's caption, the heading between them in its picture
    expect(over(false).heading.furniture).toBe("float");
  });
  it("changes nothing where the hyphen was the file's own", () => {
    expect(under(sentence, false).caption).toEqual([sentence]);
  });
  it("keeps a caption with a mark, a capital or few words after its number", () => {
    for (const text of [
      "Table 4-3. results of the models in the strong phase, all in per cent",
      "Table 4-3 Results of the models in the strong phase, all in per cent",
      "Table 4-3 results by phase",
    ])
      expect(under(text, true).caption).toEqual([text]);
  });
});

describe("W-2560 separately framed algorithms", () => {
  function pair(second: string) {
    const rows = (start: number, n: number) =>
      Array.from({ length: n }, (_, k) =>
        line(
          k % 2 ? "for each item in the list" : "Initialize variables to zero",
          60,
          start + 12 * k,
        ),
      );
    const p = page(
      0,
      [
        line("Algorithm 1. First procedure", 50, 112),
        line("Require: a full set of inputs for the first procedure in the list", 50, 128, {
          width: 315,
        }),
        line("", 60, 140, {
          runs: [
            run("Compute x", 60, 140),
            run("i", 105, 142, { script: "sub", size: 8 }),
            run(" = 2", 109, 140),
            run("k", 129, 138, { script: "sup", size: 8 }),
            run("−1", 133, 138, { script: "sup", size: 8 }),
          ],
        }),
        ...rows(152, 3),
        line(second, 50, 232),
        line("Require: a set of arguments used here", 50, 248),
        ...rows(260, 6),
        ...prose(0, 0, 10, 400),
      ],
      { paths: [100, 115, 185, 220, 235, 334].map((y) => rule(50, y, 320)) },
    );
    return detectPageFloats(p, metrics(p)).filter((f) => f.kind === "algorithm");
  }
  it("pairs each title with all and only its steps even with a prose-length requirement", () => {
    const fs = pair("Algorithm 2. Second procedure");
    expect(fs.map((f) => f.caption?.[0]?.text)).toEqual([
      "Algorithm 1. First procedure",
      "Algorithm 2. Second procedure",
    ]);
    expect(fs[0]?.labels).toContain("Compute x_(i) = 2^(k−1)");
    expect(fs[0]?.labels).not.toContain("First procedure");
    expect(fs[1]?.labels).toContain("arguments");
    expect(fs[1]?.labels).not.toContain("Compute");
    expect(fs[0]?.text).toContain("full set");
    expect(fs[0]?.text).not.toContain("arguments");
    expect(fs[1]?.text).toContain("arguments");
    expect(fs[1]?.text).not.toContain("full set");
    expect(fs.map((f) => [f.box.y, f.box.height])).toEqual([
      [115, 70.5],
      [235, 99.5],
    ]);
  });
  it("keeps a link to the end of a procedure off the next paragraph bearing its number", () => {
    const first = pair("Algorithm 2. Second procedure")[0];
    if (!first) throw new Error("missing procedure");
    const blocks: Block[] = [
      {
        kind: "figure",
        id: "a",
        imageId: "a",
        float: "algorithm",
        pageIndex: 0,
        width: 1,
        box: first.box,
        alt: first.labels ?? "",
        caption: [{ kind: "text", text: "Algorithm 1. First procedure" }],
      },
      {
        kind: "paragraph",
        id: "b",
        pageIndex: 0,
        box: { x: 50, y: 190, width: 320, height: 10 },
        content: [{ kind: "text", text: "Algorithm 1 is also used below." }],
      },
    ];
    expect(destinationHref(blocks, { pageIndex: 0, x: 60, y: 184 }, 12, undefined, ["1"])).toBe(
      "#a",
    );
  });
  it.each(["Table 2. Second procedure", "Review the steps here"])(
    "does not promote %s to an algorithm",
    (text) => {
      expect(pair(text).every((f) => !f.labels)).toBe(true);
      expect(pair(text).flatMap((f) => f.caption?.map((l) => l.text))).not.toContain(text);
    },
  );
});

describe("W-2612 stacked plots", () => {
  function pair(second = "Figure 8.", axes = true) {
    const paths: PathBox[] = [];
    const lines = prose(0, 0, 4, 40);
    for (const y of [110, 300]) {
      paths.push({ box: { x: 60, y, width: 230, height: 145 }, stroke: true, fill: false });
      for (let i = 0; i < 4; i++) lines.push(line(String(3 - i), 51, y + 4 + i * 47));
      lines.push(line("May", 94, y + 157), line("June", 186, y + 157));
    }
    lines.push(
      line("Figure 7.", 302, 207),
      line("First", 352, 207),
      line("series.", 302, 219),
      line(second, 60, 477),
      line("Second series.", 110, 477),
      line("Another observation.", 60, 489),
    );
    return page(
      0,
      lines.sort((a, b) => a.baseline - b.baseline),
      {
        paths,
        images: [
          {
            id: "series",
            box: { x: 60, y: 300, width: 230, height: 145 },
            pixelWidth: 920,
            pixelHeight: 580,
          },
        ],
        rotated: axes ? [run("Mass", 34, 190), run("Speed", 34, 380)] : [],
      },
    );
  }
  it("pairs a side and a bottom caption with separate axes, keeping ticks inside", () => {
    const p = pair();
    const fs = detectPageFloats(p, metrics(p));
    expect(fs.map((f) => f.caption?.[0]?.text)).toEqual([
      "Figure 7. First",
      "Figure 8. Second series.",
    ]);
    const [top, bottom] = fs;
    if (!top || !bottom) throw new Error("Missing plot");
    expect(top.box.y + top.box.height).toBeLessThan(bottom.box.y);
    expect(p.lines.filter((l) => l.text === "June").map((l) => l.float)).toEqual(
      fs.map((f) => f.id),
    );
    expect(p.lines.slice(0, 4).every((l) => !l.float)).toBe(true);
  });
  it("keeps a duplicate label within the drawing and a keyed legend above its side caption", () => {
    const p = pair();
    const duplicate = line("Figure 7.", 82, 209);
    const key = line("Observed", 333, 135);
    p.lines.push(duplicate, key, line("Model", 333, 151));
    p.lines.sort((a, b) => a.baseline - b.baseline);
    p.paths?.push(rule(310, 131, 20), rule(310, 147, 20));
    const [top] = detectPageFloats(p, metrics(p));
    expect(top?.caption?.[0]?.text).toBe("Figure 7. First");
    expect(duplicate.float).toBe(top?.id);
    expect(key.float).toBe(top?.id);
    expect(top?.mask).toHaveLength(1);
  });

  it("does not force a split without independent scales or captions", () => {
    for (const p of [pair("Figure 7."), pair("Figure 8.", false)]) {
      const fs = detectPageFloats(p, metrics(p));
      expect(fs.some((f) => f.caption?.[0]?.text === "Figure 7. First")).toBe(false);
    }
  });
});
