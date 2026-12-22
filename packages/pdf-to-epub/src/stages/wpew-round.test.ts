import { describe, expect, it } from "vitest";
import { bodyText, line, page, run } from "../../test/lines.ts";
import { line as inline, stats } from "../../test/synthetic-lines.ts";
import { stackedFractions } from "./s3-lines.ts";
import { fractionText } from "./s3-scripts.ts";
import { inlineContent, inlineText } from "./s11-inline-styles.ts";
import { detectPageFloats, floatMetrics } from "./s16-floats.ts";

describe("fractions and systems", () => {
  it("groups the entire differential after a slash", () => {
    expect(
      fractionText(
        [run("d", 0, 100), run("B", 5, 96, { size: 6 })],
        [run("dt", 0, 112), run("B", 10, 108, { size: 6 })],
      ).text,
    ).toBe("dᴮ/(dtᴮ)");
    expect(fractionText([run("x", 0, 100)], [run("dt", 0, 112)]).text).toBe("x/dt");
  });
  it("keeps a digit with trailing space under the bar", () => {
    const parts = [
      run("=", 40, 102),
      run("y", 49, 98, { size: 7 }),
      run("x+", 46, 106, { size: 7 }),
      run("1 ", 53, 106, { size: 7, width: 9 }),
    ];
    const result = stackedFractions(parts, [{ x: 46, y: 99.5, width: 11, height: 0.3 }]);
    expect(result.map((r) => r.text)).toEqual(["=", "y/(x+1)"]);
  });
  it("keeps tagged equations and their conditions together", () => {
    const prose = (y: number) => line(bodyText(0, y, 64), 50, y, { width: 320 });
    const system = [
      line("a = 1", 125, 250, { mcid: "s" }),
      line("b = 2", 125, 264, { mcid: "s" }),
      line("x ∈ [0, 1]", 220, 255, { mcid: "s" }),
    ];
    const p = page(0, [
      ...Array.from({ length: 14 }, (_, i) => prose(42 + i * 12)),
      ...system,
      line("(8)", 355, 264),
      ...Array.from({ length: 14 }, (_, i) => prose(303 + i * 12)),
    ]);
    const f = detectPageFloats(p, floatMetrics([p])).find((f) => f.number === "8");
    expect(f?.kind).toBe("equation");
    expect(p.lines.filter((l) => l.float === f?.id).map((l) => l.text)).toEqual(
      expect.arrayContaining(system.map((l) => l.text)),
    );
  });
});

it("reads an en dash after equality as negation but leaves a range alone", () => {
  const l = inline([{ text: "x" }, { text: "=" }, { text: "–1" }, { text: "12–13" }]);
  const text = inlineText(inlineContent([l], stats()));
  expect(text).toContain("−1");
  expect(text).toContain("12–13");
});

it.each(["plain", "power", "limits"])("reads a numbered fraction (%s)", (kind) => {
  const powers = kind !== "plain";
  const limits = kind === "limits";
  const term = (y: number, sign: string) =>
    line("", 170, y, {
      runs: [
        run(limits ? "∏z" : "z", 170, y),
        run(limits ? "(3)" : "3", 175, y - 3, { size: 7, script: y < 250 ? "sup" : "sub" }),
        run("t", 178.5, y - 3, { size: 7, script: y < 250 ? "sup" : "sub" }),
        run(`${sign}1`, 182, y),
      ],
    });
  const prose = (y: number) => line(bodyText(0, y, 64), 50, y, { width: 320 });
  const p = page(
    0,
    [
      ...Array.from({ length: 14 }, (_, i) => prose(42 + i * 12)),
      line("a = b + c", 120, 225),
      line("(1)", 355, 225),
      powers ? term(245, "−") : line("u", 179, 245),
      line("", 90, 253, {
        runs: [run("Method: y = (", 90, 253), run(")", 202, 253), run("(2)", 355, 253)],
      }),
      powers ? term(261, "+") : line("x + 1", 170, 261),
      ...Array.from({ length: 14 }, (_, i) => prose(303 + i * 12)),
    ],
    { paths: [{ box: { x: 165, y: 250, width: 35, height: 0 }, stroke: true, fill: false }] },
  );
  const f = detectPageFloats(p, floatMetrics([p])).find((f) => f.number === "2");
  if (limits) {
    expect(f?.text).toContain("(∏z(3)t−1)");
    return;
  }
  expect(f?.text).toContain(powers ? "(z³ᵗ−1)/(z³ᵗ+1)" : "(u)/(x + 1)");
});

it("keeps three tagged equality rows and their detached number together only under one tag", () => {
  function display(lastTag: string) {
    const prose = (y: number) => line(bodyText(0, y, 64), 50, y, { width: 320 });
    const system = [
      line("initial = 1/2,", 145, 250, { mcid: "s" }),
      line("a = b + 1,", 145, 264, { mcid: "s" }),
      line("", 80, 277, {
        runs: [
          run("result = initial + a", 80, 277, { mcid: lastTag }),
          run("3", 181, 274, { mcid: lastTag, script: "sup", size: 7 }),
        ],
      }),
    ];
    const p = page(0, [
      ...Array.from({ length: 14 }, (_, i) => prose(42 + i * 12)),
      ...system,
      line("(7)", 355, 291),
      ...Array.from({ length: 14 }, (_, i) => prose(320 + i * 12)),
    ]);
    return detectPageFloats(p, floatMetrics([p])).find(
      (f) => f.number === "7" && f.text.includes("initial = 1/2"),
    );
  }
  expect(display("s")?.text).toContain("a^(3)");
  expect(display("other")).toBeUndefined();
});
