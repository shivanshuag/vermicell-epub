// W-1910 to W-1913: Hindi typed in fonts from before Unicode, which draw it at Latin codes.
import type { PDFPageProxy } from "pdfjs-dist";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { bodyText, line, page as linesPage } from "../../test/lines.ts";
import { pageGlyphs, readLegacyFonts } from "../extract/pdfjs.ts";
import { pageTextBroken, textLayerGiveUp } from "../stages/s4-book-triage.ts";
import { detectFurniture } from "../stages/s5-furniture.ts";
import type { PageTriage } from "../types.ts";
import { drawsSigns, hasLegacyName, legacyReading } from "./legacy-hindi.ts";
import { compose, writingOrder } from "./shaped.ts";

/** The keys that take no width in a font of the typewriter layout. */
const TYPED_SIGNS = "sSqwaZ`~+";

type Font = { name?: string; signs?: string; width?: number; wide?: Record<string, number> };

/** The text of a page that draws `shown` ([font id, characters]) with `fonts`. */
function read(fonts: Record<string, Font>, ...shown: Array<[string, string]>) {
  const O = pdfjs.OPS;
  const page = {
    commonObjs: {
      has: (id: string) => id in fonts,
      get: (id: string) => ({ name: fonts[id]?.name ?? "ABCDEF+Some" }),
    },
  } as unknown as PDFPageProxy;
  const glyph = (font: Font, unicode: string) => ({
    unicode,
    originalCharCode: unicode.charCodeAt(0),
    fontChar: unicode,
    width: font.wide?.[unicode] ?? (font.signs?.includes(unicode) ? 4 : (font.width ?? 500)),
  });
  const ops = { fnArray: [O.beginText as number], argsArray: [[]] as unknown[] };
  for (const [id, text] of shown) {
    ops.fnArray.push(O.setFont, O.showText);
    ops.argsArray.push([id, 10], [[...text].map((c) => glyph(fonts[id] as Font, c))]);
  }
  const drawn = pageGlyphs(pdfjs as never, page, ops);
  const legacy = readLegacyFonts(pdfjs as never, page, ops, drawn);
  return { text: writingOrder(drawn.glyphs.map((g) => g.named ?? g.text).join("")), legacy };
}
const typed: Record<string, Font> = {
  hi: { signs: TYPED_SIGNS },
  en: { name: "ABCDEF+Serif" },
};

