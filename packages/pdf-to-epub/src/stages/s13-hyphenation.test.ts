import { describe, expect, it } from "vitest";
import { candidate, line, para, show, textPara } from "../../test/stream.ts";
import type { Block, HeadingBlock, Line, ParagraphBlock } from "../types.ts";
import { buildLexicon, decideHyphen, lineJoin, resolveHyphens } from "./s13-hyphenation.ts";

/** A paragraph from printed lines, then S13 over it plus the given context paragraphs. */
function resolve(lines: string[], ...context: string[]): string {
  const p = para(lines.map((t, i) => line(t, 50, 60 + 12 * i)));
  const blocks: Block[] = [p, ...context.map((t) => textPara(t))];
  resolveHyphens(blocks);
  return show(p.content);
}

describe("S13 line joins (W-50, W-53)", () => {
  it("marks hyphen and dash line ends only", () => {
    expect(lineJoin("a beauti-", "ful")).toEqual({ kind: "join", mark: "hyphen" });
    expect(lineJoin("a beauti­", "ful")).toEqual({ kind: "join", mark: "hyphen" });
    expect(lineJoin("and then—", "nothing")).toEqual({ kind: "join", mark: "dash" });
    expect(lineJoin("and then", "— nothing")).toEqual({ kind: "join", mark: "dash" });
    expect(lineJoin("with,--", "I")).toEqual({ kind: "join", mark: "dash" });
    expect(lineJoin("a non‑", "breaking")).toBeUndefined();
    expect(lineJoin("plain", "words")).toBeUndefined();
  });
});

