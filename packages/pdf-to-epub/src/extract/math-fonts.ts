// W-1793, W-1794: maths glyphs whose text layer is wrong, read from evidence in the document.
// Some typesetters embed maths fonts whose Unicode map says nothing (U+FFFD, a control code) or
// names the wrong character (the code read as a Latin-1 letter: "¼" for "=", "ð Þ" for
// parentheses, "j" for a bar). The glyph's own outline, already loaded by pdf.js, is the
// evidence used here: a handful of signs have shapes no letter has (two level bars, one level
// bar, a cross, a thin upright bar, a raised dot, round and square brackets), and a character
// that always has a counter or a dot ("¼", "þ", "j", "0") cannot be drawn by one contour.
// A font whose recognised signs all sit at the codes TeX's OMS encoding gives them is read
// through that encoding (W-1794). What no evidence reads is kept as U+FFFC, the object
// replacement character, and shown as a picture of its formula (W-1782); it is never dropped.

/** W-1793: the object replacement character: a drawn glyph no evidence reads. */
export const UNREAD_GLYPH = "￼";
/** W-1793: the Latin-1 letters and signs broken maths fonts are read as, in mark order. */
export const LATIN_SUSPECTS = "¼½¾ðÐÞþ";
/** W-1793: an unread glyph whose font named one of `LATIN_SUSPECTS` is marked U+FFF0 on (unassigned
 * code points no text keeps), so that where no picture can be made it keeps the font's text. */
export const UNREAD_LATIN = 0xfff0;
/** W-1793: the mark of an unread glyph that the font gave `text` for. */
export const unreadMark = (text: string) => {
  const i = LATIN_SUSPECTS.indexOf(text);
  return i < 0 ? UNREAD_GLYPH : String.fromCharCode(UNREAD_LATIN + i);
};

/** A glyph's outline in em, as pdf.js draws it (DrawOPS: move, line, curve, quad, close). */
type Path = ArrayLike<number>;

interface Contour {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  points: number;
  curved: boolean;
  /** The contour's corner points (line and curve ends), em. */
  at: Array<[number, number]>;
  /** Its outline traced: the corners and points along each curve, em. */
  trace: Array<[number, number]>;
}

/** W-1793: a contour smaller than this (em) both ways is no ink (a stray move). */
const INK_MIN_EM = 0.005;
/** W-1793: the most points an outline may hold to be read here (a sign is simple). */
const MAX_PATH_NUMBERS = 2048;

/** The outline's contours, or undefined for a path these ops do not describe. */
export function contours(path: Path | undefined): Contour[] | undefined {
  if (!path || path.length > MAX_PATH_NUMBERS) return undefined;
  const out: Contour[] = [];
  let cur: Contour | undefined;
  const add = (x: number, y: number) => {
    if (!cur || !Number.isFinite(x + y)) return false;
    cur.x0 = Math.min(cur.x0, x);
    cur.y0 = Math.min(cur.y0, y);
    cur.x1 = Math.max(cur.x1, x);
    cur.y1 = Math.max(cur.y1, y);
    cur.points++;
    cur.at.push([x, y]);
    cur.trace.push([x, y]);
    return true;
  };
  for (let i = 0; i < path.length; ) {
    const op = path[i++];
    if (op === 0) {
      const x = path[i++] as number;
      const y = path[i++] as number;
      cur = { x0: x, y0: y, x1: x, y1: y, points: 0, curved: false, at: [], trace: [] };
      out.push(cur);
      if (!add(x, y)) return undefined;
    } else if (op === 1) {
      if (!add(path[i++] as number, path[i++] as number)) return undefined;
    } else if (op === 2 || op === 3) {
      if (!cur) return undefined;
      const n = op === 2 ? 3 : 2;
      const p: Array<[number, number]> = [cur.at[cur.at.length - 1] as [number, number]];
      for (let k = 0; k < n; k++) p.push([path[i++] as number, path[i++] as number]);
      cur.curved = true;
      const [ex, ey] = p[n] as [number, number];
      if (!add(ex, ey)) return undefined;
      // points along the curve, for shapes judged between corners
      const end = cur.trace.pop() as [number, number];
      for (const t of [0.25, 0.5, 0.75]) cur.trace.push(bezier(p, t));
      cur.trace.push(end);
    } else if (op !== 4) return undefined;
  }
  return out.filter((c) => c.x1 - c.x0 > INK_MIN_EM || c.y1 - c.y0 > INK_MIN_EM);
}

