// Struck-out text (W-2164).

import { describe, expect, it } from "vitest";
import { line, run } from "../../test/lines.ts";
import type { Line, PathBox } from "../types.ts";
import { markStruck } from "./s3-struck.ts";

// 10 pt text on a baseline at 100, every letter 5 pt wide.
const rule = (x: number, width: number, up = 2.6): PathBox => ({
  box: { x, y: 100 - up - 0.25, width, height: 0.5 },
  stroke: false,
  fill: true,
});
const read = (lines: Line[], paths: PathBox[]) => {
  markStruck(lines, paths);
  return lines.flatMap((l) => l.runs.map((r) => (r.style.struck ? `<s>${r.text}</s>` : r.text)));
};

describe("W-2164 text with a rule through its middle is struck out", () => {
  it("marks a whole run and words inside one (should fire)", () => {
    expect(read([line("deleted", 50, 100)], [rule(50, 35)])).toEqual(["<s>deleted</s>"]);
    const words = line("keep the old words", 50, 100);
    expect(read([words], [rule(95, 15)])).toEqual(["keep the ", "<s>old</s>", " words"]);
  });

  it("reads the pieces of one strike together (should fire)", () => {
    const pieces = [rule(50, 15), rule(65, 5), rule(70, 15)];
    expect(read([line("old way", 50, 100)], pieces)).toEqual(["<s>old way</s>"]);
  });

  it("takes a raised letter with its word, and no stop after it (should fire)", () => {
    const runs = [run("[", 50, 100), run("u", 55, 100, { script: "sup" }), run("D,", 60, 100)];
    expect(read([line("", 0, 100, { runs })], [rule(55, 5), rule(60, 5)])).toEqual([
      "[",
      "<s>u</s>",
      "<s>D</s>",
      ",",
    ]);
  });

  it("leaves underlines, lines past the words and single signs (should not fire)", () => {
    expect(read([line("a link", 50, 100)], [rule(50, 30, -1.2)])).toEqual(["a link"]);
    expect(read([line("a bar over", 50, 100)], [rule(50, 50, 8)])).toEqual(["a bar over"]);
    expect(read([line("label", 50, 100)], [rule(20, 300)])).toEqual(["label"]);
    expect(read([line("d", 50, 100)], [rule(50, 5)])).toEqual(["d"]);
    expect(read([line("1/(2)", 50, 100)], [rule(50, 25)])).toEqual(["1/(2)"]);
  });

  it("leaves a highlight, a sloping stroke and a line through part of a word (should not fire)", () => {
    const stroke = (width: number, height = 0): PathBox => ({
      box: { x: 50, y: 97.4 - height / 2, width: 35, height },
      stroke: true,
      fill: false,
      strokeWidth: width,
    });
    const marked = (p: PathBox) => read([line("deleted", 50, 100)], [p]);
    expect(marked(stroke(0.5))).toEqual(["<s>deleted</s>"]);
    expect(marked(stroke(9))).toEqual(["deleted"]);
    expect(marked(stroke(0.5, 0.6))).toEqual(["deleted"]);
    expect(read([line("extraordinary", 50, 100)], [rule(50, 30)])).toEqual(["extraordinary"]);
  });

  it("leaves a shaded ground's bands, a hidden rule and a raised number's underline (should not fire)", () => {
    const word = () => [line("deleted", 50, 100)];
    expect(read(word(), [rule(50, 35, 2), rule(50, 35, 4)])).toEqual(["deleted"]);
    const ground: PathBox = {
      box: { x: 0, y: 0, width: 400, height: 600 },
      stroke: false,
      fill: true,
    };
    expect(read(word(), [rule(50, 35), ground])).toEqual(["deleted"]);
    expect(read(word(), [ground, rule(50, 35)])).toEqual(["<s>deleted</s>"]);
    const runs = [run("text", 50, 100), run("[10]", 70, 97, { script: "sup" })];
    expect(read([line("", 0, 100, { runs })], [rule(70, 20)])).toEqual(["text", "[10]"]);
  });

  it("leaves a fraction's bar (should not fire)", () => {
    const terms = [run("2", 50, 94), run("RT", 50, 107)];
    expect(read([line("", 0, 100, { runs: terms })], [rule(50, 10)])).toEqual(["2", "RT"]);
    // The power of a term under the bar stands on the line, the term itself well under it.
    const term = [run("μ", 50, 108, { script: "sub" }), run("2", 55, 100)];
    expect(read([line("", 0, 100, { runs: term })], [rule(50, 10)])).toEqual(["μ", "2"]);
    const folded = run("1/2", 50, 100);
    folded.fraction = true;
    expect(read([line("", 0, 100, { runs: [folded] })], [rule(50, 15)])).toEqual(["1/2"]);
  });

  it("leaves formulas (should not fire)", () => {
    const sign = run("ab", 50, 100);
    sign.style = { ...sign.style, math: true };
    expect(read([line("", 0, 100, { runs: [sign] })], [rule(50, 10)])).toEqual(["ab"]);
  });
});