describe("S13 hyphenation (W-50…W-53)", () => {
  it("joins a word the book spells whole elsewhere", () => {
    expect(resolve(["it was beauti-", "ful today"], "a beautiful day")).toBe(
      "it was beautiful today",
    );
  });

  it("never touches a mid-line hyphen", () => {
    expect(resolve(["a heaven-sent gift", "came"])).toBe("a heaven-sent gift came");
  });

  it("keeps a compound the book writes hyphenated mid-line", () => {
    expect(resolve(["it was heaven-", "sent, they said"], "a heaven-sent gift")).toBe(
      "it was heaven-sent, they said",
    );
  });

  it("uses compound evidence across a numeric subscript boundary (W-1200)", () => {
    const run = (prefix: string, context: string, href?: string) => {
      const p = textPara("");
      p.content = [
        { kind: "text", text: "from A" },
        { kind: "text", text: "2", style: { sub: true } },
        { kind: "text", text: prefix, href },
        { kind: "join", mark: "hyphen" },
        { kind: "text", text: "carrier", href },
      ];
      resolveHyphens([p, textPara(context)]);
      return show(p.content);
    };
    expect(run("-AB-", "A2-AB-carrier")).toContain("-AB-carrier");
    expect(run("-AB-", "A2-ABcarrier")).toContain("-ABcarrier");
    expect(run(" AB-", "A2-AB-carrier")).toContain(" ABcarrier");
    expect(run("-AB-", "ABcarrier A2-AB-carrier")).toContain("-AB-carrier");
    expect(run("-AB-", "ABcarrier A2-ABcarrier A2-AB-carrier")).toContain("-ABcarrier");
    expect(run("-AB-", "ABcarrier A2-AB-carrier", "https://example.org")).toContain("-ABcarrier");
  });

  it("requires contiguous compound evidence without repeated hyphens (W-1200)", () => {
    const resolveWithEvidence = (evidence: ParagraphBlock) => {
      const p: ParagraphBlock = {
        ...textPara(""),
        content: [
          { kind: "text", text: "A" },
          { kind: "text", text: "2", style: { sub: true } },
          { kind: "text", text: "-AB-" },
          { kind: "join", mark: "hyphen" },
          { kind: "text", text: "carrier" },
        ],
      };
      const result = resolveHyphens([p, textPara("ABcarrier"), evidence]);
      expect(result.unhyphenated).toBe(false);
      return show(p.content);
    };
    const split: ParagraphBlock = {
      ...textPara(""),
      content: [
        { kind: "text", text: "A2-AB-" },
        { kind: "image", imageId: "x", alt: "illustration" },
        { kind: "text", text: "carrier" },
      ],
    };
    const withNote: ParagraphBlock = {
      ...textPara(""),
      content: [
        { kind: "text", text: "A2-AB-" },
        { kind: "noteref", noteId: "n", marker: "1" },
        { kind: "text", text: "carrier" },
      ],
    };
    const linked: ParagraphBlock = {
      ...textPara(""),
      content: [
        { kind: "text", text: "A2-AB-" },
        { kind: "text", text: "carrier", href: "https://example.org" },
      ],
    };
    expect([
      resolveWithEvidence(textPara("A2-AB--carrier")),
      resolveWithEvidence(split),
      resolveWithEvidence(linked),
      resolveWithEvidence(withNote),
      resolveWithEvidence(textPara("A2-AB-carrier A2--ABcarrier")),
      resolveWithEvidence(textPara("A2‐AB‐carrier A2‐ABcarrier")),
    ]).toEqual([
      "A2-ABcarrier",
      "A2-ABcarrier",
      "A2-ABcarrier",
      "A2-ABcarrier",
      "A2-AB-carrier",
      "A2-ABcarrier",
    ]);
  });

  it("preserves suffix evidence and document votes when recovering a full compound (W-1200)", () => {
    const subscriptBreak = () => {
      const p = textPara("");
      p.content = [
        { kind: "text", text: "from A" },
        { kind: "text", text: "2", style: { sub: true } },
        { kind: "text", text: "-AB-" },
        { kind: "join", mark: "hyphen" },
        { kind: "text", text: "carrier" },
      ];
      return p;
    };
    const suffix = subscriptBreak();
    resolveHyphens([suffix, textPara("AB-carrier")]);
    expect(show(suffix.content)).toContain("-AB-carrier");

    const compound = subscriptBreak();
    const lineBreak = (left: string, right: string) =>
      para([line(left, 50, 60), line(right, 50, 72)]);
    const unrelated = lineBreak("peri-", "pheral");
    const result = resolveHyphens([
      unrelated,
      lineBreak("extra-", "ordinary"),
      lineBreak("delib-", "erate"),
      compound,
      textPara("extraordinary deliberate ABcarrier A2-AB-carrier"),
      ...Array.from({ length: 6 }, () => lineBreak("trans-", "criber")),
    ]);
    expect(result.unhyphenated).toBe(false);
    expect(show(unrelated.content)).toBe("peripheral");
    expect(show(compound.content)).toContain("-AB-carrier");
  });

  it("keeps the hyphen before a capital or a digit", () => {
    expect(resolve(["the Anglo-", "Saxon kings"])).toBe("the Anglo-Saxon kings");
    expect(resolve(["in the non-", "Euclidean case"])).toBe("in the non-Euclidean case");
    expect(resolve(["COVID-", "19 cases"])).toBe("COVID-19 cases");
  });

  it("keeps the hyphen after a Greek letter (W-2309)", () => {
    expect(resolve(["1 mM β-", "mercaptoethanol was"])).toBe("1 mM β-mercaptoethanol was");
  });

  it("joins when there is no evidence either way", () => {
    expect(resolve(["we must re-", "examine it"])).toBe("we must reexamine it");
  });

  it("keeps two frequent words apart", () => {
    expect(
      resolve(["she was self-", "aware now"], "the self is", "self and self", "aware, aware"),
    ).toBe("she was self-aware now");
  });

  it("joins at a soft hyphen whatever the evidence", () => {
    expect(resolve(["she was self­", "aware now"], "self self aware aware")).toBe(
      "she was selfaware now",
    );
  });

  it("joins with an inflection as evidence", () => {
    // "pass" and "age" are both frequent, so without "passages" the hyphen would stay.
    expect(resolve(["the pass-", "age was dark"], "pass pass age age")).toBe(
      "the pass-age was dark",
    );
    expect(resolve(["the pass-", "age was dark"], "pass pass age age passages")).toBe(
      "the passage was dark",
    );
  });

  it("joins a word broken in a line set in capitals only where the book writes it whole", () => {
    const run = (book: string, kind: (l: Line[]) => Block = candidate) => {
      const b = kind([line("HOW BET-", 50, 60), line("TER WORK IS DONE", 50, 72)]);
      resolveHyphens([b, textPara(book)]);
      return show((b as HeadingBlock).content);
    };
    expect(run("a better day")).toBe("HOW BETTER WORK IS DONE");
    const head = candidate([line("HOW BET-", 50, 60), line("TER WORK", 50, 72)]) as HeadingBlock;
    head.kind = "heading";
    head.navLabel = "HOW BET-TER WORK";
    resolveHyphens([head, textPara("a better day")]);
    expect(head.navLabel).toBe("HOW BETTER WORK");
    expect(run("a good day")).toBe("HOW BET-TER WORK IS DONE");
    expect(run("a better bet-ter day of bet-ter work")).toBe("HOW BET-TER WORK IS DONE");
    expect(run("a better day", para)).toBe("HOW BETTER WORK IS DONE");
    const mixed = para([line("The BET-", 50, 60), line("TER firm", 50, 72)]);
    resolveHyphens([mixed, textPara("a better day")]);
    expect(show(mixed.content)).toBe("The BET-TER firm");
  });

  it("keeps the hyphen before a formula's letter", () => {
    const lex = buildLexicon([textPara("a pseudo word")]);
    expect(decideHyphen("pseudo", "𝑟", lex).join).toBe(false);
    expect(decideHyphen("pseudo", "random", lex).join).toBe(true);
  });

  it("does not count the halves of line-end hyphens as words", () => {
    const p = para([line("the self-", 50, 60), line("aware cat", 50, 72)]);
    const lex = buildLexicon([p]);
    expect(lex.words.get("self")).toBeUndefined();
    expect(lex.words.get("cat")).toBe(1);
    expect(decideHyphen("self", "aware", lex).step).toBe("no-evidence");
  });

  it("puts no space at a dash in an unspaced book, and a space in a spaced one", () => {
    expect(resolve(["and then—", "nothing at all"], "it was—so to speak—gone")).toBe(
      "and then—nothing at all",
    );
    expect(resolve(["and then —", "nothing at all"], "it was — so to speak — gone")).toBe(
      "and then — nothing at all",
    );
    expect(resolve(["and then—", "nothing at all"], "it was — so — gone")).toBe(
      "and then— nothing at all",
    );
  });

  it("keeps the space before a dash that opens a line and has a space after it (W-2395)", () => {
    const close = "it was—so to speak—gone";
    expect(resolve(["the acts", "– who signs"], close)).toBe("the acts – who signs");
    expect(resolve(["the acts", "—who signs"], close)).toBe("the acts—who signs");
  });

  it("keeps a hyphen that W-50 does not cover, with no space", () => {
    expect(resolve(["in 1990-", "91 it rained"])).toBe("in 1990-91 it rained");
  });

  it("keeps a web address's line-end hyphen between two words of the book only", () => {
    const url = ["see https://a.example/a-favela-", "protagoniza/ now"];
    expect(resolve(url, "The favela. It protagoniza.")).toBe(
      "see https://a.example/a-favela-protagoniza/ now",
    );
    // A half that is no word: the line broke inside a word.
    expect(resolve(url, "The favela.")).toBe("see https://a.example/a-favelaprotagoniza/ now");
    // Both halves are words, but so is the joined word.
    expect(resolve(["https://a.example/the-in-", "form/ now"], "in a form, inform")).toBe(
      "https://a.example/the-inform/ now",
    );
    // Outside an address nothing changes.
    expect(resolve(["a new favela-", "protagoniza now"], "The favela. It protagoniza.")).toBe(
      "a new favelaprotagoniza now",
    );
  });

  it("removes every join marker and counts the decisions", () => {
    const p = para([
      line("a beauti-", 50, 60),
      line("ful and self-", 50, 72),
      line("aware day", 50, 84),
    ]);
    const r = resolveHyphens([p, textPara("self self aware aware beautiful")]);
    expect(p.content.some((i) => i.kind === "join")).toBe(false);
    expect([r.joined, r.kept]).toEqual([1, 1]);
    expect(r.rules).toEqual({ "W-52.4": 1, "W-52.5": 1 });
    expect(show((p as ParagraphBlock).content)).toBe("a beautiful and self-aware day");
  });
});

