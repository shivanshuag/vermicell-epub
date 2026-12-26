import { describe, expect, it } from "vitest";
import { candidate, line, para, show } from "../../test/stream.ts";
import type { Block, Line } from "../types.ts";
import { leadSentences } from "./s14-lead-sentences.ts";

const FULL = 300;
/** The line at `row` of the page, `width` wide; `lead` words at its start are bold. */
const set = (text: string, row: number, width = FULL, lead = text): Line => {
  const l = line(text, 50, 100 + 14 * row, { width });
  const [run] = l.runs;
  if (!run) return l;
  const rest = text.slice(lead.length);
  const bold = { ...run, text: lead, font: "bold", style: { ...run.style, bold: true } };
  return { ...l, runs: [...(lead ? [bold] : []), ...(rest ? [{ ...run, text: rest }] : [])] };
};
const plain = (text: string, row: number) => set(text, row, FULL, "");
const joined = (blocks: Block[]) => {
  leadSentences(blocks, 14, () => {});
  return blocks.map((b) => (b.kind === "paragraph" ? show(b.content) : b.kind));
};

const START = "Parents see teachers as those they send to raise the child, but think";
const END = "that they have too little time.";
const rest = (first = END, lead = first) =>
  para([
    set(`${first} The survey asked them about it twice a year.`, 1, FULL, lead),
    plain("and the answers were much the same in both of the years it ran", 2),
  ]);

describe("W-2330 a bold first sentence", () => {
  it("whose first line became a heading is one paragraph again", () => {
    const out = joined([candidate([set(START, 0)]), rest()]);
    expect(out).toHaveLength(1);
    expect(out[0]?.startsWith(`${START} ${END} The survey`)).toBe(true);
  });

  it.each([candidate, para])("keeps its first line's bold", (make) => {
    const blocks: Block[] = [make([set(START, 0)]), rest()];
    leadSentences(blocks, 14, () => {});
    const [b] = blocks;
    expect(b?.kind === "paragraph" && b.content[0]).toMatchObject({ style: { bold: true } });
  });

  it("runs on at the book's line pitch where the page ends after its second line", () => {
    const one = para([set(`${END} The survey asked them about`, 1, FULL, END)]);
    expect(joined([candidate([set(START, 0)]), one])).toHaveLength(1);
  });

  it.each<[string, Line, Block]>([
    ["with room for the next word", set("What parents think", 0, 90), rest()],
    ["that ends its own sentence", set(`${START}.`, 0), rest()],
    ["over a sentence of its own", set(START, 0), rest("The parents have too little time.")],
    ["a wider step above the text", set(START, -0.5), rest()],
    ["over text that is not bold", set(START, 0), rest(END, "")],
  ])("leaves a heading %s", (_, head, text) => {
    expect(joined([candidate([head]), text])).toHaveLength(2);
  });

  it("leaves a heading of two lines, bold to its end", () => {
    const second = para([set("that they have too little time for it", 1, 180)]);
    expect(joined([candidate([set(START, 0)]), second])).toHaveLength(2);
  });
});
