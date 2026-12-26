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

/** The contours of outlines already traced; the same glyph is asked for by several rules. */
const traced = new WeakMap<Path, readonly Contour[] | undefined>();

/** The outline's contours, or undefined for a path these ops do not describe. */
export function contours(path: Path | undefined): readonly Contour[] | undefined {
  if (!path || path.length > MAX_PATH_NUMBERS) return undefined;
  if (!traced.has(path)) traced.set(path, trace(path));
  return traced.get(path);
}

function trace(path: Path): Contour[] | undefined {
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
/** W-1863: the share of a floor's outline that runs level or upright, past its rounded ends. */
const SQUARE_SHARE = 0.85;
/** W-1863: the most an edge that runs level or upright leans, across over along. */
const SQUARE_SLOPE = 0.02;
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
 * upright bar crossing at their middles), "×" (that cross turned an eighth of a turn), "<" and
 * ">" (one straight chevron), "|" and "‖" (one or two thin upright bars), "·" (one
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
  if (times(a)) return "×";
  const opens = angle(a);
  if (opens) return opens;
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

/** W-1862: the plus of a "±" in two parts may be this many times as wide as it is tall (its
 * stem shorter than its bar); the bar under it of the same width is the further evidence. */
const PM_PLUS_WIDE = 1.7;

/** W-1788: a plus over a straight bar of its own width, clear below it: "±" in two parts. */
function underBar(plus: Contour, bar: Contour): boolean {
  return (
    plus.points >= 12 &&
    plus.points <= CROSS_MAX_POINTS &&
    cross(plus, PM_PLUS_WIDE) &&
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

/** W-1862: a contour turned an eighth of a turn about its box's centre. */
function turned(c: Contour): Contour {
  const cx = (c.x0 + c.x1) / 2;
  const cy = (c.y0 + c.y1) / 2;
  const k = Math.SQRT1_2;
  const at = c.at.map(([x, y]): [number, number] => [
    cx + (x - cx - (y - cy)) * k,
    cy + (x - cx + (y - cy)) * k,
  ]);
  const xs = at.map(([x]) => x);
  const ys = at.map(([, y]) => y);
  const box = {
    x0: Math.min(...xs),
    x1: Math.max(...xs),
    y0: Math.min(...ys),
    y1: Math.max(...ys),
  };
  return { ...c, ...box, at, trace: at };
}

/** W-1862: "×": one straight contour of a cross's corners whose arms run on the diagonals,
 * a plus turned an eighth of a turn. */
/** W-1862: a chevron ("<", ">") is at least this wide and tall (em), and has at most so many
 * corners (six or seven: a stroke bent once, its point cut square or not). */
const ANGLE_MIN_EM = 0.3;
const ANGLE_MAX_POINTS = 8;

/**
 * W-1862: "<" or ">" when the contour is one straight chevron above the baseline: its corners
 * on the pointed side all at mid-height, and on the open side the two arms' ends, at the top
 * and the bottom of its box, with no edge running down the open side between them. A letter's
 * stem ("K", "k") runs down one side.
 */
function angle(c: Contour): "<" | ">" | undefined {
  if (c.curved || c.points < 6 || c.points > ANGLE_MAX_POINTS) return undefined;
  if (w(c) < ANGLE_MIN_EM || h(c) < ANGLE_MIN_EM || c.y0 < -SQUARE_EM) return undefined;
  const W = w(c);
  const H = h(c);
  const side = (edge: number) => c.at.filter(([x]) => Math.abs(x - edge) <= 0.1 * W);
  const middle = (ps: Array<[number, number]>) =>
    ps.length > 0 && ps.every(([, y]) => Math.abs(y - (c.y0 + c.y1) / 2) <= 0.15 * H);
  // the arms' ends on the open side, top and bottom, with no edge running down that side
  // between them (a letter's stem: "K", "k")
  const ends = (edge: number) => {
    const ps = side(edge);
    if (!ps.some(([, y]) => c.y1 - y <= 0.1 * H) || !ps.some(([, y]) => y - c.y0 <= 0.1 * H))
      return false;
    return c.at.every(([x, y], i) => {
      const [nx, ny] = c.at[(i + 1) % c.at.length] as [number, number];
      const along = Math.abs(x - edge) <= 0.1 * W && Math.abs(nx - edge) <= 0.1 * W;
      return !along || Math.abs(ny - y) <= 0.2 * H;
    });
  };
  if (middle(side(c.x0)) && ends(c.x1)) return "<";
  if (middle(side(c.x1)) && ends(c.x0)) return ">";
  return undefined;
}

function times(c: Contour): boolean {
  return (
    !c.curved &&
    c.points >= 12 &&
    c.points <= CROSS_MAX_POINTS &&
    (c.y0 + c.y1) / 2 >= RAISED_MIN_EM &&
    cross(turned(c))
  );
}

/** One straight contour shaped as a plus: a square box, its corners hugging two bars. */
function cross(c: Contour, wide = 1.33): boolean {
  const W = w(c);
  const H = h(c);
  if (W < 0.3 || H < 0.3 || W / H < 0.75 || W / H > wide) return false;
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

/**
 * W-2117: the sign at each code, 0 to 127, of the third maths symbol font of the TX and PX
 * fonts (txsyc, pxsyc). Facts gathered from two published sources: the symbol declarations of the
 * fonts' own TeX packages, and the glyph names in the fonts' metrics. Where the two disagree
 * (codes 55 and 56) the glyph reads as `UNREAD_GLYPH`. Each sign is given as its Unicode
 * character; a crossed-out relation that Unicode has no character for is the relation followed
 * by U+0338. "" marks a code that is only part of a sign (the stems of the maps-to arrows, the
 * extension of the squiggle arrow). `UNREAD_GLYPH` also marks a sign Unicode cannot write, so
 * that its formula is shown as a picture (W-1782).
 */
const U = UNREAD_GLYPH;
const N = "\u0338";
// biome-ignore format: the table, about sixteen codes a row
export const TX_SYMBOLS_C: readonly string[] = [
  ...["", "", "", "", "", "", ""],
  "⚪", "⚫", "⫽", U, U, U,
  ":≈", ":∼", "∷≈", "∷∼", "≐", "⟜", "⧟", U, U, U, U, U, "⊫", "⊪", "≅", "⪳", "⪴",
  `≾${N}`, `≿${N}`, "≴", "≵", `⪅${N}`, `⪆${N}`, "⋠", "⋡", "≹", "≸", `≏${N}`, `≎${N}`,
  `∽${N}`, `⋍${N}`, "≠", "≭", "≢", "≁", "≉", "⊄", "⊅", `≪${N}`, `≫${N}`, "≉", `≊${N}`,
  U, U, `⪳${N}`, `⪴${N}`, "≄", "∉", "∌", `⋐${N}`, `⋑${N}`, "⋢", "⋣",
  "≔", "≕", ":−", "−:", "∷=", "=∷", "∷−", "−∷", "⥽", "⥼", U, "⅋", "⟅", "⟆", U, U,
  "⧀", "⧁", U, U, "⦶", "⦸", "⋉", "⋊", "⨝", U, U, U, "◇", "◆", U, `⊏${N}`, `⊐${N}`,
  "⇠", "⇢", U, "⇜", "⤀", "⬴", "⧆", "⧅", "◫", "⧄", U, "ƛ", "ƛ", "♧", "♦", "♥", "♤",
  "⇗", "⇘", "⇖", "⇙", "⫪", "⫫", "", "⤳", U, U, "⟦", "⟧",
];

/**
 * W-2136: the newtx maths symbol font (`txsys`, the font of newtxmath's `ntxsy`) follows OMS up
 * to 127 and adds accents above it. Facts from two published sources that agree: the accent
 * declarations of `newtxmath.sty` (`\vec` at 174, `\dot` at 164, `\ddot` at 165) and the glyph
 * names in the font's metrics (`vec`, `dotacc`, `ddotacc`). The dots read as their spacing accents
 * and the arrow as its combining mark, which S3 sets on the letter they are drawn over (W-12):
 * "x⃗", "ẋ". Every other code above 127 reads as `UNREAD_GLYPH`.
 */
const TX_SYMBOLS: readonly string[] = Object.assign(
  [...OMS, ...Array.from({ length: 128 }, () => UNREAD_GLYPH)],
  { 164: "˙", 165: "¨", 174: "\u20d7" },
);

/**
 * W-2137: the glyph names of newtx's maths extension font (`txexs`, the font under newtxmath's
 * `ntxexx`), by code, from the font's published metrics (`txexs.afm`); "-" where it has no glyph.
 */
const TXEXS_NAMES = [
  "parenleftbig parenrightbig bracketleftbig bracketrightbig floorleftbig floorrightbig ceilingleftbig ceilingrightbig braceleftbig bracerightbig angbracketleftbig angbracketrightbig barex bardblex slashbig backslashbig",
  "parenleftBig parenrightBig parenleftbigg parenrightbigg bracketleftbigg bracketrightbigg floorleftbigg floorrightbigg ceilingleftbigg ceilingrightbigg braceleftbigg bracerightbigg angbracketleftbigg angbracketrightbigg slashbigg backslashbigg",
  "parenleftBigg parenrightBigg bracketleftBigg bracketrightBigg floorleftBigg floorrightBigg ceilingleftBigg ceilingrightBigg braceleftBigg bracerightBigg angbracketleftBigg angbracketrightBigg slashBigg backslashBigg slashBig backslashBig",
  "parenlefttp parenrighttp bracketlefttp bracketrighttp bracketleftbt bracketrightbt bracketleftex bracketrightex bracelefttp bracerighttp braceleftbt bracerightbt braceleftmid bracerightmid braceex arrowvertex",
  "parenleftbt parenrightbt parenleftex parenrightex angbracketleftBig angbracketrightBig unionsqtext unionsqdisplay contintegraltext contintegraldisplay circledottext circledotdisplay circleplustext circleplusdisplay circlemultiplytext circlemultiplydisplay",
  "summationtext producttext integraltext uniontext intersectiontext unionmultitext logicalandtext logicalortext summationdisplay productdisplay integraldisplay uniondisplay intersectiondisplay unionmultidisplay logicalanddisplay logicalordisplay",
  "coproducttext coproductdisplay hatwide hatwider hatwidest tildewide tildewider tildewidest bracketleftBig bracketrightBig floorleftBig floorrightBig ceilingleftBig ceilingrightBig braceleftBig bracerightBig",
  "radicalbig radicalBig radicalbigg radicalBigg radicalbt radicalvertex radicaltp arrowvertexdbl arrowtp arrowbt bracehtipdownleft bracehtipdownright bracehtipupleft bracehtipupright arrowdbltp arrowdblbt",
  "parenleft parenright bracketleft bracketright floorleft floorright ceilingleft ceilingright braceleft braceright angbracketleft angbracketright bar bardbl arrowbothv arrowdblbothv",
  "- - - - - - - - - - hat4 hat5 hat6 tilde4 tilde5 tilde6",
  "- - - - - - - - - parenlefttpA parenrighttpA parenleftbtA parenrightbtA parenleftexA parenrightexA uni222B",
  "uni222C uni222D uni222E uni222F uni222B.up uni222C.up uni222D.up uni222E.up uni222F.up uni222B.dsp uni222C.dsp uni222D.dsp uni222E.dsp uni222F.dsp uni222B.updsp uni222C.updsp",
  "uni222D.updsp uni222E.updsp uni222F.updsp unionsqtext.1 unionsqdisplay.1 - - circledottext.1 circledotdisplay.1 circleplustext.1 circleplusdisplay.1 circlemultiplytext.1 circlemultiplydisplay.1 summationtext.1 producttext.1 cupdottext.1",
  "uniontext.1 intersectiontext.1 unionmultitext.1 logicalandtext.1 logicalortext.1 summationdisplay.1 productdisplay.1 cupdotdisplay.1 uniondisplay.1 intersectiondisplay.1 unionmultidisplay.1 logicalanddisplay.1 logicalordisplay.1 coproducttext.1 coproductdisplay.1 cupdottext",
  "cupdotdisplay",
]
  .join(" ")
  .split(" ");

/**
 * W-2137: the codes past 127 of `txexs` that newtxmath sets: those `newtxmath.sty` declares
 * (`\sumop` at "CD, `\intslop` at "AF, …) and their display sizes, the next larger character of
 * each in the metrics of its font `ntxexx` (205 → 213), which its virtual font draws from `txexs`
 * at the same code. In each the glyph's name in `txexs.afm` says the same symbol; with the codes up
 * to 127, where `txexs` names the glyphs as TeX's cmex10 does, these are the codes two published
 * sources agree on.
 */
const TXEXS_SET = new Set([
  ...[175, 176, 177, 178, 179, 180, 181, 182, 183, 184, 195, 199, 201, 203, 205, 206, 207, 208],
  ...[209, 210, 211, 212, 221, 223],
  ...[185, 186, 187, 188, 189, 190, 191, 192, 193, 194, 196, 200, 202, 204, 213, 214, 215, 216],
  ...[217, 218, 219, 220, 222, 224],
]);

/** W-2137: the sign a glyph of a TeX maths extension font draws, by its glyph name: a delimiter
 * of any size, a big operator, a radical; a piece of a tall delimiter or a wide accent draws no
 * sign of its own (`UNREAD_GLYPH`). */
/** W-2137: the big operators and the radical an extension font's glyph name may say (by Unicode). */
const EXTENSION_OPERATOR = /^[∏∐∑√∫-∳⋀-⋃⨀-⨆]$/u;

const EXTENSION_SIGNS: Record<string, string> = {
  summation: "∑",
  product: "∏",
  coproduct: "∐",
  integral: "∫",
  contintegral: "∮",
  union: "⋃",
  intersection: "⋂",
  unionmulti: "⨄",
  logicaland: "⋀",
  logicalor: "⋁",
  unionsq: "⨆",
  circledot: "⨀",
  circleplus: "⨁",
  circlemultiply: "⨂",
  cupdot: "⨃",
  radical: "√",
};

function extensionSign(name: string): string {
  const uni = /^uni(22[0-9A-F]{2})(?:\.\w+)?$/u.exec(name);
  if (uni) {
    const sign = String.fromCodePoint(Number.parseInt(uni[1] as string, 16));
    return EXTENSION_OPERATOR.test(sign) ? sign : "";
  }
  const m = /^([a-z]+?)(?:big|Big|bigg|Bigg|text|display)?(?:\.1)?$/u.exec(name);
  return (m && EXTENSION_SIGNS[m[1] as string]) || "";
}

/**
 * W-2137: newtx's maths extension font (`txexs`). Up to 127 it is TeX's extension layout, which
 * its metrics and cmex10 name alike; past 127 a code reads only where newtxmath sets it
 * (`TXEXS_SET`), and only its big operators and radicals read as signs ("∑" for the "Í" at 205,
 * the "P" at 80). Delimiters, their pieces, wide accents and every other code ("" here) keep the
 * file's own reading, as before: drawn as pictures they took whole attribute-value matrices with
 * them.
 */
export const TX_EXTENSION: readonly string[] = TXEXS_NAMES.map((name, code) =>
  name === "-" || (code > 127 && !TXEXS_SET.has(code)) ? "" : extensionSign(name),
);

/** W-2117: the TeX symbol fonts whose layout is published, by family name (subset prefix and
 * all): the TX and PX symbol fonts follow OMS (`txfonts.sty`: `\DeclareSymbolFont{symbols}
 * {OMS}{txsy}`), their third symbol fonts `TX_SYMBOLS_C`; newtx's `txsys` adds `TX_SYMBOLS`'s
 * accents above 127 (W-2136); newtx's extension font `txexs` follows `TX_EXTENSION` (W-2137). */
const LAYOUT_FONTS: ReadonlyArray<[RegExp, readonly string[]]> = [
  [/(?:^|\+)txsys$/u, TX_SYMBOLS],
  [/(?:^|\+)txexs$/u, TX_EXTENSION],
  [/(?:^|\+)[tp]xsys?$/u, OMS],
  [/(?:^|\+)[tp]xsyc$/u, TX_SYMBOLS_C],
];

/** W-2117: the layout a symbol font follows by its family name, if it is one of `LAYOUT_FONTS`. */
export const fontLayout = (fontName: string) => LAYOUT_FONTS.find(([re]) => re.test(fontName))?.[1];

/**
 * W-2117 (new in WP-HC): the sign a glyph of a TeX symbol font with a published layout
 * (`fontLayout`) draws, when the text layer gives only the character of its code, as a reader
 * with no Unicode map for the font reads it through the standard encoding ("," for "≠", "<" for
 * "∉", "2" for "∈", code 27 for "≅"); otherwise undefined. A text that says anything else is the
 * producer's own reading and is kept, and so are letters (W-1510 reads the capitals).
 */
export function layoutSign(
  layout: readonly string[],
  code: number,
  text: string,
): string | undefined {
  if (text !== String.fromCharCode(code)) return undefined;
  const sign = code < layout.length ? layout[code] : UNREAD_GLYPH;
  if (!sign || /^\p{L}$/u.test(sign)) return undefined;
  return sign;
}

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
/** W-2303: the signs whose two bars no vulgar fraction, eth or thorn is drawn with: at the text of
 * one ("¼" for "=") each is proof enough of itself, though it is the font's only sign on the page. */
const PROVES_ITSELF = /^[=+±]$/u;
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
  const maths = oms || oml || shown.size >= MATHS_MIN_SIGNS;
  for (const g of glyphs) {
    if (!maths && !(LATIN_SUSPECT.test(g.text) && PROVES_ITSELF.test(signs.get(g.code) ?? "")))
      continue;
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

/** W-1861: the text a masked font gives many of its glyphs: one letter (Latin, Greek or a
 * mathematical letter), once or repeated for one glyph. Shaped scripts are never read here. */
const MASK_TEXT = /^(\p{Script=Latin}|\p{Script=Greek}|[\u{1D400}-\u{1D7FF}])\1*$/u;
/** W-1861: how many codes of one font, at least, share one letter before the letter may be a
 * mask (a letter and its alternates or small capital are fewer, positional forms belong to
 * shaped scripts). */
export const MASK_MIN_CODES = 3;
/** W-1861, W-1862: the signs whose shapes no letter or digit draws: an outline that reads as one
 * proves the letter or digit the text layer gives for it false. */
const NO_LETTER_SIGN = /^[=±+×<>]$/u;

/**
 * W-1861: the glyphs of a font that gives one letter for many different glyphs ("M" for every
 * glyph of "M ± SD = 63.4"), read from their outlines. A letter is a mask when at least
 * `MASK_MIN_CODES` codes share it, or one glyph gives it twice or more (not an ASCII ligature);
 * the font is proven to mask only when one such glyph's outline is a sign no letter draws.
 * Then every glyph under a mask reads as the sign its outline draws, or as `UNREAD_GLYPH`, so
 * that its formula is shown as a picture (W-1782). Without the proof nothing changes: swash
 * letters, small capitals and copies for bold share a letter too.
 */
export function readMasked(glyphs: FontGlyph[]): Map<number, string> {
  const out = new Map<number, string>();
  const byText = new Map<string, FontGlyph[]>();
  for (const g of glyphs) {
    if (!MASK_TEXT.test(g.text)) continue;
    byText.set(g.text, [...(byText.get(g.text) ?? []), g]);
  }
  const masks = [...byText].filter(
    ([text, gs]) =>
      gs.length >= MASK_MIN_CODES || ([...text].length > 1 && !/^[A-Za-z]+$/u.test(text)),
  );
  const proof = masks.some(([, gs]) =>
    gs.some((g) => NO_LETTER_SIGN.test(outlineSign(g.path) ?? "")),
  );
  if (!proof) return out;
  for (const [, gs] of masks)
    for (const g of gs) {
      const sign = outlineSign(g.path);
      if (sign) out.set(g.code, sign);
      else if (contours(g.path)?.length) out.set(g.code, UNREAD_GLYPH);
    }
  return out;
}

/** W-2119: a corner of a summation sign's box has a point of its outline this close to it, as a
 * share of the box's width and height. */
const SUM_CORNER = 0.1;
/** W-2119: the sign's middle corner lies in this middle share of its box, both ways. */
const SUM_MIDDLE: readonly [number, number] = [0.3, 0.7];
/** W-2119: the corners before and after the middle one lie this share of the box's height above
 * and below it at least: the two diagonals, not a bar. */
const SUM_REACH = 0.35;
/** W-2119: a summation sign reaches this far under the baseline at least (em); a capital sigma
 * stands on it. */
const SUM_FOOT_EM = 0.1;

/**
 * W-2119 (new in WP-HC): whether a glyph's outline is a summation sign: one contour with a point
 * at each corner of its box (the two bars), and a corner in the middle of the box whose
 * neighbours along the outline lie well above and well below it (the two diagonals meeting at
 * the middle), reaching under the baseline as a large operator does. A "Z" has no middle corner;
 * an "E" has middle corners whose neighbours lie beside them, on its middle bar.
 */
export function sumSign(path: Path | undefined): boolean {
  const cs = contours(path);
  if (cs?.length !== 1) return false;
  const c = cs[0] as Contour;
  const w = c.x1 - c.x0;
  const h = c.y1 - c.y0;
  if (w <= 0 || h <= 0 || c.y0 > -SUM_FOOT_EM) return false;
  const near = (x: number, y: number) =>
    c.at.some(
      ([px, py]) => Math.abs(px - x) <= SUM_CORNER * w && Math.abs(py - y) <= SUM_CORNER * h,
    );
  if (![c.x0, c.x1].every((x) => near(x, c.y0) && near(x, c.y1))) return false;
  const [lo, hi] = SUM_MIDDLE;
  const n = c.at.length;
  return c.at.some(([x, y], i) => {
    const u = (x - c.x0) / w;
    const v = (y - c.y0) / h;
    if (u < lo || u > hi || v < lo || v > hi) return false;
    const [, before] = c.at[(i - 1 + n) % n] as [number, number];
    const [, after] = c.at[(i + 1) % n] as [number, number];
    const reach = SUM_REACH * h;
    return (
      (before - y >= reach && y - after >= reach) || (after - y >= reach && y - before >= reach)
    );
  });
}

/** W-1862: a digit stands on the baseline; a prime drawn at a digit's code stands clear of it
 * by this much at least (em). */
const PRIME_FOOT_EM = 0.025;

/**
 * W-1862: the sign a glyph whose text is an ASCII letter, digit, comma or full stop draws, when
 * its outline is a sign none of them draws ("3" for "×", "6" for "±", "," for "<"), or a prime at a digit's code ("0"
 * for "′") standing clear of the baseline; otherwise undefined. "x" and "X" are never read as
 * "×", whose shape they share.
 */
export function signAtLetter(text: string, path: Path | undefined): string | undefined {
  if (!/^[A-Za-z0-9,.]$/u.test(text) || text === "x" || text === "X") return undefined;
  const sign = outlineSign(path);
  if (sign && NO_LETTER_SIGN.test(sign)) return sign;
  // W-2119: a summation sign, which no letter, digit, comma or full stop draws
  if (sumSign(path)) return "∑";
  if (sign === "′" && /^\d$/u.test(text)) {
    const cs = contours(path);
    if (cs?.length === 1 && (cs[0] as Contour).y0 >= PRIME_FOOT_EM) return "′";
  }
  return undefined;
}

/**
 * W-1863: two published layouts of Greek letters at Latin codes, lower case then capitals: the
 * Symbol font's (the PDF reference's Appendix D, "Symbol Set and Encoding") and alphabet order
 * (α at "a", β at "b", …, ω at "x"). "" where a layout puts no letter.
 */
const GREEK_LAYOUTS: ReadonlyArray<Record<string, string>> = [
  layout("abcdefghijklmnopqrstuvwxyz", "αβχδεφγηιϕκλμνοπθρστυϖωξψζ", "ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ"),
  layout("abcdefghijklmnopqrstuvwx", "αβγδεζηθικλμνξοπρστυφχψω", "ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ"),
];
function layout(latin: string, lower: string, upper: string): Record<string, string> {
  const out: Record<string, string> = {};
  const lo = [...lower];
  const up = [...upper];
  [...latin].forEach((c, i) => {
    out[c] = lo[i] ?? "";
    out[c.toUpperCase()] = up[i] ?? "";
  });
  return out;
}
/** W-1863: the Greek letters that reach under the baseline, and the Latin ones. */
const GREEK_DESCENDS = new Set([..."βγζημξρφχψϕς"]);
const LATIN_DESCENDS = /^[gjpqy]$/u;
/** W-1863: Latin letters that descend in some italic, script or swash faces, and so prove
 * nothing either way. */
const ITALIC_DESCENDS = /^[fxz]$/u;
/** W-1863: a letter descends when its ink reaches this far under the baseline (em); round
 * letters overshoot it by less. */
const DESCENDER_EM = 0.1;
/** W-1863: the Greek letters that always rise above the x-height, and those that never do (φ
 * and ψ do in some faces only). */
const GREEK_ASCENDS = new Set([..."βδζθλξϑ"]);
const GREEK_LOW = new Set([..."αγεηικμνοπρστυχωϖϵς"]);
/** W-1863: a letter rises above the x-height when its ink reaches this high (em); x-heights
 * run about 0.45 to 0.55 em, ascenders 0.68 and more. */
const ASCENDER_EM = 0.6;
/** W-1863: every descending lower-case Greek letter rises above the baseline about twice as far
 * as it goes under it; a dot or a disc centred on the baseline (a picture font's piece) rises
 * no further than it sinks. A witness rising less than this many times its depth is no letter. */
const LETTER_RISE = 1.5;
/** W-1863: where "χ" is told by its two feet: this share of the way down its descender. */
const FEET_DEPTH = 0.7;
/** W-1863: two strokes that far apart (em) or more at that depth are two feet. */
const FEET_GAP_EM = 0.05;

/**
 * W-1863: the strokes a glyph's outline crosses at `FEET_DEPTH` of its descender, strokes
 * closer than `FEET_GAP_EM` as one: "χ" stands on two feet, every other descending Greek
 * letter on one tail.
 */
function feet(g: FontGlyph): number {
  const cs = contours(g.path) ?? [];
  const y = FEET_DEPTH * Math.min(...cs.map((c) => c.y0));
  const xs: number[] = [];
  for (const c of cs)
    c.trace.forEach(([x0, y0], i) => {
      const [x1, y1] = c.trace[(i + 1) % c.trace.length] as [number, number];
      if (y0 > y !== y1 > y) xs.push(x0 + ((y - y0) * (x1 - x0)) / (y1 - y0));
    });
  xs.sort((a, b) => a - b);
  let n = 0;
  let end = Number.NEGATIVE_INFINITY;
  for (let i = 0; i + 1 < xs.length; i += 2) {
    if ((xs[i] as number) - end >= FEET_GAP_EM) n++;
    end = xs[i + 1] as number;
  }
  return n;
}
/** W-1863: no letter's outline spans more than this from its foot to its top (em); a big
 * radical, bracket or brace of a maths extension font does. */
const LETTER_SPAN_EM = 1.1;

/**
 * W-1863: the Greek letters a font draws at Latin codes ("m" for "µ", "b" for "β"), read when
 * the font's outlines prove it: a lower-case letter that never reaches under the baseline
 * ("m", "l", "b") does, and one layout of `GREEK_LAYOUTS` puts at every letter code of the font
 * a Greek letter that descends exactly when its outline does ("f", "x" and "z", which descend in
 * italic and swash faces, are no evidence). Only those witnesses are read, by the fitting layouts where they agree; the
 * font's other letters, whose outlines say nothing of which Greek letter they are, read as
 * `UNREAD_GLYPH` and are drawn. Where no layout fits, the letters keep their text. Only a font
 * that draws no word is read (`readLetterFont`).
 */
/** W-1863: a glyph drawn only in level and upright strokes: at least `SQUARE_SHARE` of every
 * contour's outline runs level or upright (leaning no more than `SQUARE_SLOPE`), the rest being
 * its strokes' rounded or cut ends. */
function squareOnly(g: FontGlyph): boolean {
  const cs = contours(g.path);
  if (!cs?.length) return false;
  return cs.every((c) => {
    if (c.at.length < 4) return false;
    let all = 0;
    let square = 0;
    c.at.forEach(([x, y], i) => {
      const [nx, ny] = c.at[(i + 1) % c.at.length] as [number, number];
      const length = Math.hypot(nx - x, ny - y);
      all += length;
      // level or upright by its slope, whatever its length: a curve flattened into short edges
      // has edges whose ends lie close in x or y
      if (Math.min(Math.abs(nx - x), Math.abs(ny - y)) <= SQUARE_SLOPE * length) square += length;
    });
    return all > 0 && square >= SQUARE_SHARE * all;
  });
}

/**
 * W-1863: a glyph drawn as one straight stroke, a single contour of at most four corners and no
 * curve (a slash, a backslash, a bar), which no Greek letter is.
 */
function oneStroke(g: FontGlyph): boolean {
  const cs = contours(g.path) ?? [];
  return cs.length === 1 && !(cs[0] as Contour).curved && (cs[0] as Contour).points <= 4;
}

function readGreekAtLatin(glyphs: FontGlyph[]): Map<number, string> {
  const out = new Map<number, string>();
  const letters = glyphs.filter((g) => /^[A-Za-z]$/u.test(g.text) && contours(g.path)?.length);
  // a font with a glyph taller than any letter is a maths extension font (TeX's puts its big
  // radicals at "p" to "t"): its codes are no letters
  const span = (g: FontGlyph) => {
    const cs = contours(g.path) ?? [];
    return Math.max(...cs.map((c) => c.y1)) - Math.min(...cs.map((c) => c.y0));
  };
  if (letters.some((g) => span(g) > LETTER_SPAN_EM)) return out;
  const descends = new Map(
    letters.map((g) => [
      g.code,
      Math.min(...(contours(g.path) ?? []).map((c) => c.y0)) < -DESCENDER_EM,
    ]),
  );
  // the glyphs that prove it: a lower-case letter that never reaches under the baseline but
  // whose outline does
  const witness = (g: FontGlyph) =>
    /^[a-z]$/u.test(g.text) &&
    !ITALIC_DESCENDS.test(g.text) &&
    !LATIN_DESCENDS.test(g.text) &&
    descends.get(g.code);
  if (!letters.some(witness)) return out;
  // a witness drawn in level and upright strokes only (a floor, a bracket) or as one straight
  // stroke (a slash) is no Greek letter: the font is a maths symbol font, whose letters keep
  // their text
  // nor is one that rises above the baseline less than `LETTER_RISE` times its depth (a dot or a
  // disc centred on the baseline, a picture font's piece)
  const ys = (g: FontGlyph) => (contours(g.path) ?? []).flatMap((c) => [c.y0, c.y1]);
  const flat = (g: FontGlyph) => Math.max(...ys(g)) < -LETTER_RISE * Math.min(...ys(g));
  if (letters.some((g) => witness(g) && (squareOnly(g) || oneStroke(g) || flat(g)))) return out;
  const fits = GREEK_LAYOUTS.filter((l) =>
    letters.every((g) => {
      const greek = l[g.text];
      if (!greek) return false;
      if (ITALIC_DESCENDS.test(g.text)) return true;
      return GREEK_DESCENDS.has(greek) === descends.get(g.code);
    }),
  );
  // no layout fits: nothing says the letters are Greek (legacy faces of other scripts put
  // their letters at Latin codes too), so they keep their text
  if (!fits.length) return out;
  // only a witness is read, and only where its outline leaves one letter: of the letters
  // every layout puts at its code, fitting the font or not (fonts mix them: "c" may be "γ" in
  // a font laid out as Symbol, where "c" is "χ"), those that reach under the baseline and rise
  // above the x-height as the outline does, and stand on two feet exactly when "χ" is among
  // them ("γ" or "χ" at "c"). None left, or two, and it is drawn. A glyph that stays above the
  // baseline proves nothing about which Greek letter it is (a font may put "ω" at "u"), so it
  // is drawn too.
  const tall = (g: FontGlyph) =>
    Math.max(...(contours(g.path) ?? []).map((c) => c.y1)) > ASCENDER_EM;
  for (const g of letters) {
    const read = new Set(
      GREEK_LAYOUTS.map((l) => l[g.text] ?? "").filter(
        (greek) =>
          greek &&
          GREEK_DESCENDS.has(greek) === descends.get(g.code) &&
          !(GREEK_ASCENDS.has(greek) && !tall(g)) &&
          !(GREEK_LOW.has(greek) && tall(g)) &&
          (greek === "χ") === feet(g) >= 2,
      ),
    );
    out.set(g.code, witness(g) && read.size === 1 ? ([...read][0] as string) : UNREAD_GLYPH);
  }
  return out;
}

/**
 * W-1862, W-1863: the glyphs of a font that draws no word on the page (no run of
 * `WORD_MIN_LETTERS` letters in one text operation), whose letter and digit codes are signs and
 * Greek letters: signs no letter draws by `signAtLetter`, then Greek letters by
 * `readGreekAtLatin` among the rest.
 */
export function readLetterFont(glyphs: FontGlyph[]): Map<number, string> {
  const out = new Map<number, string>();
  for (const g of glyphs) {
    const sign = signAtLetter(g.text, g.path);
    if (sign) out.set(g.code, sign);
  }
  const rest = glyphs.filter((g) => !out.has(g.code));
  for (const [code, text] of readGreekAtLatin(rest)) out.set(code, text);
  return out;
}

/** W-1862: a font that draws this many letters in a row in one text operation writes words. */
export const WORD_MIN_LETTERS = 3;
