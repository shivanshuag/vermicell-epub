// W-07 letter-spaced items, W-107 drop caps (book level), W-108 glyphs, W-109 small caps.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { corpusPath, hasCorpus } from "../../test/corpus.ts";
import { line, page, run } from "../../test/lines.ts";
import { extractor } from "../../test/pdf.ts";
import type { Block, Line, PageLines, Run } from "../types.ts";
import { cleanRuns, cleanText } from "./s2-characters.ts";
import { finishDropcaps } from "./s2-dropcaps.ts";
import {
  countLigatures,
  glyphNameToUnicode,
  mapDingbatBullets,
  mapSymbolEncodings,
  repairSymbolFonts,
  undoSymbolPua,
} from "./s2-glyphs.ts";
import { markSmallCaps } from "./s2-smallcaps.ts";
import { buildLines } from "./s3-lines.ts";
import { signPiecesOnly } from "./s9-paragraphs.ts";
import { joinSignPieces } from "./s18-inlines.ts";

describe("W-07 letter-spaced text in one item", () => {
  it("closes up spaced letters, keeping wider gaps as word breaks", () => {
    expect(cleanText("F r a n k e n s t e i n ;")).toBe("Frankenstein;");
    expect(cleanText("C H A P T E R  I")).toBe("CHAPTER I");
    expect(cleanText("T H E   E N D.")).toBe("THE END.");
  });
  it("leaves ordinary text and single letters in prose alone", () => {
    expect(cleanText("I am a man")).toBe("I am a man");
    expect(cleanText("the points x y z here")).toBe("the points x y z here");
    expect(cleanText("A B")).toBe("A B");
  });
});

/** A drop-cap line as S3 leaves it: the big letter glued to the first line, then two beside. */
function dropcapPage(cap: string, first: string, index = 0): PageLines {
  const capRun = run(cap, 60, 120, { size: 40, width: 28 });
  capRun.y = 92;
  capRun.height = 32;
  const firstLine: Line = {
    ...line(first, 92, 100, { runs: [capRun, run(first, 92, 100)] }),
    dropcap: true,
  };
  firstLine.text = `${cap}${first}`;
  return page(index, [
    firstLine,
    line("second line beside the cap", 92, 112),
    line("third line under it at the margin", 60, 124 + 4),
    line("A dog barked as large dogs do, and the alarm rang.", 60, 140),
  ]);
}

describe("W-107 drop caps, book level", () => {
  it("keeps a space after a one-letter word when the glued form is not a word", () => {
    const r = finishDropcaps([dropcapPage("A", "large rose tree")]);
    expect(r.pages[0]?.lines[0]?.text).toBe("A large rose tree");
    expect(r.spaced).toBe(1);
  });
  it("glues when the joined form is the word", () => {
    const pages = [dropcapPage("A", "larm rang out"), dropcapPage("T", "he morning", 1)];
    const r = finishDropcaps(pages);
    expect(r.pages[0]?.lines[0]?.text).toBe("Alarm rang out");
    expect(r.pages[1]?.lines[0]?.text).toBe("The morning");
    expect(r.spaced).toBe(0);
  });
  it("marks the lines beside the cap, not those below it", () => {
    const r = finishDropcaps([dropcapPage("T", "he morning")]);
    expect(r.pages[0]?.lines.map((l) => Boolean(l.besideDropcap))).toEqual([
      false,
      true,
      false,
      false,
    ]);
  });
});

