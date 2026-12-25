// W-1730: each glyph's own position, size, font and (for TeX's cmex) name, read from pdf.js's
// operator list, for the formulas read from their glyphs (`math/equation-text.ts`). The text
// items pdf.js gives join glyphs into runs and lose the glyphs' own boxes and cmex's names; the
// operator list keeps them.

import type { FontInfo, PathBox, RawItem } from "../types.ts";

/** One glyph inside an equation, in page points, y down. */
export interface EqGlyph {
  /** The glyph's Unicode text ("" when the font gives none). */
  text: string;
  /** Left and right of its advance box. */
  x0: number;
  x1: number;
  baseline: number;
  /** Font size. */
  size: number;
  /** The PDF's font name, without a subset prefix ("CMMI10", "NimbusRomNo9L-ReguItal"). */
  font: string;
  /** The glyph's name in the font, for TeX's cmex glyphs ("summationdisplay", "parenleftBig"). */
  name?: string;
}

/** A horizontal rule (a filled thin rectangle or a stroked line), page points, y down. */
export interface EqRule {
  x0: number;
  x1: number;
  y: number;
  thickness: number;
}

export interface EquationLayout {
  glyphs: EqGlyph[];
  rules: EqRule[];
}

/** W-1730: W-03's maths signs (operators, arrows, maths letters) and the radical sign. */
export const MATH_SIGN = /[√∀-⋿⟀-⟯⦀-⧿⨀-⫿\u{1d400}-\u{1d7ff}]/u;

/**
 * W-1730: whether a page's glyphs are walked for their own boxes. Each reason is a cheap test
 * of what the extractor already has; a page none of them names does no extra work. Maths: a
 * maths font or sign (W-03) and a thin level rule (a fraction bar or a root's top), the
 * formulas the text runs can't place.
 */
export function glyphPageWanted(
  items: RawItem[],
  fonts: Record<string, FontInfo>,
  paths: PathBox[],
  isMathFont: (name: string) => boolean,
): boolean {
  const maths =
    items.some((it) => isMathFont(fonts[it.font]?.name ?? "") || MATH_SIGN.test(it.text)) &&
    mathRules(paths).length > 0;
  return maths;
}

type Matrix = [number, number, number, number, number, number];

/** The pdf.js operator codes the walk follows. */
export interface MathOps {
  save: number;
  restore: number;
  transform: number;
  paintFormXObjectBegin: number;
  paintFormXObjectEnd: number;
  beginGroup: number;
  endGroup: number;
  beginText: number;
  setTextMatrix: number;
  moveText: number;
  setLeadingMoveText: number;
  setLeading: number;
  nextLine: number;
  setFont: number;
  setCharSpacing: number;
  setWordSpacing: number;
  setHScale: number;
  setTextRise: number;
  showText: number;
  showSpacedText: number;
  nextLineShowText: number;
  nextLineSetSpacingShowText: number;
}

/** What the walk needs to know of a font: its name, and whether its glyphs can be placed. */
export interface MathFont {
  /** The PDF's font name, subset prefix included or not. */
  name: string;
  /** A Type 3 font or a vertical one: its glyphs' boxes are not read (the equation declines). */
  unplaced?: boolean;
  /** The font's own /Differences, code → glyph name, if any. */
  differences?: Map<number, string>;
}

/**
 * TeX's cmex10 encoding (from cmex10.pfb): the glyph name of each code. pdf.js gives these
 * glyphs as unrelated letters ("X" for a display summation), so the name is what says what each
 * is; a font's own /Differences take precedence.
 */
const CMEX_NAMES = [
  "parenleftbig parenrightbig bracketleftbig bracketrightbig floorleftbig floorrightbig ceilingleftbig ceilingrightbig braceleftbig bracerightbig angbracketleftbig angbracketrightbig vextendsingle vextenddouble slashbig backslashbig",
  "parenleftBig parenrightBig parenleftbigg parenrightbigg bracketleftbigg bracketrightbigg floorleftbigg floorrightbigg ceilingleftbigg ceilingrightbigg braceleftbigg bracerightbigg angbracketleftbigg angbracketrightbigg slashbigg backslashbigg",
  "parenleftBigg parenrightBigg bracketleftBigg bracketrightBigg floorleftBigg floorrightBigg ceilingleftBigg ceilingrightBigg braceleftBigg bracerightBigg angbracketleftBigg angbracketrightBigg slashBigg backslashBigg slashBig backslashBig",
  "parenlefttp parenrighttp bracketlefttp bracketrighttp bracketleftbt bracketrightbt bracketleftex bracketrightex bracelefttp bracerighttp braceleftbt bracerightbt braceleftmid bracerightmid braceex arrowvertex",
  "parenleftbt parenrightbt parenleftex parenrightex angbracketleftBig angbracketrightBig unionsqtext unionsqdisplay contintegraltext contintegraldisplay circledottext circledotdisplay circleplustext circleplusdisplay circlemultiplytext circlemultiplydisplay",
  "summationtext producttext integraltext uniontext intersectiontext unionmultitext logicalandtext logicalortext summationdisplay productdisplay integraldisplay uniondisplay intersectiondisplay unionmultidisplay logicalanddisplay logicalordisplay",
  "coproducttext coproductdisplay hatwide hatwider hatwidest tildewide tildewider tildewidest bracketleftBig bracketrightBig floorleftBig floorrightBig ceilingleftBig ceilingrightBig braceleftBig bracerightBig",
  "radicalbig radicalBig radicalbigg radicalBigg radicalbt radicalvertex radicaltp arrowvertexdbl arrowtp arrowbt bracehtipdownleft bracehtipdownright bracehtipupleft bracehtipupright arrowdbltp arrowdblbt",
]
  .join(" ")
  .split(" ");