/** A point on a Bézier curve of control points `p` at `t`. */
function bezier(p: Array<[number, number]>, t: number): [number, number] {
  let q = p;
  while (q.length > 1)
    q = q.slice(1).map(([x, y], k) => {
      const [px, py] = q[k] as [number, number];
      return [px + (x - px) * t, py + (y - py) * t] as [number, number];
    });
  return q[0] as [number, number];
}

/** W-1793: a bar is at most this thick (em). */
const BAR_MAX_EM = 0.12;
/** W-1793: and at least this many times as long as it is thick. */
const BAR_MIN_RATIO = 2.5;
/** W-1793: a raised sign's foot is at least this high over the baseline (em). */
const RAISED_MIN_EM = 0.08;
/** W-1793: a bracket reaches at least this far under the baseline (em). */
const BRACKET_DEPTH_EM = 0.1;
/** W-1793: and is at least this tall (em). */
const BRACKET_MIN_EM = 0.75;
/** W-1793: a round bracket's one stroke has at most this many corners; a brace has more. */
const PAREN_MAX_POINTS = 16;
/** W-1793: a bar has at most this many corners (rounded ends add two). */
const BAR_MAX_POINTS = 8;
/** W-1793: a one-contour cross has at most this many corners (rounded bar ends add some). */
const CROSS_MAX_POINTS = 20;
/** W-1793: a prime is this tall at least and at most (em): an accent is lower, a slash taller. */
const PRIME_MIN_EM = 0.35;
const PRIME_MAX_EM = 0.7;
/** W-1793: an upright bar ("|") is at least this tall (em): a comma's or a semicolon's tail is
 * shorter. */
const STEM_MIN_EM = 0.5;
/** W-1793: a dot is at most this wide and tall (em). */
const DOT_MAX_EM = 0.16;
/** W-1793: two strokes are one length when their ends agree within this share of it. */
const SAME_SPAN = 0.08;

/** W-1788: the most corners a plus-minus drawn as one contour may have (twelve for its bars and
 * stem, more where the bars' ends are rounded). */
const PLUS_MINUS_MAX_POINTS = 24;
/** W-1788: a ring (∘) is round: its width over its height, either way, at most this. */
const RING_ROUND = 1.15;
/** W-1788: a ring's two outlines share a centre within this (em). */
const RING_CENTRE_EM = 0.03;
/** W-1788: a ring stands clear of the baseline by this (em) at least: a letter "o" overshoots
 * it, and sits on it. */
const RING_RAISED_EM = 0.03;
/** W-1788: a ring is at most this wide (em): an operator, not a capital "O". */
const RING_MAX_EM = 0.55;
/** W-1788: a ring's centre sits on the maths axis, between these heights (em); a degree sign
 * sits higher and is left unread. */
const RING_AXIS_EM: readonly [number, number] = [0.15, 0.4];

const w = (c: Contour) => c.x1 - c.x0;
const h = (c: Contour) => c.y1 - c.y0;
/** W-1793: a straight bar's corners sit on its box's sides within this (em): not slanted. */
const SQUARE_EM = 0.012;
const level = (c: Contour) =>
  h(c) <= BAR_MAX_EM &&
  w(c) >= BAR_MIN_RATIO * h(c) &&
  c.y0 >= RAISED_MIN_EM &&
  (c.curved || c.at.every(([x]) => x - c.x0 < SQUARE_EM || c.x1 - x < SQUARE_EM));
const upright = (c: Contour) =>
  w(c) <= BAR_MAX_EM &&
  h(c) >= STEM_MIN_EM &&
  h(c) >= BAR_MIN_RATIO * w(c) &&
  (c.curved || c.at.every(([, y]) => y - c.y0 < SQUARE_EM || c.y1 - y < SQUARE_EM));
const sameSpan = (a: Contour, b: Contour) =>
  Math.abs(a.x0 - b.x0) <= SAME_SPAN * w(a) && Math.abs(a.x1 - b.x1) <= SAME_SPAN * w(a);

/**
 * W-1793: the sign an outline draws, of those whose shape no letter shares, or undefined:
 * "=" (two level bars of one length, one over the other, above the baseline), "−" (one level
 * bar above the baseline), "+" (a cross: one twelve-cornered straight contour, or a level and an
 * upright bar crossing at their middles), "|" and "‖" (one or two thin upright bars), "·" (one
 * small round dot clear of the baseline), "(" ")" (one curved stroke reaching under the
 * baseline, its far side at mid-height) and "[" "]" (eight straight corners, the stem on the
 * opening side).
 */