describe("S13 references that looked like notes (W-2260)", () => {
  // Ten real compounds and two broken words: a book set without word breaks, by its text alone.
  const compounds = "red green blue brown black white grey pink gold teal".split(" ");
  const broken = (pairs: string[][], y: number): Line[] =>
    pairs.flatMap(([a, b], i) => [
      line(`the ${a}-`, 50, y + 24 * i),
      line(`${b} one.`, 50, y + 12 + 24 * i),
    ]);
  const book = () => {
    const text = para(broken([...compounds.map((c) => [c, "tinted"]), ["beauti", "ful"]], 60));
    const entries = [
      para(
        broken(
          [
            ["wonder", "ful"],
            ["char", "acter"],
          ],
          400,
        ),
      ),
      para(
        broken(
          [
            ["pat", "tern"],
            ["sur", "face"],
          ],
          460,
        ),
      ),
    ];
    const words = textPara("a beautiful wonderful character pattern surface");
    return { text, entries, words };
  };

  it("have no say in whether the book hyphenates", () => {
    const { text, entries, words } = book();
    const listed = new Set(entries.flatMap((e) => e.lines ?? []));
    const r = resolveHyphens([text, words, ...entries], undefined, undefined, listed);
    expect(r.unhyphenated).toBe(true);
    expect(show(text.content)).toContain("the red-tinted one.");
    // Their own broken words are still decided by the book's words.
    expect(show((entries[0] as ParagraphBlock).content)).toContain("wonderful");
  });

  it("nor as items of a list that the text's own items share", () => {
    const { text, entries, words } = book();
    const own = textPara("An item of the text.");
    const item = (p: ParagraphBlock) => ({ marker: "", content: p.content, lines: p.lines });
    const list: Block = {
      kind: "list",
      id: "l",
      pageIndex: 0,
      ordered: true,
      items: [own, ...entries].map(item),
      lines: [own, ...entries].flatMap((p) => p.lines ?? []),
    };
    const listed = new Set(entries.flatMap((e) => e.lines ?? []));
    expect(resolveHyphens([text, words, list], undefined, undefined, listed).unhyphenated).toBe(
      true,
    );
  });

  it("while a book's other text has one", () => {
    const { text, entries, words } = book();
    expect(resolveHyphens([text, words, ...entries]).unhyphenated).toBe(false);
  });
});