/** cmsy's two glyphs with no character of their own: \not's slash and \mapsto's bar. */
const CMSY_NAMES = new Map([
  [0x36, "negationslash"],
  [0x37, "mapstochar"],
]);

const CMEX = /^(?:CMEX\d+|LMMathExtension\d+)$/i;
const CMSY = /^(?:CMB?SY\d+|LMMathSymbols\d+)$/i;

/** The font name without a subset prefix ("ABCDEF+CMMI10" → "CMMI10"). */
export const baseFontName = (name: string) => name.replace(/^[A-Z]{6}\+/, "");

function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}
const apply = (m: Matrix, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
];
const toMatrix = (a: ArrayLike<number>): Matrix => [
  Number(a[0]) || 0,
  Number(a[1]) || 0,
  Number(a[2]) || 0,
  Number(a[3]) || 0,
  Number(a[4]) || 0,
  Number(a[5]) || 0,
];

/**
 * The page's glyphs as `EqGlyph`s, in page points (y down, by the viewport transform `vt`).
 * Spaces are left out. A glyph not drawn upright, or in a font whose glyphs can't be placed,
 * is kept with no text and no name, so an equation holding it declines (it can't be written).
 * `spaces`, when given, takes the index of each glyph that a space glyph is drawn before (W-2125).
 */