export function outlineSign(path: Path | undefined): string | undefined {
  const cs = contours(path);
  if (!cs?.length || cs.length > 2) return undefined;
  const [a, b] = cs as [Contour, Contour | undefined];
  if (b) {
    if (level(a) && level(b) && sameSpan(a, b) && (a.y0 > b.y1 || b.y0 > a.y1)) return "=";
    if (
      upright(a) &&
      upright(b) &&
      Math.abs(a.y0 - b.y0) < BAR_MAX_EM &&
      (a.x0 > b.x1 || b.x0 > a.x1)
    )
      return "‖";
    const [bar, stem] = level(a) ? [a, b] : [b, a];
    if (level(bar) && upright(stem) && crossing(bar, stem)) return "+";
    if (underBar(a, b) || underBar(b, a)) return "±";
    if (ring(a, b) || ring(b, a)) return "∘";
    return undefined;
  }
  if (level(a) && a.points <= BAR_MAX_POINTS) return "−";
  if (upright(a) && a.points <= BAR_MAX_POINTS) return "|";
  if (a.points >= 12 && a.points <= CROSS_MAX_POINTS && cross(a)) return "+";
  if (plusMinus(a)) return "±";
  if (a.curved && w(a) <= DOT_MAX_EM && h(a) <= DOT_MAX_EM && a.y0 >= RAISED_MIN_EM) {
    const r = w(a) / Math.max(h(a), INK_MIN_EM);
    if (r > 0.7 && r < 1.4) return "·";
  }
  if (prime(a)) return "′";
  if (a.y0 <= -BRACKET_DEPTH_EM && h(a) >= BRACKET_MIN_EM && w(a) < 0.5 * h(a)) {
    const mid = (a.y0 + a.y1) / 2;
    const W = w(a);
    const near = (x: number, edge: number) => Math.abs(x - edge) <= 0.1 * W;
    if (a.curved && a.points <= PAREN_MAX_POINTS) {
      // a round bracket: one arc bowing out at mid-height and still near that side at the
      // shoulders (a brace's stem runs down the middle there), its two ends on the other side
      const at = (lo: number, hi: number) =>
        a.trace.filter(([, y]) => Math.abs(y - mid) >= lo * h(a) && Math.abs(y - mid) <= hi * h(a));
      const middle = at(0, 0.08);
      const shoulders = at(0.12, 0.3);
      const ends = a.trace.filter(([, y]) => y > a.y1 - 0.05 * h(a) || y < a.y0 + 0.05 * h(a));
      if (!middle.length || shoulders.length < 2 || !ends.length) return undefined;
      const xs = (ps: Array<[number, number]>) => ps.map(([x]) => x);
      const left =
        middle.some(([x]) => near(x, a.x0)) &&
        Math.min(...xs(shoulders)) <= a.x0 + 0.3 * W &&
        ends.every(([x]) => x >= a.x0 + 0.5 * W);
      const right =
        middle.some(([x]) => near(x, a.x1)) &&
        Math.max(...xs(shoulders)) >= a.x1 - 0.3 * W &&
        ends.every(([x]) => x <= a.x1 - 0.5 * W);
      if (left !== right) return left ? "(" : ")";
      return undefined;
    }
    if (!a.curved && a.points >= 8 && a.points <= 9) {
      // a square bracket: two corners make the stem's outer side, four the two hooks' ends
      const on = (edge: number) => a.at.filter(([x]) => near(x, edge));
      const ends = (edge: number) =>
        on(edge).every(([, y]) => y <= a.y0 + 0.15 * h(a) || y >= a.y1 - 0.15 * h(a));
      const [l, r] = [on(a.x0).length, on(a.x1).length];
      if (l === 2 && r === 4 && ends(a.x1)) return "[";
      if (r === 2 && l === 4 && ends(a.x0)) return "]";
    }
  }
  return undefined;
}

/**
 * W-1793: a prime: one narrow wedge leaning right, standing on or above the baseline, taller
 * than an accent or an apostrophe and shorter than a slash or a letter.
 */
function prime(c: Contour): boolean {
  const H = h(c);
  if (H < PRIME_MIN_EM || H > PRIME_MAX_EM || w(c) > 0.6 * H || c.points > 10) return false;
  if (c.y0 < -INK_MIN_EM * 4) return false;
  const top = c.trace.filter(([, y]) => y >= c.y1 - 0.15 * H).map(([x]) => x);
  const foot = c.trace.filter(([, y]) => y <= c.y0 + 0.15 * H).map(([x]) => x);
  if (!top.length || !foot.length) return false;
  // the top half to the right of the foot by most of the width
  return (
    Math.min(...top) - Math.max(...foot) > -0.05 &&
    Math.max(...top) - Math.min(...foot) > 0.6 * w(c)
  );
}

