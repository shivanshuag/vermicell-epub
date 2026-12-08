// WP-BO: maths in running text. Scripts on a small line (W-12), capitals in scripts (W-109),
// the gap after stacked scripts (W-08) and accents carried onto a letter with no precomposed
// form (W-116).
import { describe, expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import type { RawItem } from "../types.ts";
import { cleanRuns } from "./s2-characters.ts";
import { markSmallCaps } from "./s2-smallcaps.ts";
import { buildLines } from "./s3-lines.ts";

/** S2 and S3 as the converter runs them: clean runs, small caps, then lines. */
function lines(items: RawItem[]) {
  const page = itemsPage(items);
  // Font ids as pdf.js gives them; the names are only in the page's font table.
  page.fonts.g_d0_fm = { id: "g_d0_fm", name: "CMMI7" };
  page.fonts.g_d0_fb = { id: "g_d0_fb", name: "CMBX10" };
  page.fonts.g_d0_fa = { id: "g_d0_fa", name: "CMR10" };
  const clean = cleanRuns(page);
  return buildLines({ ...clean, runs: markSmallCaps(clean.runs) }, 0);
}
const scripts = (got: ReturnType<typeof lines>) =>
  got[0]?.runs.map((r) => `${r.script ?? ""}${r.text}`).join(" ");
const html = (got: ReturnType<typeof lines>) =>
  got[0]?.runs
    .map(
      (r) => `${r.gapBefore === "space" ? " " : ""}${r.script ? `${r.script}(${r.text})` : r.text}`,
    )
    .join("");

// A 10 pt symbol and its 7 pt index, set 1.5 pt lower; letters half an em wide.
const sym = (text: string, x: number, baseline = 100) =>
  item(text, x, baseline, { width: 6, font: "g_d0_fb" });
const sub = (text: string, x: number, baseline = 101.5) =>
  item(text, x, baseline, { size: 7, width: [...text].length * 3, font: "g_d0_fm" });
const sup = (text: string, x: number, baseline = 96.5) =>
  item(text, x, baseline, { size: 7, width: [...text].length * 3, font: "g_d0_fm" });

describe("W-12 a small line whose indices outnumber their symbols (changed in WP-BO)", () => {
  it("reads the symbols' baseline as the line's (should fire)", () => {
    // "q_{t,i} = q_{t,i}T_t, k_{s,i} = k_{s,i}T_s": more index letters than symbols.
    const got = lines([
      sym("q", 20),
      sub("t,i", 26),
      sym("=", 39),
      sym("q", 50),
      sub("t,i", 56),
      sym("T", 65),
      sub("t", 71),
      sym(",", 74, 100),
      sym("k", 84),
      sub("s,i", 90),
      sym("=", 103),
      sym("k", 114),
      sub("s,i", 120),
      sym("T", 129),
      sub("s", 135),
    ]);
    expect(got).toHaveLength(1);
    expect(got[0]?.size).toBe(10);
    expect(scripts(got)).toBe("q subt,i = q subt,i T subt , k subs,i = k subs,i T subs");
  });

  it("leaves a small line with a large symbol in it alone (should not fire)", () => {
    // A note in 7 pt: its words start after spaces, so they are the line's own text.
    const got = lines([
      item("where the sum", 20, 101.5, { size: 7, width: 40 }),
      sym("Σ", 63),
      item("runs over every index", 72, 101.5, { size: 7, width: 60 }),
    ]);
    expect(got[0]?.size).toBe(7);
    expect(got[0]?.runs.find((r) => r.text === "where the sum")?.script).toBeUndefined();
  });
});

describe("W-109 a capital in a script is not small caps (changed in WP-BO)", () => {
  it("leaves a capital index unstyled (should fire)", () => {
    const got = lines([
      item("where", 0, 100, { width: 24, font: "g_d0_fa" }),
      sym("B", 28),
      sub("Q", 34),
      item("(x) is", 39, 100, { width: 20, font: "g_d0_fa" }),
    ]);
    const q = got[0]?.runs.find((r) => r.text === "Q");
    expect(q?.script).toBe("sub");
    expect(q?.style.smallCaps).toBe(false);
  });

  it("still finds small caps on their capitals' baseline (should not fire)", () => {
    const got = lines([
      item("T", 0, 100, { width: 6, font: "g_d0_fa" }),
      item("HE MORNING", 6, 100, { size: 7.5, width: 40, font: "g_d0_fa" }),
      item("came early", 49, 100, { width: 40, font: "g_d0_fa" }),
    ]);
    expect(got[0]?.runs.find((r) => r.text === "HE MORNING")?.style.smallCaps).toBe(true);
  });
});

describe("W-08 the gap after stacked scripts (changed in WP-BO)", () => {
  it("measures from the longer of the stack (should fire)", () => {
    // b_r^Q(x): the superscript Q is drawn first and is the longer; the subscript r comes
    // last in x order and ends well before the bracket.
    const got = lines([
      item("where", 0, 100, { width: 24, font: "g_d0_fa" }),
      sym("b", 28),
      { ...sup("Q", 34), width: 6 },
      sub("r", 34),
      item("(x) = 0", 40.5, 100, { width: 28, font: "g_d0_fa" }),
    ]);
    expect(html(got)).toBe("where bsub(r)sup(Q)(x) = 0");
  });

  it("keeps a space after a stack when the gap is a word space (should not fire)", () => {
    const got = lines([
      item("where", 0, 100, { width: 24, font: "g_d0_fa" }),
      sym("b", 28),
      { ...sup("Q", 34), width: 6 },
      sub("r", 34),
      item("is the", 42.5, 100, { width: 24, font: "g_d0_fa" }),
    ]);
    expect(html(got)).toBe("where bsub(r)sup(Q) is the");
  });
});

describe("W-116 an accent carried onto a letter with no precomposed form (changed in WP-BO)", () => {
  const accent = (x: number) => item("˜", x, 97.5, { width: 5, font: "g_d0_fa" });
  it("gives the letter the combining mark (should fire)", () => {
    const got = lines([
      item("let", 0, 100, { width: 14, font: "g_d0_fa" }),
      accent(19.5),
      item("Q", 19, 100, { width: 8, font: "g_d0_fa" }),
      item("be", 31, 100, { width: 10, font: "g_d0_fa" }),
    ]);
    expect(got[0]?.text).toBe("let Q̃ be");
  });

  it("leaves a sign that comes before the letter, not over it (should not fire)", () => {
    // A times sign a font maps to "ˆ", set between two letters.
    const got = lines([
      item("real", 0, 100, { width: 18, font: "g_d0_fa" }),
      item("m", 22, 100, { width: 9, font: "g_d0_fa" }),
      item("ˆ", 31.5, 100, { width: 8, font: "g_d0_fa" }),
      item("m", 41, 100, { width: 9, font: "g_d0_fa" }),
    ]);
    expect(got[0]?.text).not.toContain("m̂");
  });

  it("composes a letter Unicode has, as before (should not fire)", () => {
    const got = lines([
      item("se", 0, 100, { width: 10, font: "g_d0_fa" }),
      accent(10),
      item("nor", 10, 100, { width: 15, font: "g_d0_fa" }),
    ]);
    expect(got[0]?.text).toBe("señor");
  });
});