export function mathGlyphs(
  OPS: MathOps,
  ops: { fnArray: number[]; argsArray: unknown[] },
  vt: Matrix,
  fontOf: (id: string) => MathFont,
  names?: Map<object, string>,
  spaces?: Set<number>,
): EqGlyph[] {
  type State = {
    ctm: Matrix;
    font: string;
    size: number;
    tc: number;
    tw: number;
    th: number;
    rise: number;
  };
  let st: State = { ctm: vt, font: "", size: 0, tc: 0, tw: 0, th: 1, rise: 0 };
  const stack: State[] = [];
  let tm: Matrix = [1, 0, 0, 1, 0, 0];
  let tlm: Matrix = [1, 0, 0, 1, 0, 0];
  let leading = 0;
  const out: EqGlyph[] = [];
  const fonts = new Map<string, MathFont & { base: string }>();
  const font = (id: string) => {
    let f = fonts.get(id);
    if (!f) {
      const info = fontOf(id);
      f = { ...info, base: baseFontName(info.name) };
      fonts.set(id, f);
    }
    return f;
  };
  const move = (tx: number, ty: number) => {
    tlm = multiply(tlm, [1, 0, 0, 1, tx, ty]);
    tm = tlm;
  };
  const show = (glyphs: unknown[]) => {
    const f = font(st.font);
    for (const g of glyphs) {
      if (typeof g === "number") {
        tm = multiply(tm, [1, 0, 0, 1, (-g / 1000) * st.size * st.th, 0]);
        continue;
      }
      if (!g || typeof g !== "object") continue;
      const glyph = g as {
        width?: number;
        unicode?: string;
        isSpace?: boolean;
        originalCharCode?: number;
      };
      const w = ((glyph.width ?? 0) / 1000) * st.size;
      const m = multiply(st.ctm, tm);
      const [x0, baseline] = apply(m, 0, st.rise);
      const [x1] = apply(m, w * st.th, st.rise);
      // y down after vt: an upright glyph has m[0] > 0, m[3] < 0 and nothing turned
      const upright =
        Math.abs(m[1]) < 1e-6 && Math.abs(m[2]) < 1e-6 && m[0] > 0 && m[3] < 0 && !f.unplaced;
      const unicode = names?.get(glyph) ?? glyph.unicode ?? "";
      const code = glyph.originalCharCode;
      // (not by isSpace: TeX's math italic draws ψ at code 32, the space's code)
      if (!/^\s*$/u.test(unicode) || CMEX.test(f.base)) {
        const size = Math.abs(m[3]) * st.size;
        const at = { x0, x1: Math.max(x0, x1), baseline, size, font: f.base };
        let name: string | undefined;
        if (code !== undefined && CMEX.test(f.base))
          name = f.differences?.get(code) ?? CMEX_NAMES[code];
        else if (code !== undefined && CMSY.test(f.base) && !f.differences?.has(code))
          name = CMSY_NAMES.get(code);
        if (!upright) out.push({ ...at, text: "" });
        else if (name) out.push({ ...at, text: "", name });
        else if (/^\p{L}{2,3}$/u.test(unicode)) {
          // a ligature (ﬀ, ﬁ in a word of text): one glyph a letter, its advance shared
          const letters = [...unicode];
          const step = (at.x1 - at.x0) / letters.length;
          letters.forEach((c, k) => {
            out.push({ ...at, text: c, x0: at.x0 + k * step, x1: at.x0 + (k + 1) * step });
          });
        } else out.push({ ...at, text: unicode });
      } else if (w > 0) spaces?.add(out.length);
      const advance = w + st.tc + (glyph.isSpace ? st.tw : 0);
      tm = multiply(tm, [1, 0, 0, 1, advance * st.th, 0]);
    }
  };
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    const args = (ops.argsArray[i] ?? []) as unknown[];
    switch (fn) {
      case OPS.save:
        stack.push({ ...st });
        break;
      case OPS.restore:
        st = stack.pop() ?? st;
        break;
      case OPS.transform:
        st.ctm = multiply(st.ctm, toMatrix(args as number[]));
        break;
      case OPS.paintFormXObjectBegin: {
        stack.push({ ...st });
        const matrix = args[0] as ArrayLike<number> | null;
        if (matrix) st.ctm = multiply(st.ctm, toMatrix(matrix));
        break;
      }
      case OPS.beginGroup: {
        stack.push({ ...st });
        const group = args[0] as { matrix?: ArrayLike<number> | null } | undefined;
        if (group?.matrix) st.ctm = multiply(st.ctm, toMatrix(group.matrix));
        break;
      }
      case OPS.endGroup:
      case OPS.paintFormXObjectEnd:
        st = stack.pop() ?? st;
        break;
      case OPS.beginText:
        tm = tlm = [1, 0, 0, 1, 0, 0];
        break;
      case OPS.setTextMatrix: {
        const m = (args[0] && typeof args[0] === "object" ? args[0] : args) as ArrayLike<number>;
        tm = tlm = toMatrix(m);
        break;
      }
      case OPS.moveText:
        move(Number(args[0]) || 0, Number(args[1]) || 0);
        break;
      case OPS.setLeadingMoveText:
        leading = -(Number(args[1]) || 0);
        move(Number(args[0]) || 0, Number(args[1]) || 0);
        break;
      case OPS.setLeading:
        leading = Number(args[0]) || 0;
        break;
      case OPS.nextLine:
        move(0, -leading);
        break;
      case OPS.setFont:
        st.font = String(args[0]);
        st.size = Number(args[1]) || 0;
        break;
      case OPS.setCharSpacing:
        st.tc = Number(args[0]) || 0;
        break;
      case OPS.setWordSpacing:
        st.tw = Number(args[0]) || 0;
        break;
      case OPS.setHScale:
        st.th = (Number(args[0]) || 100) / 100;
        break;
      case OPS.setTextRise:
        st.rise = Number(args[0]) || 0;
        break;
      case OPS.showText:
      case OPS.showSpacedText:
        if (Array.isArray(args[0])) show(args[0]);
        break;
      case OPS.nextLineShowText:
        move(0, -leading);
        if (Array.isArray(args[0])) show(args[0]);
        break;
      case OPS.nextLineSetSpacingShowText:
        st.tw = Number(args[0]) || 0;
        st.tc = Number(args[1]) || 0;
        move(0, -leading);
        if (Array.isArray(args[2])) show(args[2]);
        break;
    }
  }
  return out;
}

/** W-1730: a rule no thicker than this many points can be a fraction bar or a radical's top. */
export const MATH_RULE_MAX_PT = 1.5;

/** The page's thin horizontal paths, as rules (fraction bars, radical tops, overlines). */
export function mathRules(paths: PathBox[] | undefined): EqRule[] {
  const rules: EqRule[] = [];
  for (const p of paths ?? []) {
    const { x, y, width, height } = p.box;
    if (p.shading || height > MATH_RULE_MAX_PT || width <= 1 || width < 2 * height) continue;
    rules.push({ x0: x, x1: x + width, y: y + height / 2, thickness: Math.max(height, 0.2) });
  }
  return rules;
}

/** The glyphs and rules of a box on the page (an equation's region): those whose middle is in it. */
export function layoutIn(
  glyphs: EqGlyph[],
  rules: EqRule[],
  box: { x: number; y: number; width: number; height: number },
): { glyphs: EqGlyph[]; rules: EqRule[] } {
  const inX = (v: number) => v >= box.x && v <= box.x + box.width;
  const inY = (v: number) => v >= box.y && v <= box.y + box.height;
  return {
    // a glyph's middle: half way along its advance, a third of its size above its baseline;
    // W-1731: a radical sign may hang below its baseline (TeX's do), so its middle may be a
    // third of its size below it
    glyphs: glyphs.filter(
      (g) =>
        inX((g.x0 + g.x1) / 2) &&
        (inY(g.baseline - g.size / 3) || (g.text === "√" && inY(g.baseline + g.size / 3))),
    ),
    // W-1731: a rule only when it lies wholly inside: a longer one belongs to a larger formula
    rules: rules.filter((r) => inX(r.x0) && inX(r.x1) && inY(r.y)),
  };
}
