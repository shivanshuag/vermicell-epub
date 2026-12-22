import { expect, it } from "vitest";
import { line, page, run } from "../../test/lines.ts";
import type { FloatRegion } from "../types.ts";
import { detectPageFloats, floatMetrics, panelContinuation, panelsTogether } from "./s16-floats.ts";
import { inlineText } from "./s18-inlines.ts";

it("keeps a photograph caption above the rules surrounding the next diagram", () => {
  const pic = (y: number, id: string) => ({
    id,
    box: { x: 40, y, width: 320, height: 110 },
    pixelWidth: 640,
    pixelHeight: 220,
  });
  const p = page(
    0,
    [
      line("Fig. 2: (a) A forest beside the coast.", 40, 171, { size: 9 }),
      line("(b) The inland valley.", 40, 183, { size: 9 }),
      line("Fig. 3: The southern shore.", 40, 334, { size: 9 }),
      ...Array.from({ length: 12 }, (_, j) =>
        line("The field work took several weeks of steady effort to complete.", 40, 365 + 12 * j),
      ),
    ],
    {
      images: [pic(44, "a"), pic(205, "b")],
      paths: [192, 342].map((y) => ({
        box: { x: 40, y, width: 320, height: 0.5 },
        stroke: true,
        fill: false,
      })),
    },
  );
  const items = detectPageFloats(p, floatMetrics([p])).sort((a, b) => a.box.y - b.box.y);
  expect(items.map((x) => x.caption?.map((l) => l.text))).toEqual([
    ["Fig. 2: (a) A forest beside the coast.", "(b) The inland valley."],
    ["Fig. 3: The southern shore."],
  ]);
});
it.each([true, false])(
  "preserves a real vertical label next to a page strip (artifact %s)",
  (artifact) => {
    const p = page(0, [{ ...line("7", 382, 61), furniture: "artifact" }], {
      rotated: [
        run("Area", 365, 90, { angle: -90, width: 40, artifact: false }),
        run("Publisher", 379, 85, { angle: -90, width: 80, artifact }),
      ],
    });
    const f: FloatRegion = {
      id: "f",
      pageIndex: 0,
      kind: "figure",
      text: "",
      box: { x: 50, y: 40, width: 310, height: 160 },
    };
    panelsTogether(p, [f], 10);
    expect(f.box.x + f.box.width).toBeGreaterThan(365);
    if (artifact) expect(f.box.x + f.box.width).toBeLessThan(380);
    else expect(f.box.x + f.box.width).toBeGreaterThan(380);
  },
);

it("recovers exactly one panel letter and leaves adjacent lists alone", () => {
  const marker = line("(b) Lower valley.", 40, 180);
  const list = {
    kind: "list" as const,
    id: "caption",
    pageIndex: 0,
    ordered: true,
    lines: [marker],
    items: [{ marker: "(b)", content: [] }],
  };
  expect(inlineText(panelContinuation(list, [marker]) ?? [])).toBe("(b) Lower valley.");
  expect(panelContinuation(list, [])).toBeUndefined();
  expect(
    panelContinuation({ ...list, lines: [marker, line("Other", 40, 200)] }, [marker]),
  ).toBeUndefined();
});