/** W-1788: a plus over a straight bar of its own width, clear below it: "±" in two parts. */
function underBar(plus: Contour, bar: Contour): boolean {
  return (
    plus.points >= 12 &&
    plus.points <= CROSS_MAX_POINTS &&
    cross(plus) &&
    !bar.curved &&
    bar.points <= BAR_MAX_POINTS &&
    h(bar) <= BAR_MAX_EM &&
    bar.y1 < plus.y0 &&
    bar.y0 >= -BAR_MAX_EM &&
    Math.abs(bar.x0 - plus.x0) <= SAME_SPAN * w(plus) &&
    Math.abs(bar.x1 - plus.x1) <= SAME_SPAN * w(plus)
  );
}

/**
 * W-1788: "±" drawn as one contour: a square box whose corners all lie on a thin upright stem
 * down its middle, on a bar along its foot or on one bar across its middle; both bars reach
 * both sides, and the stem alone reaches the top. A "⊥" has no middle bar, a "†" no foot, a
 * "Ŧ" its bar at the top.
 */
function plusMinus(c: Contour): boolean {
  const W = w(c);
  const H = h(c);
  if (c.points < 12 || c.points > PLUS_MINUS_MAX_POINTS) return false;
  if (W < 0.3 || W / H < 0.75 || W / H > 1.33 || c.y0 < -BAR_MAX_EM / 2) return false;
  const cx = (c.x0 + c.x1) / 2;
  const half = BAR_MAX_EM / 2 + 0.01;
  const off = c.at.filter(([x]) => Math.abs(x - cx) > half);
  const foot = off.filter(([, y]) => y <= c.y0 + BAR_MAX_EM);
  const middle = off.filter(([, y]) => y > c.y0 + BAR_MAX_EM);
  if (!foot.length || !middle.length) return false;
  const ys = middle.map(([, y]) => y);
  const [lo, hi] = [Math.min(...ys), Math.max(...ys)];
  if (hi - lo > BAR_MAX_EM || (lo + hi) / 2 < c.y0 + 0.3 * H || (lo + hi) / 2 > c.y0 + 0.7 * H)
    return false;
  const reach = (ps: Array<[number, number]>) =>
    ps.some(([x]) => x <= c.x0 + 0.03) && ps.some(([x]) => x >= c.x1 - 0.03);
  const top = c.at.filter(([, y]) => y >= c.y1 - 0.01);
  return reach(foot) && reach(middle) && top.every(([x]) => Math.abs(x - cx) <= half);
}

/** W-1788: a ring: two round curved outlines sharing a centre, one inside the other, small
 * and on the maths axis. */
