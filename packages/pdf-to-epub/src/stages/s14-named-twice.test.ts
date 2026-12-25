import { describe, expect, it } from "vitest";
import type { Block } from "../types.ts";
import { namedTwice } from "./s14-headings.ts";

/** The contents after, of entries that all stand at one heading that reads `title`. */
const once = (title: string, labels: string[], found = false) => {
  const block: Block = {
    kind: "heading",
    id: "h",
    pageIndex: 0,
    box: { x: 0, y: 0, width: 1, height: 1 },
    level: 1,
    content: [{ kind: "text", text: title }],
    navLabel: title,
    chapterStart: false,
    source: "style",
  };
  const nav = labels.map((label, order) => ({ label, target: "h", depth: order + 1, order }));
  const out = namedTwice([block], nav, new Set(found ? ["h"] : []), () => {});
  expect(out[0]?.depth).toBe(1);
  return out.map((e) => e.label);
};

describe("a chapter listed twice (W-2192)", () => {
  it("keeps the printed title, not the name of the chapter's file", () => {
    const printed = "CHAPTER TWO: METHODS";
    expect(once(printed, ["Smith Ch 2", printed], true)).toEqual([printed]);
    expect(once(printed, ["05_chapter 2 (1)", printed], true)).toEqual([printed]);
  });

  it("keeps both when the other entry names something else", () => {
    const printed = "CHAPTER ONE: THE PROBLEM";
    for (const name of ["Part I", "Smith Ch 2", "Introduction"])
      expect(once(printed, [name, printed], true)).toEqual([name, printed]);
  });

  it("keeps the longer of two that say the same", () => {
    expect(once("Methods", ["Chapter 2 Methods", "Methods"])).toEqual(["Chapter 2 Methods"]);
    expect(once("Methods", ["The Study and its Methods", "Methods"])).toHaveLength(2);
  });

  it("puts a chapter's number and its title together", () => {
    expect(once("Chapter 2 Methods", ["Chapter 2", "Methods"])).toEqual(["Chapter 2: Methods"]);
    expect(once("Chapter 2 2.1 Aims", ["Chapter 2", "2.1 Aims"])).toEqual([
      "Chapter 2",
      "2.1 Aims",
    ]);
  });
});
