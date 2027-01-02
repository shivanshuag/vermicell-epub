import { expect, it } from "vitest";
import type { Inline, ParagraphBlock } from "../types.ts";
import { restoreNavLines } from "./s18-nav-lines.ts";

const nav = ["1", "2"].map((label) => ({ label, level: 2, target: `h${label}`, children: [] }));
const link = (text: string): Inline => ({ kind: "text", text, href: `#h${text}` });
const marker: Inline = { kind: "page", pageIndex: 1, label: "2" };
const para = (lines: string[], last = link("2")) =>
  ({
    kind: "paragraph",
    lines: lines.map((text) => ({ text })),
    content: [link("1"), { kind: "text", text: " " }, marker, last],
  }) as ParagraphBlock;
it("keeps a chapter link per printed row across a page turn", () => {
  const b = para(["1", "2"]);
  expect(restoreNavLines([b], [{ label: "Part", level: 1, target: "part", children: nav }])).toBe(
    1,
  );
  expect(b.content).toEqual([link("1"), { kind: "break" }, marker, link("2")]);
});
it("leaves inline numbers, prose, repeated targets and mismatched labels alone", () => {
  for (const b of [
    para(["1 2"]),
    para(["1", "2"], { kind: "text", text: "2" }),
    para(["1", "1"], link("1")),
    para(["1", "3"]),
    para(["1", "3"], link("3")),
  ]) {
    const original = b.content;
    expect(restoreNavLines([b], nav)).toBe(0);
    expect(b.content).toBe(original);
  }
});