function ring(outer: Contour, inner: Contour): boolean {
  const round = (c: Contour) => c.curved && w(c) <= RING_ROUND * h(c) && h(c) <= RING_ROUND * w(c);
  const centre = (c: Contour): [number, number] => [(c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2];
  const [ox, oy] = centre(outer);
  const [ix, iy] = centre(inner);
  return (
    round(outer) &&
    round(inner) &&
    inner.x0 > outer.x0 &&
    inner.x1 < outer.x1 &&
    inner.y0 > outer.y0 &&
    inner.y1 < outer.y1 &&
    Math.hypot(ox - ix, oy - iy) <= RING_CENTRE_EM &&
    w(outer) <= RING_MAX_EM &&
    outer.y0 >= RING_RAISED_EM &&
    oy >= RING_AXIS_EM[0] &&
    oy <= RING_AXIS_EM[1]
  );
}

/** A level bar and an upright one crossing near both their middles. */
function crossing(bar: Contour, stem: Contour): boolean {
  const cx = (stem.x0 + stem.x1) / 2;
  const cy = (bar.y0 + bar.y1) / 2;
  return (
    Math.abs(cx - (bar.x0 + bar.x1) / 2) < 0.15 * w(bar) &&
    Math.abs(cy - (stem.y0 + stem.y1) / 2) < 0.15 * h(stem) &&
    Math.abs(w(bar) - h(stem)) < 0.25 * w(bar)
  );
}

/** One straight contour shaped as a plus: a square box, its corners hugging two bars. */
function cross(c: Contour): boolean {
  const W = w(c);
  const H = h(c);
  if (W < 0.3 || H < 0.3 || W / H < 0.75 || W / H > 1.33) return false;
  const cx = (c.x0 + c.x1) / 2;
  const cy = (c.y0 + c.y1) / 2;
  if (cy < RAISED_MIN_EM) return false;
  // every corner lies on one of the two bars: within a bar's half thickness of a centre line
  const half = BAR_MAX_EM / 2 + 0.01;
  const onBar = c.at.every(([x, y]) => Math.abs(x - cx) <= half || Math.abs(y - cy) <= half);
  const reach = c.at.some(([, y]) => y >= c.y1 - 0.01) && c.at.some(([x]) => x <= c.x0 + 0.01);
  return onBar && reach;
}

/**
 * W-1793: the fewest contours a character's glyph has in any ordinary design: a counter, a
 * dot or a second part. An outline with fewer cannot draw it, so the text layer is wrong.
 */
const MIN_CONTOURS: Record<string, number> = {
  "¼": 3,
  "½": 3,
  "¾": 3,
  ð: 2,
  Ð: 2,
  Þ: 2,
  þ: 2,
  "0": 2,
  "6": 2,
  "8": 3,
  "9": 2,
  a: 2,
  b: 2,
  d: 2,
  e: 2,
  g: 2,
  i: 2,
  j: 2,
  o: 2,
  p: 2,
  q: 2,
  A: 2,
  B: 3,
  D: 2,
  O: 2,
  P: 2,
  Q: 2,
  R: 2,
  "!": 2,
  ":": 2,
  ";": 2,
  "=": 2,
  "?": 2,
  '"': 2,
  "%": 3,
};

/** W-1793: the Latin-1 letters and signs broken maths fonts are read as. */
const LATIN_SUSPECT = new RegExp(`^[${LATIN_SUSPECTS}]$`, "u");
// biome-ignore lint/suspicious/noControlCharactersInRegex: unmapped glyphs come as control codes.
const NO_TEXT = /^(?:[\u0000-\u001f\u007f-\u009f�])$/u;

/** W-1793: whether a glyph's text says nothing (U+FFFD, a control code). */
export const unreadText = (text: string) => NO_TEXT.test(text);

/** W-1793: whether the outline cannot draw the character the text layer gives. */
export function outlineDenies(text: string, path: Path | undefined): boolean {
  const need = MIN_CONTOURS[text];
  if (!need) return false;
  const cs = contours(path);
  return !!cs?.length && cs.length < need;
}

/** W-1793: whether a glyph's text is one a broken maths font may give for another sign. */
export const suspectText = (text: string) =>
  unreadText(text) || LATIN_SUSPECT.test(text) || text in MIN_CONTOURS;

/**
 * W-1794: TeX's OMS encoding, the layout of Computer Modern's maths symbol font (cmsy10), code by
 * code from 0 to 127. Source: the font table of cmsy10 in Donald E. Knuth, "The TeXbook",
 * Appendix F, and LaTeX's `omsenc.def` (LaTeX Project Public License); written here from those
 * published tables. "" where the code draws no character of its own (the negation slash and the
 * maps-to stem, which other rules join to their sign).
 */
export const OMS: readonly string[] = [
  ..."−·×∗÷⋄±∓⊕⊖⊗⊘⊙◯∘•≍≡⊆⊇≤≥⪯⪰∼≈⊂⊃≪≫≺≻",
  ..."←→↑↓↔↗↘≃⇐⇒⇑⇓⇔↖↙∝",
  "′",
  "∞",
  "∈",
  "∋",
  "△",
  "▽",
  "",
  "",
  ..."∀∃¬∅ℜℑ⊤⊥ℵ",
  ..."𝒜ℬ𝒞𝒟ℰℱ𝒢ℋℐ𝒥𝒦ℒℳ𝒩𝒪𝒫𝒬ℛ𝒮𝒯𝒰𝒱𝒲𝒳𝒴𝒵",
  ..."∪∩⊎∧∨⊢⊣⌊⌋⌈⌉{}⟨⟩|‖↕⇕∖≀",
  ..."√⨿∇∫⊔⊓⊑⊒§†‡¶♣♢♡♠",
];

/**
 * W-1794: TeX's OML encoding, the layout of Computer Modern's maths italic font (cmmi10), code by
 * code from 0 to 127. Source: the font table of cmmi10 in Donald E. Knuth, "The TeXbook",
 * Appendix F, and LaTeX's `omlenc.def` (LaTeX Project Public License); written here from those
 * published tables. "" where the code draws no character of its own (harpoon hooks, accents).
 */
export const OML: readonly string[] = [
  ..."ΓΔΘΛΞΠΣΥΦΨΩαβγδϵζηθικλμνξπρστυϕχψωεϑϖϱςφ",
  ..."↼↽⇀⇁",
  "",
  "",
  ..."▹◃0123456789.,</>⋆∂ABCDEFGHIJKLMNOPQRSTUVWXYZ♭♮♯⌣⌢ℓabcdefghijklmnopqrstuvwxyzıȷ℘",
  "",
  "",
];

/** W-1794: the names Computer Modern's maths italic font is embedded under (its family's own
 * name, as TeX's font files and their Type 1 versions give it). */
const OML_FONT = /(?:^|\+)(?:CMMIB?\d+|TeX_CM_Maths_Italic)$/u;

/** W-1787: signs that show a font is a maths font when a glyph with no text, or with a Latin-1
 * suspect, reads as one; brackets count only for a glyph with no text (legacy Indic faces put
 * parentheses at "¼" and "½"), and bars and dots never (a danda, a full stop). */
const MATHS_SIGN = /^[=−+±×′]$/u;
/** W-1787: how many different such signs make a font a maths font (a lone bar may be a
 * hyphen in a text face). */
const MATHS_MIN_SIGNS = 2;
const MATHS_SIGN_UNREAD = /^[=−+±×′()[\]]$/u;

/** W-1794: a font follows OMS when this many of its signs sit at OMS's codes, and none do not. */
const OMS_MIN_AGREE = 2;

/** One glyph code of a font on the page, with what the text layer and its outline say. */
export interface FontGlyph {
  code: number;
  text: string;
  path?: Path;
}

/**
 * W-1793, W-1794: the text each misread glyph of one font on the page reads as, by code, from
 * the evidence the font itself gives: its outlines, and OMS when its recognised signs sit at
 * OMS's codes. A glyph whose text says nothing (or that its outline denies) and that no
 * evidence reads, and that draws ink, reads as `UNREAD_GLYPH`. Glyphs read right are left out.
 */
export function readFontGlyphs(glyphs: FontGlyph[], fontName = ""): Map<number, string> {
  const out = new Map<number, string>();
  const signs = new Map<number, string | undefined>();
  let agree = 0;
  let disagree = 0;
  for (const g of glyphs) {
    const sign = outlineSign(g.path);
    signs.set(g.code, sign);
    if (sign === undefined || g.code > 127) continue;
    if (OMS[g.code] === sign) agree++;
    else disagree++;
  }
  const oms = agree >= OMS_MIN_AGREE && disagree === 0;
  // W-1794: OML by the font's family name, unless an outline reads a sign OML puts elsewhere
  const oml =
    OML_FONT.test(fontName) &&
    glyphs.every((g) => {
      const sign = signs.get(g.code);
      return sign === undefined || g.code > 127 || OML[g.code] === sign;
    });
  // W-1787: only a maths font is read at all: a known layout, or two different signs read for
  // glyphs whose text is missing or a Latin-1 suspect
  const shown = new Set<string>();
  for (const g of glyphs) {
    const sign = signs.get(g.code);
    if (sign === undefined) continue;
    if (
      unreadText(g.text)
        ? MATHS_SIGN_UNREAD.test(sign)
        : LATIN_SUSPECT.test(g.text) && MATHS_SIGN.test(sign)
    )
      shown.add(sign);
  }
  if (!oms && !oml && shown.size < MATHS_MIN_SIGNS) return out;
  for (const g of glyphs) {
    const unread = unreadText(g.text);
    const denied = !unread && outlineDenies(g.text, g.path);
    if (!unread && !denied) continue;
    const sign = signs.get(g.code);
    const layout = oms ? OMS : oml ? OML : undefined;
    const byLayout = layout && g.code <= 127 ? layout[g.code] || undefined : undefined;
    if (sign && sign !== g.text) out.set(g.code, sign);
    else if (byLayout) out.set(g.code, byLayout);
    // a letter or digit its outline denies, with no other evidence, keeps its text: fonts draw
    // letters in one stroke too (script and blackletter faces); only no text, or a Latin-1
    // sign broken maths fonts give, is known wrong enough to show as a picture
    else if ((unread || LATIN_SUSPECT.test(g.text)) && contours(g.path)?.length)
      out.set(g.code, unreadMark(g.text));
  }
  return out;
}