describe("W-108 ligatures and unmapped glyphs", () => {
  it("counts ligatures", () => {
    expect(countLigatures("ﬁnd the ﬂuﬀy")).toBe(3);
    expect(cleanText("ﬁnd the ﬂuﬀy")).toBe("find the fluffy");
  });
  it("reads standard glyph names", () => {
    expect(glyphNameToUnicode("f_i")?.text).toBe("fi");
    expect(glyphNameToUnicode("f_f_l")?.text).toBe("ffl");
    expect(glyphNameToUnicode("uni00E9")?.text).toBe("é");
    expect(glyphNameToUnicode("uni00660069")?.text).toBe("fi");
    expect(glyphNameToUnicode("u1F600")?.text).toBe("😀");
    expect(glyphNameToUnicode("a.sc")).toEqual({ text: "a", smallCaps: true });
    expect(glyphNameToUnicode("one.osf")).toEqual({ text: "1", oldstyle: true });
    expect(glyphNameToUnicode("quoteright")?.text).toBe("’");
    expect(glyphNameToUnicode("g123")).toBeUndefined();
    expect(glyphNameToUnicode("uniE001")).toBeUndefined();
  });
  it("remaps a symbol-font's private-use text only when the book's words confirm it", () => {
    const words = "the cat sat on a mat and the dog ran to the park".split(" ");
    const pua = (s: string) =>
      [...s].map((c) => String.fromCharCode(0xf000 + c.charCodeAt(0))).join("");
    const mk = (text: string, font: string): Run => ({ ...run(text, 0, 0), font });
    const good: Run[] = [];
    for (let i = 0; i < 30; i++) good.push(mk(words.join(" "), "body"));
    const runs = [...good, ...Array.from({ length: 5 }, () => mk(pua(words.join(" ")), "sym"))];
    expect(undoSymbolPua(pua("cat"))).toBe("cat");
    const ok = repairSymbolFonts(runs);
    expect(ok.accepted).toEqual(["sym"]);
    expect(ok.runs.at(-1)?.text).toBe(words.join(" "));
    expect(ok.unmapped).toBe(0);
    // Too few words to check: left alone, and counted for the garble score.
    const few = repairSymbolFonts([...good, mk(pua("the cat"), "sym")]);
    expect(few.rejected).toEqual(["sym"]);
    expect(few.unmapped).toBe(7);
  });
  it("W-1081: writes a lone symbol or dingbat bullet as its own character", () => {
    const names: Record<string, string> = {
      s: "ABCDEF+SymbolMT",
      w: "Wingdings-Regular",
      z: "GHIJKL+ZapfDingbatsITC",
      b: "Body-Roman",
    };
    const mk = (text: string, font: string): Run => ({ ...run(text, 0, 0), font });
    const out = mapDingbatBullets(
      [
        mk("\uf0b7", "s"),
        mk("\uf0a7 ", "w"),
        mk("\uf0d8", "w"),
        mk("r", "z"),
        mk("v", "w"),
        mk("r", "b"),
        mk("rv", "z"),
        mk("\uf0b7", "b"),
      ],
      (id) => names[id] ?? "",
    ).map((r) => r.text);
    expect(out).toEqual(["•", "▪ ", "➢", "❒", "❖", "r", "rv", "\uf0b7"]);
  });
});

describe("W-109 small caps", () => {
  it("finds synthetic small caps beside full capitals and sets their size", () => {
    const runs = [
      run("T", 60, 100, { size: 10, font: "Minion-Regular" }),
      run("HE MORNING", 66, 100, { size: 7.5, font: "Minion-Regular" }),
    ];
    const out = markSmallCaps(runs);
    expect(out[1]?.style.smallCaps).toBe(true);
    expect(out[1]?.capSize).toBe(10);
    expect(out[0]?.style.smallCaps).toBe(false);
  });
  it("ignores smaller capitals outside the ratio, or in another family", () => {
    const tiny = markSmallCaps([run("Text", 60, 100), run("ACME", 90, 100, { size: 5 })]);
    expect(tiny[1]?.style.smallCaps).toBe(false);
    const other = markSmallCaps([
      run("Text", 60, 100, { font: "Minion" }),
      run("ACME", 90, 100, { size: 7.5, font: "Helvetica" }),
    ]);
    expect(other[1]?.style.smallCaps).toBe(false);
  });
  it("gives a font-named small-caps run its neighbour's size or B", () => {
    const sc = run("chapter one", 60, 100, { size: 8, font: "MinionSC" });
    sc.style.smallCaps = true;
    expect(markSmallCaps([sc], 11)[0]?.capSize).toBe(11);
  });
});

describe("W-107 on alice", () => {
  it.skipIf(!hasCorpus("alice"))("rejoins all 12 drop caps, with A large spaced", async () => {
    const session = await extractor.open(new Uint8Array(readFileSync(corpusPath("alice"))));
    const pages: PageLines[] = [];
    try {
      for await (const p of session.pages()) {
        if (p.entry !== "items") continue;
        pages.push({ ...p, lines: buildLines(cleanRuns(p), p.index) } as unknown as PageLines);
      }
    } finally {
      await session.close();
    }
    const r = finishDropcaps(pages);
    const firsts = r.pages.flatMap((p) =>
      p.lines.filter((l) => l.dropcap).map((l) => l.text.split(" ")[0]),
    );
    expect(firsts.length).toBe(12);
    expect(firsts).toContain("Alice");
    expect(firsts).toContain("“Curiouser");
    const rose = r.pages.flatMap((p) => p.lines).find((l) => l.dropcap && l.text.startsWith("A "));
    expect(rose?.text.startsWith("A large rose-tree")).toBe(true);
    expect(r.beside).toBe(24);
  });
});

