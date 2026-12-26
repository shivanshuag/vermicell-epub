import { describe, expect, it } from "vitest";
import { renderInlines } from "../epub/xhtml.ts";
import type { Block, Inline } from "../types.ts";
import {
  type MathLetterCounts,
  mapMathLetters,
  mathLetterKind,
  mathLetterRules,
  plainMathLetters,
} from "./s18-math-letters.ts";

const counts = (): MathLetterCounts => ({ mapped: {}, kept: {} });

describe("W-123 mathematical letters (new in X4 round)", () => {
  it("classifies the block", () => {
    expect(mathLetterKind(0x1d400)).toBe("bold"); // 𝐀
    expect(mathLetterKind(0x1d458)).toBe("italic"); // 𝑘
    expect(mathLetterKind(0x1d473)).toBe("boldItalic"); // 𝑳
    expect(mathLetterKind(0x1d49c)).toBe("script"); // 𝒜
    expect(mathLetterKind(0x1d538)).toBe("doubleStruck"); // 𝔸
    expect(mathLetterKind(0x1d70e)).toBe("italic"); // 𝜎
    expect(mathLetterKind(0x1d7cf)).toBe("boldDigit"); // 𝟏
    expect(mathLetterKind(0x1d7d9)).toBe("doubleStruck"); // 𝟙
    expect(mathLetterKind(0x210e)).toBe("italic"); // ℎ
    expect(mathLetterKind(0x41)).toBeUndefined();
  });

  it("maps italic, bold and bold italic to plain letters, keeps the meaningful variants", () => {
    const c = counts();
    expect(plainMathLetters("𝑘-th 𝑳𝑘 𝜎 ℎ 𝒜 𝔸 ℝ 𝟏", c)).toBe("k-th Lk σ h 𝒜 𝔸 ℝ 1");
    expect(c.mapped).toEqual({ italic: 4, boldItalic: 1, boldDigit: 1 });
    expect(c.kept).toEqual({ script: 1, doubleStruck: 1 });
    expect(mathLetterRules(c)).toMatchObject({ "W-123.italic": 4, "W-123.kept-script": 1 });
  });

  it("keeps the mark of a formula's picture whole", () => {
    const text = "𝐶 = \uFFF9m1-1\uFFFA(𝐶𝑉2\uFFFB + 𝐶";
    const content: Inline[] = [{ kind: "text", text }];
    const inline = { widthEm: 2, depthEm: 0 };
    const image = {
      href: "a.png",
      mediaType: "image/png" as const,
      bytes: new Uint8Array(),
      inline,
    };
    expect(renderInlines(mapMathLetters(content), { images: { "m1-1": image } })).toMatch(
      /^<i>C<\/i> = <img [^>]*alt="\(CV2"[^>]*> \+ <i>C<\/i>$/,
    );
  });

  it("splits inline runs so the letters carry <i> and <b>", () => {
    const content: Inline[] = [
      { kind: "text", text: "the 𝑘-th Laplacian 𝑳" },
      { kind: "text", text: "𝑘", style: { sub: true } },
    ];
    const blocks: Block[] = [{ kind: "paragraph", id: "b1", pageIndex: 0, content }];
    const mapped = mapMathLetters(blocks);
    const p = mapped[0] as Extract<Block, { kind: "paragraph" }>;
    expect(renderInlines(p.content, { images: {} })).toBe(
      "the <i>k</i>-th Laplacian <b><i>L</i></b><sub><i>k</i></sub>",
    );
    // The input is left alone.
    expect((content[0] as { text: string }).text).toContain("𝑘");
  });

  it("maps nav labels and alt text without markup, and leaves ids and hrefs", () => {
    const nav = [{ label: "5.1 The 𝑘-core", target: "p5-b3" }];
    expect(mapMathLetters(nav)).toEqual([{ label: "5.1 The k-core", target: "p5-b3" }]);
    // An equation's alt reads like the prose around it.
    const figure = { kind: "figure", id: "float-p3-1", alt: "Equation (2): 𝑳𝑘 = 𝐵𝑘ᵀ𝐵𝑘" };
    expect(mapMathLetters(figure)).toEqual({ ...figure, alt: "Equation (2): Lk = BkᵀBk" });
    const same = [{ label: "plain", target: "x" }];
    expect(mapMathLetters(same)).toBe(same);
  });
});
