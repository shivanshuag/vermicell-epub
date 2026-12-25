import { describe, expect, it } from "vitest";
import { bodyText, line, page } from "../../test/lines.ts";
import type { Line } from "../types.ts";
import { detectPageFloats, floatMetrics } from "./s16-floats.ts";

const mono = { style: { mono: true } };
const prose = (from: number, n: number, y: number, style = {}): Line[] =>
  Array.from({ length: n }, (_, k) =>
    line(bodyText(0, from + k, 64).padEnd(64, "x"), 50, y + 12 * k, style),
  );

describe("W-2065 a program's lines are no equation", () => {
  const code = (style: object) => [
    line("if ((((i < 2 &&", 80, 200, style),
    line("k > 0) || p == 0) &&", 120, 212, style),
    line("q == 1) ||", 100, 224, style),
    line("n = 0)", 90, 236, style),
  ];

  it("keeps lines all in typewriter type as text", () => {
    const p = page(0, [...prose(0, 10, 60), ...code(mono), ...prose(20, 10, 260)]);
    expect(detectPageFloats(p, floatMetrics([p]))).toEqual([]);
    expect(p.lines.every((l) => !l.furniture)).toBe(true);
  });

  it("still draws a display with a letter in another face", () => {
    const lines = [...code(mono).slice(0, 3), ...code({}).slice(3)];
    const p = page(0, [...prose(0, 10, 60), ...lines, ...prose(20, 10, 260)]);
    expect(detectPageFloats(p, floatMetrics([p])).map((f) => f.kind)).toContain("equation");
  });

  it("still draws a typescript's typed displays", () => {
    const p = page(0, [...prose(0, 10, 60, mono), ...code(mono), ...prose(20, 10, 260, mono)]);
    expect(detectPageFloats(p, floatMetrics([p])).map((f) => f.kind)).toContain("equation");
  });
});