describe("W-1910 Hindi typewriter fonts", () => {
  it("reads the typed keys in writing order", () => {
    expect(read(typed, ["hi", "tyok;q ds fy, fgUnh esa dk;Z gS"]).text).toBe(
      "जलवायु के लिए हिन्दी में कार्य है",
    );
  });

  it("leaves Latin set in a Latin font beside it", () => {
    const { text, legacy } = read(typed, ["hi", "ty es dk;Z gS "], ["en", "Sqwaw As Is"]);
    expect(text).toBe("जल मे कार्य है Sqwaw As Is");
    expect(legacy).toEqual({ read: true, unread: [] });
  });

  it("tells the layout by its widths, not by a name", () => {
    const drawn = new Map([..."sSqcdegi"].map((c) => [c, "sSq".includes(c) ? 4 : 500] as const));
    expect(legacyReading("Some", drawn)).toBeDefined();
    expect(legacyReading("Some", new Map([...drawn].map(([c]) => [c, 500])))).toBeUndefined();
    // A name is asked where the page draws too few letters, and never against the widths.
    expect(legacyReading("ABCDEF+KrutiDev010", new Map([["d", 500]]))).toBeDefined();
    expect(legacyReading("ABCDEF+KrutiDev010", new Map([["s", 500]]))).toBeUndefined();
    expect(legacyReading("Some", new Map([["d", 500]]))).toBeUndefined();
    // Nor in a font that has its Unicode characters.
    expect(
      legacyReading(
        "ABCDEF+KrutiDev010",
        new Map([
          ["क", 500],
          [".", 200],
        ]),
      ),
    ).toBeUndefined();
  });

  it("joins the two parts of a letter in the layout that draws them apart", () => {
    const parts = { hi: { signs: TYPED_SIGNS, wide: { Q: 200 } } };
    expect(read(parts, ["hi", "osQ iQy ty esa gS"]).text).toBe("के फल जल में है");
    // The old form of "झ" is a "भ" with the tail.
    expect(read(parts, ["hi", "rqHksQ ty esa gS"]).text).toBe("तुझे जल में है");
    // The tail can come after the "र" below its letter, and makes "क्र" of a "त्र".
    expect(read(parts, ["hi", "oqQizQ ozQks/ ty"]).text).toBe("कुफ्र क्रोध जल");
    expect(
      read({ hi: { signs: TYPED_SIGNS, wide: { Q: 200, "=": 220 } } }, ["hi", "f=kQ;k ty esa gS"])
        .text,
    ).toBe("क्रिया जल में है");
  });

  it("reads brackets and a half letter where a font draws them, by their widths", () => {
    const wide = (more: Record<string, number>) => ({ hi: { signs: TYPED_SIGNS, wide: more } });
    expect(read(wide({ ")": 625, "(": 180 }), ["hi", "fl) ( ty esa gS"]).text).toBe(
      "सिद्ध ; जल में है",
    );
    expect(read(wide({ ")": 405, "(": 405 }), ["hi", "(ty) esa gS"]).text).toBe("(जल) में है");
    expect(read(wide({ "=": 357 }), ["hi", "ty {ks=k esa gS"]).text).toBe("जल क्षेत्र में है");
    expect(read(wide({ "=": 524 }), ["hi", "ty {ks= esa gS"]).text).toBe("जल क्षेत्र में है");
  });

  it("reads the layout made for typesetting", () => {
    const fonts = { hi: { signs: "ÈÍÎÒ¢¸Ô" } };
    expect(read(fonts, ["hi", "⁄Ê◊ ‚ ¬Ã È„Ò"]).legacy.read).toBe(true);
    expect(read(fonts, ["hi", "⁄Ê◊ ∑ ¡Ÿ „Ò¢–"]).text).toBe("राम के जन हैं।");
  });
});

describe("W-2050 the typewriter layout made for Sanskrit", () => {
  const SIGNS = `${TYPED_SIGNS}–‚•±Þß`;
  const fonts = (name: string, k = 260) => ({
    sa: { name, signs: SIGNS, width: 600, wide: { k } },
  });

  it("reads its own keys", () => {
    expect(read(fonts("ABCDEF+ManuBoldA"), ["sa", "xq.k% ¼1-2½ yks‚di x³Âk L=h"]).text).toBe(
      "गुणः (१.२) लो॒कप गङ्गा स्त्री",
    );
    expect(read(fonts("ABCDEF+ManuA"), ["sa", "'kkókkf.k lgòkkf.k"]).text).toBe("शास्त्राणि सहस्राणि");
    expect(read(fonts("ABCDEF+ManuBoldA"), ["sa", "ç•ÏR;–A"]).text).toBe("प्र१॒॑कृत्य॑।");
  });

  it("needs the name, a narrow stem and no key it doesn't know", () => {
    expect(hasLegacyName("ABCDEF+ManuBoldA")).toBe(true);
    const widths = (text: string, k = 260) =>
      new Map([...text].map((c) => [c, SIGNS.includes(c) ? 4 : c === "k" ? k : 600] as const));
    const variant = (name: string, w: Map<string, number>) => legacyReading(name, w)?.["%"];
    expect(variant("ABCDEF+ManuBoldA", widths("dkfsqa%"))).toBe("ः");
    expect(variant("ABCDEF+ManuA", widths("dkf'"))).toBe("ः");
    expect(variant("ABCDEF+Some", widths("dkjisqa%"))).toBe(":");
    expect(variant("Manu", widths("dkf", 600))).toBeUndefined();
    expect(variant("ABCDEF+ManuA", widths("dkf¶"))).toBeUndefined();
  });
});