describe("W-1246 symbol fonts read in their own encodings", () => {
  const names: Record<string, string> = {
    s: "ABCDEF+SymbolMT",
    t: "Symbol",
    w: "Wingdings-Regular",
    w3: "ABCDEF+Wingdings3",
    z: "ZapfDingbats",
    b: "Body-Roman",
  };
  const mk = (text: string, font: string): Run => ({ ...run(text, 0, 0), font });
  const map = (text: string, font: string) =>
    mapSymbolEncodings([mk(text, font)], (id) => names[id] ?? "")[0]?.text;
  const pua = (s: string) =>
    [...s].map((c) => String.fromCharCode(0xf000 + c.charCodeAt(0))).join("");

  it("reads Symbol's codes as Greek letters, signs and arrows", () => {
    expect(map(pua("a+b=p"), "s")).toBe("α+β=π");
    expect(map(pua("DWSl"), "t")).toBe("ΔΩΣλ");
    expect(map("\uf0af \uf0ad \uf0b3 \uf0ce \uf0e5 \uf0b7 \uf0a2", "s")).toBe("↓ ↑ ≥ ∈ ∑ • ′");
    expect(map("\uf0ec\uf0ef\uf0ee \uf0fe \uf0c6 \uf0b0 \uf02d", "s")).toBe("⎧⎪⎩ ⎭ ∅ ° −");
  });
  it("reads Wingdings, Wingdings 3 and Zapf Dingbats codes", () => {
    expect(map("\uf0e0 \uf0f3 \uf0fc \uf0fb \uf076 \uf06c", "w")).toBe("➡ ⬄ ✓ ✗ ❖ ●");
    expect(map("\uf075 \uf023 \uf024", "w3")).toBe("► ↑ ↓");
    expect(map("\uf033 \uf06c \uf0d4 \uf0ac", "z")).toBe("✓ ● ➔ ①");
  });
  it("leaves codes with no entry, other ranges and other fonts alone", () => {
    expect(map("\uf0b7 \uf042", "w")).toBe("\uf0b7 \uf042");
    expect(map("\uf061", "b")).toBe("\uf061");
    expect(map("abc", "s")).toBe("abc");
  });
  it("W-1081: a lone F0B7 in a font named only by its resource is a bullet", () => {
    const out = mapDingbatBullets(
      [mk("\uf0b7", "n"), mk("\uf0b7", "b"), mk("\uf0b7 x", "n")],
      (id) => ({ n: "CIDFont+F7", b: "Body-Roman" })[id] ?? "",
    ).map((r) => r.text);
    expect(out).toEqual(["•", "\uf0b7", "\uf0b7 x"]);
  });
});

describe("W-1247 big-sign pieces", () => {
  it("writes the Adobe glyph list's piece codes as the Unicode pieces", () => {
    expect(cleanText("\uf8f1\uf8f4\uf8f2\uf8f4\uf8f3")).toBe("⎧⎪⎨⎪⎩");
    expect(cleanText("\uf8eb x \uf8f6 \uf8ee y \uf8fb")).toBe("⎛ x ⎞ ⎡ y ⎦");
    expect(cleanText("\uf8e9 2020")).toBe("© 2020");
  });
  it("reads a tall sign's pieces as the sign, once", () => {
    const text = (t: string) => {
      const blocks = [
        { kind: "paragraph", inlines: [{ kind: "text", text: t }] },
      ] as unknown as Block[];
      joinSignPieces(blocks);
      return (blocks[0] as unknown as { inlines: Array<{ text: string }> }).inlines[0]?.text;
    };
    expect(text("S = ⎧⎪⎪⎨ a :- b. ⎪⎪⎪⎬ x")).toBe("S = { a :- b. x");
    expect(text("a. ⎩ c ⎭, d")).toBe("a. c }, d");
    expect(text("⎡ PRED ⎢ ʻBookʼ ⎤⎥ ⎣ CASE ⎦")).toBe("[ PRED ʻBookʼ CASE ]");
    expect(text("x⎪y")).toBe("x y");
    expect(text("⌠ ⎮ ⌡ f dx")).toBe("∫ f dx");
    expect(text("no  pieces  here")).toBe("no  pieces  here");
  });
  it("finds a paragraph of nothing but pieces", () => {
    const para = (...texts: string[]) =>
      ({ lines: texts.map((t, i) => line(t, 50, 100 + 12 * i)) }) as unknown as Parameters<
        typeof signPiecesOnly
      >[0];
    expect(signPiecesOnly(para("⎪⎪⎪", "⎨ ⎪"))).toBe(true);
    expect(signPiecesOnly(para("⎧ x = 1"))).toBe(false);
    expect(signPiecesOnly(para("* * *"))).toBe(false);
  });
});
