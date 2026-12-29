import { describe, expect, it } from "vitest";
import { bodyText, line, page } from "../../test/lines.ts";
import type { Line, PathBox } from "../types.ts";
import { orderPage } from "./s6-reading-order.ts";
import { detectPageFloats, floatMetrics } from "./s16-floats.ts";
import { sideCaptions } from "./s16-side-captions.ts";

const frame: PathBox = {
  box: { x: 400, y: 480, width: 180, height: 130 },
  stroke: true,
  fill: false,
};

/** Body lines at 12pt beside the frame (x 7–378), 16pt apart, one paragraph. */
const beside = (n: number, y: number): Line[] =>
  Array.from({ length: n }, (_, k) =>
    line(bodyText(0, k, 70), 7, y + 16 * k, { size: 12, width: 371 }),
  );

describe("W-261 a short caption beside the text is tied to its picture (WP-I)", () => {
  const caption = (size: number) => [
    line("The photograph published by the police of", 400, 630, { size, width: 180 }),
    line("the remains of the leader", 400, 644, { size, width: 144 }),
  ];

  it("ties a two-line caption under a frame, beside the text, and reads it whole", () => {
    const cap = caption(10);
    const p = page(0, [...beside(14, 480), ...cap], { width: 595, height: 842, paths: [frame] });
    expect(sideCaptions(p)).toBe(1);
    const ids = new Set(
      p.lines.filter((l) => cap.some((c) => c.text === l.text)).map((l) => l.caption),
    );
    expect(ids.size).toBe(1);
    expect([...ids][0]).toBeDefined();
    // S6 reads the caption whole, after the paragraph beside it.
    const order = orderPage(p).regions.flatMap((r) => r.lines.map((l) => l.text));
    const i = order.indexOf(cap[0]?.text as string);
    expect(order[i + 1]).toBe(cap[1]?.text);
    expect(order.slice(0, i)).toHaveLength(14);
  });

  it("separates small print starting above a column that continues under the same image", () => {
    const parts = (size = 8, x = 270, opening = "of the group", n = 3) => {
      const body = [opening, "can also be seen", "in the afternoon."].map((t, i) =>
        line(t, 50, 326 + 12 * i, { size: 10, width: 180 }),
      );
      const cap = ["Visitors at", "the entrance", "in spring."]
        .slice(0, n)
        .map((t, i) => line(t, x, 316 + 10 * i, { size, width: 78 }));
      return page(0, [...body, ...cap], {
        images: [
          {
            id: "photo",
            box: { x: 50, y: 100, width: 300, height: 200 },
            pixelWidth: 600,
            pixelHeight: 400,
          },
        ],
      });
    };
    const p = parts();
    expect(sideCaptions(p)).toBe(1);
    expect(p.lines.filter((l) => l.caption).map((l) => l.text)).toEqual([
      "Visitors at",
      "the entrance",
      "in spring.",
    ]);
    const ordered = orderPage(p).regions.flatMap((r) => r.lines.map((l) => l.text));
    expect(
      ordered.slice(ordered.indexOf("Visitors at"), ordered.indexOf("Visitors at") + 3),
    ).toEqual(["Visitors at", "the entrance", "in spring."]);
    const dense = parts();
    dense.lines.push(line("in between", 232, 326, { size: 10, width: 27 }));
    expect(sideCaptions(dense)).toBe(0);
    expect(sideCaptions(parts(10))).toBe(0);
    expect(sideCaptions(parts(8, 232))).toBe(0);
    expect(sideCaptions(parts(8, 270, "Another story"))).toBe(0);
    expect(sideCaptions(parts(8, 270, "of the group", 1))).toBe(0);
  });

  it("leaves a block in the text's own size, and one with no text beside it", () => {
    const same = page(0, [...beside(14, 480), ...caption(12)], {
      width: 595,
      height: 842,
      paths: [frame],
    });
    expect(sideCaptions(same)).toBe(0);
    const alone = page(0, [...beside(6, 100), ...caption(10)], {
      width: 595,
      height: 842,
      paths: [frame],
    });
    expect(sideCaptions(alone)).toBe(0);
  });
});

describe("W-262 a caption ends where a paragraph starts (WP-I)", () => {
  const paths: PathBox[] = [
    { box: { x: 90, y: 230, width: 240, height: 0.5 }, stroke: true, fill: false },
    { box: { x: 90, y: 230, width: 0.5, height: 120 }, stroke: true, fill: false },
    ...Array.from({ length: 8 }, (_, i) => ({
      box: { x: 100 + 28 * i, y: 240 + ((i * 13) % 90), width: 28, height: 10 },
      stroke: true,
      fill: false,
    })),
  ];
  const prose = (from: number, n: number, y: number, indent: number): Line[] =>
    Array.from({ length: n }, (_, k) =>
      line(bodyText(0, from + k, 64).padEnd(64, "x"), k === 0 ? 50 + indent : 50, y + 12 * k),
    );

  it("stops at an indented first line after the caption's full stop", () => {
    const caption = line("Figure 2: Loss against steps.", 50, 375);
    const p = page(0, [...prose(0, 13, 60, 0), caption, ...prose(20, 6, 387, 10)], { paths });
    const fig = detectPageFloats(p, floatMetrics([p])).find((f) => f.kind === "figure");
    expect(fig?.caption?.map((l) => l.text)).toEqual([caption.text]);
  });

  it("keeps a caption's second line that starts flush", () => {
    const caption = line("Figure 2: Loss against steps. The dashed line is", 50, 375);
    const more = line("the baseline run.", 50, 387);
    const p = page(0, [...prose(0, 13, 60, 0), caption, more, ...prose(20, 6, 410, 10)], {
      paths,
    });
    const fig = detectPageFloats(p, floatMetrics([p])).find((f) => f.kind === "figure");
    expect(fig?.caption?.map((l) => l.text)).toEqual([caption.text, more.text]);
  });
});