describe("the Nepali layout", () => {
  const SIGNS = `]{}|'"[\\+F«Þ`;
  const fonts = (name = "Preeti", f = 207) => ({
    ne: { name, signs: SIGNS, width: 600, wide: { f, l: 183, L: 208, ".": 157 } },
  });

  it("W-2051 reads its keys", () => {
    expect(read(fonts(), ["ne", `l;Gb"/ sd{ ;"o{ sf]6 ljBf`]).text).toBe("सिन्दूर कर्म सूर्य कोट विद्या");
  });

  it("W-2052 reads the key of visarga and colon by what stands before it", () => {
    expect(read(fonts(), ["ne", "gdM cf;g M zflGtM M–"]).text).toBe("नमः आसन : शान्तिः :-");
  });

  it("W-2051 needs the name, a narrow stem and no key it doesn't know", () => {
    const widths = (text: string, f = 207) =>
      new Map([...text].map((c) => [c, SIGNS.includes(c) ? 0 : c === "f" ? f : 600] as const));
    expect(legacyReading("ABCDEF+Preeti", widths("fsd]{"))?.s).toBe("क");
    expect(legacyReading("ABCDEF+PreetiBold", widths("fsd]{"))?.s).toBe("क");
    expect(legacyReading("ABCDEF+Some", widths("fsd]{"))).toBeUndefined();
    expect(legacyReading("Preeti", widths("fsd]{", 600))).toBeUndefined();
    expect(legacyReading("Preeti", widths("fsd]{&"))).toBeUndefined();
  });
});

describe("W-1911 a layout that is not known", () => {
  const count = (text: string) => {
    const n = new Map<string, number>();
    for (const c of text) n.set(c, (n.get(c) ?? 0) + 1);
    return n;
  };
  const text = "gfd]kjL lkf{ gf]kfn{ k|hf]u tyf l;h{gf ub}{ cfPsf] 5 ".repeat(3);
  const widths = (none: string) =>
    new Map([...count(text).keys()].map((c) => [c, none.includes(c) ? 0 : 500] as const));

  it("is a font with several signs that take no width", () => {
    expect(drawsSigns(count(text), widths("]{}|"))).toBe(true);
    expect(drawsSigns(count(text), widths("]"))).toBe(false);
    expect(drawsSigns(count("gf]{}|"), widths("]{}|"))).toBe(false);
  });

  it("is no font of accents, and none whose letters all lack a width", () => {
    expect(drawsSigns(count("e´a`o¨".repeat(20)), new Map([..."´`¨"].map((c) => [c, 0])))).toBe(
      false,
    );
    expect(drawsSigns(count(text), widths(text))).toBe(false);
  });

  it("is no font that maps its text to another script and leaves a few signs out", () => {
    const latin = "%&Cabcdabcd".repeat(8);
    const known = new Map([..."%&Cabcd"].map((c) => [c, "%&C".includes(c) ? 0 : 500] as const));
    expect(drawsSigns(count(latin), known)).toBe(true);
    expect(drawsSigns(count(latin + "कतपम".repeat(60)), known)).toBe(false);
  });

  it("is no font of a subset numbered from 1 up, where digits' codes can be marks", () => {
    const numbered = [..."\u0002\u0003\u0004\u0005"];
    expect(drawsSigns(count(text + numbered.join("")), widths("]{}|"))).toBe(false);
  });

  const page = (chars: number, legacyChars?: number): PageTriage =>
    ({
      index: 0,
      kind: "text",
      chars,
      letters: chars,
      legacyChars,
      garble: { replacement: 0, privateUse: 0, control: 0, fractions: 0 },
    }) as unknown as PageTriage;

  it("refuses the book, or the page, that is written in it", () => {
    expect(textLayerGiveUp([page(1000, 900)])?.code).toBe("broken-text");
    expect(textLayerGiveUp([page(1000, 50)])?.code).not.toBe("broken-text");
    expect(pageTextBroken(page(1000, 900))).toBe(true);
    expect(pageTextBroken(page(1000))).toBe(false);
  });
});

