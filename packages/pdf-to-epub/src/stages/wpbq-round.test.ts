// WP-BQ: a line-end hyphen set in another style than the word it breaks (W-1200).

import { describe, expect, it } from "vitest";
import type { Block, Inline, InlineStyle, ParagraphBlock } from "../types.ts";
import { resolveHyphens } from "./s13-hyphenation.ts";
import { inlineText } from "./s18-inlines.ts";

const t = (text: string, style?: InlineStyle): Inline => ({
  kind: "text",
  text,
  ...(style ? { style } : {}),
});
const join: Inline = { kind: "join", mark: "hyphen" };
const italic = { italic: true };

/** S13 over one paragraph (and context paragraphs), returning the paragraph's inlines. */
function resolve(content: Inline[], ...context: string[]): ParagraphBlock["content"] {
  const p: ParagraphBlock = { kind: "paragraph", id: "p", pageIndex: 0, content };
  const blocks: Block[] = [
    p,
    ...context.map((text, i) => ({
      kind: "paragraph" as const,
      id: `c${i}`,
      pageIndex: 0,
      content: [t(text)],
    })),
  ];
  resolveHyphens(blocks);
  return p.content;
}

describe("W-1200: a hyphen in a style of its own reads with the word it breaks", () => {
  it("joins an italic word broken by an upright hyphen (should fire)", () => {
    const out = resolve([
      t("in the "),
      t("Journal of Pain Mana", italic),
      t("-"),
      join,
      t("gement", italic),
      t(", v. 1"),
    ]);
    expect(inlineText(out)).toBe("in the Journal of Pain Management, v. 1");
    // The joined word takes one style (W-60): no upright piece left inside it.
    const word = out.find((x) => x.kind === "text" && x.text.includes("Management"));
    expect(word).toMatchObject({ style: { italic: true } });
  });

  it("joins on the book's evidence as any other hyphen (should fire)", () => {
    const out = resolve(
      [t("então o "), t("pe", italic), t("-"), join, t("ríodo de ciência", italic), t(" normal")],
      "um período longo",
    );
    expect(inlineText(out)).toBe("então o período de ciência normal");
  });

  it("keeps a compound the book writes hyphenated mid-line (should not fire)", () => {
    const out = resolve(
      [t("a "), t("heaven", italic), t("-"), join, t("sent gift")],
      "a heaven-sent gift",
    );
    expect(inlineText(out)).toBe("a heaven-sent gift");
  });

  it("leaves a dash after a space as a dash (should not fire)", () => {
    const out = resolve([t("the end ", italic), t("-"), join, t("and more")]);
    expect(inlineText(out)).not.toContain("endand");
  });

  it("never reads code with the hyphen after it (should not fire)", () => {
    const out = resolve([t("the "), t("sV", { mono: true }), t("-"), join, t("structures")]);
    expect(inlineText(out)).toBe("the sV-structures");
  });

  it("never reads a raised minus with the word before it (should not fire)", () => {
    const out = resolve([t("channels for Cl"), t("-", { sup: true }), join, t("activated by")]);
    expect(inlineText(out)).not.toContain("Clactivated");
  });
});