describe("W-1912 signs in writing order", () => {
  it("moves a sign over a letter back across a space, but not one that stands beside its letter", () => {
    const order = (...units: string[]) => writingOrder(units.map((u) => `\uffff${u}`).join(""));
    expect(order("म", "ै", " ", "ं", "न")).toBe("मैं न");
    expect(order("र", " ", "ऻ", "ा", "न")).toBe("र ऻान");
  });

  const drawn = (...parts: string[]) => writingOrder(parts.map((p) => `￿${p}`).join(""));

  it("makes a half letter whole with its stem, over the signs between them", () => {
    expect(drawn("ख्", "ा")).toBe("ख");
    expect(drawn("श्र्", "े", "ा", "ष्", "ठ")).toBe("श्रेष्ठ");
    expect(drawn("ण्", "ो")).toBe("णे");
    expect(drawn("ि", "ं", "स्", "म")).toBe("स्मिं");
  });

  it("keeps a sign with the half letter it is typed after", () => {
    expect(drawn("य", "स्", "ि", "म", "न्")).toBe("यस्मिन्");
    expect(drawn("ि", "स्", "थ्", "ि", "त")).toBe("स्थिति");
    expect(drawn("श", "ि", "क्", "ं", "त")).toBe("शक्तिं");
    expect(drawn("म", "न", "ि", "त")).toBe("मनति");
  });

  it("puts a Vedic accent after its syllable, once", () => {
    expect(drawn("ि", "॒", "म्", "ा", "॒", "त्र")).toBe("मि॒त्र");
    expect(drawn("श", "॑", "ं")).toBe("शं॑");
  });

  it("moves a sign back over the space it was typed after", () => {
    expect(drawn("म", "े", " ", "ं", "घ", "र")).toBe("में घर");
  });

  it("writes signs drawn in parts, or twice, as one", () => {
    expect(compose("काेइ")).toBe("कोइ");
    expect(compose("हैे")).toBe("है");
    expect(compose("अाज")).toBe("आज");
  });

  it("reads the colon's key as a visarga inside a word or after a word that ends in one", () => {
    expect(read(typed, ["hi", "ty nq%[k gS"]).text).toBe("जल दुःख है");
    expect(read(typed, ["hi", "ty vr% esa gS"]).text).toBe("जल अतः में है");
    expect(read(typed, ["hi", "gS uke% esa ty"]).text).toBe("है नाम: में जल");
  });
});

describe("W-1913 a rule typed under the running heads", () => {
  const pages = (rule: string, y: (i: number) => number) =>
    Array.from({ length: 6 }, (_, i) =>
      linesPage(i, [
        line(rule, 60, y(i)),
        ...Array.from({ length: 20 }, (_, k) => line(bodyText(i, k), 60, 80 + 14 * k)),
      ]),
    );
  const kinds = (rule: string, y: (i: number) => number) =>
    detectFurniture(pages(rule, y)).pages.map((p) => p.lines[0]?.furnitureRule);

  it("goes with them when it stands at one height", () => {
    expect(kinds("~".repeat(40), () => 60)).toEqual(Array(6).fill("W-1913"));
  });
  it("stays when it moves about, as a form's blanks do", () => {
    expect(kinds("_".repeat(40), (i) => 100 + 17 * i)).not.toContain("W-1913");
  });
  it("stays when it is short, as a scene break is", () => {
    expect(kinds("***", () => 60)).not.toContain("W-1913");
  });
});
