// W-1740: what an embedded TrueType font's own tables say each of its glyphs is. The `cmap`
// table maps characters to glyphs and the `GSUB` table maps glyphs to the shaped forms that
// replace them (a half letter, a conjunct, an Arabic letter's joined form), so read backwards
// together they name the characters a drawn glyph stands for, whatever the PDF's ToUnicode map
// says. Only the font's bytes are read; nothing here knows of pages or text items.

/**
 * W-1740: put before a reph ("र्" drawn as a hook over the syllable's end) in a glyph's reading,
 * so the reader of the glyphs can tell it from a half letter and move it to the syllable's start.
 */
export const REPH_MARK = "\ufffe";

/** W-1740: readings kept per glyph while the tables are read backwards; more is no evidence. */
const MAX_READINGS = 4;
/** W-1740: how often the substitutions are followed (a form of a form of a form of a letter). */
const MAX_DEPTH = 6;
/** W-1740: table entries read before a font's tables count as unreadable. */
const MAX_ENTRIES = 400_000;

/**
 * One substitution, backwards: the glyphs `from` become `to` under an OpenType `feature`, or
 * under `WITH_MARK`, a sign and the mark that its form draws with it.
 */
interface Substitution {
  from: number[];
  to: number;
  feature: string;
}

const LETTER_VIRAMA = /^(\p{Lo})([्্੍્୍்్್്])$/u;
const WITH_MARK = "+mark";
/** Features whose form is a letter drawn below or after the one before it: virama + letter. */
const BELOW = new Set(["blwf", "pstf", "pref"]);

class Budget {
  left = MAX_ENTRIES;
  take(n = 1): void {
    this.left -= n;
    if (this.left < 0) throw new Error("font tables too large");
  }
}

/** The tables of an sfnt (the first font of a collection), by tag. */
function tablesOf(v: DataView): Map<string, { at: number; length: number }> {
  let at = 0;
  if (v.getUint32(0) === 0x74746366) at = v.getUint32(12); // "ttcf"
  const out = new Map<string, { at: number; length: number }>();
  const n = v.getUint16(at + 4);
  for (let i = 0; i < n; i++) {
    const r = at + 12 + 16 * i;
    out.set(tagAt(v, r), { at: v.getUint32(r + 8), length: v.getUint32(r + 12) });
  }
  return out;
}

const tagAt = (v: DataView, at: number) =>
  String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));

/** The Unicode subtable of a `cmap`: glyph → its characters. Symbol subtables are not Unicode. */
function readCmap(v: DataView, base: number, budget: Budget): Map<number, number[]> {
  const out = new Map<number, number[]>();
  let best = -1;
  let at = 0;
  const n = v.getUint16(base + 2);
  for (let i = 0; i < n; i++) {
    const platform = v.getUint16(base + 4 + 8 * i);
    const encoding = v.getUint16(base + 6 + 8 * i);
    const rank =
      platform === 3 && encoding === 10
        ? 4
        : platform === 0 && encoding !== 5
          ? 2
          : platform === 3 && encoding === 1
            ? 3
            : -1;
    if (rank > best) {
      best = rank;
      at = base + v.getUint32(base + 8 + 8 * i);
    }
  }
  if (best < 0) return out;
  const add = (c: number, g: number) => {
    budget.take();
    if (!g || c === 0xffff) return;
    const list = out.get(g);
    if (list) list.push(c);
    else out.set(g, [c]);
  };
  const format = v.getUint16(at);
  if (format === 4) {
    const segs = v.getUint16(at + 6) / 2;
    const ends = at + 14;
    const starts = ends + 2 * segs + 2;
    const deltas = starts + 2 * segs;
    const offsets = deltas + 2 * segs;
    for (let s = 0; s < segs; s++) {
      const end = v.getUint16(ends + 2 * s);
      const start = v.getUint16(starts + 2 * s);
      const delta = v.getUint16(deltas + 2 * s);
      const offset = v.getUint16(offsets + 2 * s);
      for (let c = start; c <= end; c++) {
        if (!offset) add(c, (c + delta) & 0xffff);
        else {
          const p = offsets + 2 * s + offset + 2 * (c - start);
          const g = p + 1 < v.byteLength ? v.getUint16(p) : 0;
          add(c, g ? (g + delta) & 0xffff : 0);
        }
      }
    }
  } else if (format === 12) {
    const groups = v.getUint32(at + 12);
    for (let k = 0; k < groups; k++) {
      const start = v.getUint32(at + 16 + 12 * k);
      const end = v.getUint32(at + 20 + 12 * k);
      const g = v.getUint32(at + 24 + 12 * k);
      for (let c = start; c <= end; c++) add(c, g + c - start);
    }
  } else if (format === 6) {
    const start = v.getUint16(at + 6);
    const count = v.getUint16(at + 8);
    for (let k = 0; k < count; k++) add(start + k, v.getUint16(at + 10 + 2 * k));
  }
  return out;
}

/** The glyphs of a Coverage table, in coverage order. */
function coverage(v: DataView, at: number, budget: Budget): number[] {
  const out: number[] = [];
  const n = v.getUint16(at + 2);
  if (v.getUint16(at) === 1) {
    budget.take(n);
    for (let i = 0; i < n; i++) out.push(v.getUint16(at + 4 + 2 * i));
  } else {
    for (let i = 0; i < n; i++) {
      const start = v.getUint16(at + 4 + 6 * i);
      const end = v.getUint16(at + 6 + 6 * i);
      budget.take(Math.max(0, end - start + 1));
      for (let g = start; g <= end; g++) out.push(g);
    }
  }
  return out;
}

/** Every single, alternate and ligature substitution of a `GSUB`, with the feature that asks. */
function readGsub(v: DataView, base: number, budget: Budget, unread: Set<number>): Substitution[] {
  const features = base + v.getUint16(base + 6);
  const lookups = base + v.getUint16(base + 8);
  const lookupCount = v.getUint16(lookups);
  const used = new Map<number, Set<string>>();
  const use = (lookup: number, feature: string): boolean => {
    let set = used.get(lookup);
    if (!set) {
      set = new Set();
      used.set(lookup, set);
    }
    if (set.has(feature)) return false;
    set.add(feature);
    return true;
  };
  const queue: Array<[number, string]> = [];
  const featureCount = v.getUint16(features);
  for (let i = 0; i < featureCount; i++) {
    const tag = tagAt(v, features + 2 + 6 * i);
    const f = features + v.getUint16(features + 6 + 6 * i);
    const n = v.getUint16(f + 2);
    budget.take(n);
    for (let k = 0; k < n; k++) {
      const lookup = v.getUint16(f + 4 + 2 * k);
      if (use(lookup, tag)) queue.push([lookup, tag]);
    }
  }
  /** The subtables of a lookup, extension subtables followed. */
  const subtables = (lookup: number): Array<{ type: number; at: number }> => {
    if (lookup >= lookupCount) return [];
    const l = lookups + v.getUint16(lookups + 2 + 2 * lookup);
    const type = v.getUint16(l);
    const n = v.getUint16(l + 4);
    const out: Array<{ type: number; at: number }> = [];
    for (let i = 0; i < n; i++) {
      budget.take();
      const at = l + v.getUint16(l + 6 + 2 * i);
      if (type === 7) out.push({ type: v.getUint16(at + 2), at: at + v.getUint32(at + 4) });
      else out.push({ type, at });
    }
    return out;
  };
  /** Whether a lookup only takes glyphs away: each becomes a sequence of none. */
  const removes = (lookup: number): boolean => {
    const tables = subtables(lookup);
    return (
      tables.length > 0 &&
      tables.every(({ type, at }) => {
        if (type !== 2) return false;
        const n = v.getUint16(at + 4);
        budget.take(n);
        for (let i = 0; i < n; i++)
          if (v.getUint16(at + v.getUint16(at + 6 + 2 * i)) !== 0) return false;
        return n > 0;
      })
    );
  };
  // Contextual lookups (types 5 and 6) call other lookups, which work for the same feature.
  const plain = new Set(queue.map(([lookup]) => lookup));
  const withMark = new Map<number, Set<number>>();
  const inPart = new Set<number>();
  while (queue.length) {
    const [lookup, feature] = queue.pop() as [number, string];
    for (const { type, at } of subtables(lookup)) {
      if (type !== 5 && type !== 6) continue;
      for (const { input, calls } of contextRules(v, at, type === 6, budget)) {
        // W-1749: a rule that swaps a sign and takes a mark away draws the mark in the sign.
        const removals = calls.filter((c) => removes(c.lookup));
        const taken = calls.length === 2 && removals.length === 1 ? removals[0] : undefined;
        const marks = taken && input[taken.place]?.();
        for (const call of calls) {
          if (use(call.lookup, feature)) queue.push([call.lookup, feature]);
          if (!marks?.length || call === taken) {
            plain.add(call.lookup);
            // W-1750: something is taken away for this form, and what it is isn't known.
            if (removals.length && !removals.includes(call)) inPart.add(call.lookup);
          } else {
            const drawn = withMark.get(call.lookup) ?? new Set<number>();
            for (const g of marks) drawn.add(g);
            withMark.set(call.lookup, drawn);
          }
        }
      }
    }
  }
  const out: Substitution[] = [];
  for (const [lookup, tags] of used) {
    for (const { type, at } of subtables(lookup)) {
      if (type !== 1 && type !== 3 && type !== 4) continue;
      const covered = coverage(v, at + v.getUint16(at + 2), budget);
      covered.forEach((glyph, i) => {
        const add = (from: number[], to: number) => {
          const marks = withMark.get(lookup);
          if (inPart.has(lookup)) unread.add(to);
          budget.take(tags.size + (marks?.size ?? 0));
          if (plain.has(lookup)) for (const feature of tags) out.push({ from, to, feature });
          for (const mark of marks ?? [])
            out.push({ from: [...from, mark], to, feature: WITH_MARK });
        };
        if (type === 1) {
          if (v.getUint16(at) === 1) add([glyph], (glyph + v.getUint16(at + 4)) & 0xffff);
          else add([glyph], v.getUint16(at + 6 + 2 * i));
          return;
        }
        const set = at + v.getUint16(at + 6 + 2 * i);
        const n = v.getUint16(set);
        for (let k = 0; k < n; k++) {
          if (type === 3) {
            add([glyph], v.getUint16(set + 2 + 2 * k));
            continue;
          }
          const lig = set + v.getUint16(set + 2 + 2 * k);
          const count = v.getUint16(lig + 2);
          const from = [glyph];
          for (let c = 1; c < count; c++) from.push(v.getUint16(lig + 2 + 2 * c));
          add(from, v.getUint16(lig));
        }
      });
    }
  }
  return out;
}

/** A rule of a contextual lookup: the glyphs it takes, by place, and the lookups it calls there. */
interface ContextRule {
  input: Array<() => number[]>;
  calls: Array<{ place: number; lookup: number }>;
}

/** The rules of a contextual (or chained contextual) subtable. */
function contextRules(v: DataView, at: number, chained: boolean, budget: Budget): ContextRule[] {
  const out: ContextRule[] = [];
  const add = (input: ContextRule["input"], p: number, n: number) => {
    budget.take(n + 1);
    const calls: ContextRule["calls"] = [];
    for (let i = 0; i < n; i++)
      calls.push({ place: v.getUint16(p + 4 * i), lookup: v.getUint16(p + 2 + 4 * i) });
    out.push({ input, calls });
  };
  const format = v.getUint16(at);
  const skip = (p: number, minus = 0) => p + 2 + 2 * Math.max(0, v.getUint16(p) - minus);
  if (format === 3) {
    const list = chained ? skip(at + 2) : at;
    const n = v.getUint16(chained ? list : at + 2);
    const first = chained ? list + 2 : at + 6;
    const input = Array.from(
      { length: n },
      (_, i) => () => coverage(v, at + v.getUint16(first + 2 * i), budget),
    );
    if (chained) {
      const subst = skip(skip(list));
      add(input, subst + 2, v.getUint16(subst));
    } else add(input, first + 2 * n, v.getUint16(at + 4));
    return out;
  }
  const classes = format === 1 ? 0 : v.getUint16(at + (chained ? 6 : 4));
  const of = (one: number) => () =>
    format === 1 ? [one] : classGlyphs(v, at + classes, one, budget);
  const covered = format === 1 ? coverage(v, at + v.getUint16(at + 2), budget) : [];
  const sets = at + (format === 1 ? 4 : chained ? 10 : 6);
  const setCount = v.getUint16(sets);
  for (let s = 0; s < setCount; s++) {
    const offset = v.getUint16(sets + 2 + 2 * s);
    if (!offset) continue;
    const set = at + offset;
    const rules = v.getUint16(set);
    for (let r = 0; r < rules; r++) {
      const rule = set + v.getUint16(set + 2 + 2 * r);
      const list = chained ? skip(rule) : rule;
      const n = v.getUint16(list);
      budget.take(n);
      const rest = chained ? list + 2 : rule + 4;
      const input = [of(format === 1 ? (covered[s] ?? 0) : s)];
      for (let i = 1; i < n; i++) input.push(of(v.getUint16(rest + 2 * (i - 1))));
      if (chained) {
        const subst = skip(skip(list, 1));
        add(input, subst + 2, v.getUint16(subst));
      } else add(input, rest + 2 * Math.max(0, n - 1), v.getUint16(rule + 2));
    }
  }
  return out;
}

/** The glyphs a class table puts in one class; class 0 is every other glyph, so none here. */
function classGlyphs(v: DataView, at: number, wanted: number, budget: Budget): number[] {
  const out: number[] = [];
  if (!wanted) return out;
  if (v.getUint16(at) === 1) {
    const start = v.getUint16(at + 2);
    const n = v.getUint16(at + 4);
    budget.take(n);
    for (let i = 0; i < n; i++) if (v.getUint16(at + 6 + 2 * i) === wanted) out.push(start + i);
    return out;
  }
  const n = v.getUint16(at + 2);
  budget.take(n);
  for (let i = 0; i < n; i++) {
    if (v.getUint16(at + 8 + 6 * i) !== wanted) continue;
    const start = v.getUint16(at + 4 + 6 * i);
    const end = v.getUint16(at + 6 + 6 * i);
    budget.take(Math.max(0, end - start + 1));
    for (let g = start; g <= end; g++) out.push(g);
  }
  return out;
}

/** A half letter under a "ra" drawn below it: the virama of the whole goes last ("क्र्"). */
const HALF_BELOW = /([\u094D\u09CD\u0A4D\u0ACD\u0B4D\u0BCD\u0C4D\u0CCD\u0D4D])\1(\p{Lo})/gu;

const REPH_THEN_MARKS = new RegExp(`(${REPH_MARK}\\p{Lo}\\p{M})(\\p{M}+)$`, "u");

/** A shaped form's text: its letters in the order they are written, a reph marked. */
function formed(drawn: string, feature: string): string {
  if (feature === WITH_MARK) return drawn.replace(REPH_THEN_MARKS, "$2$1");
  const text = drawn.replace(HALF_BELOW, "$1$2$1");
  const pair = LETTER_VIRAMA.exec(text);
  if (!pair) return text;
  if (feature === "rphf") return `${REPH_MARK}${text}`;
  if (BELOW.has(feature)) return `${pair[2]}${pair[1]}`;
  return text;
}

/**
 * W-1740: glyph id → the texts the font's own tables read it as, best first. A glyph in the
 * `cmap` reads as its characters; any other as what it is formed from. A glyph with more than
 * one reading is the caller's to settle. Undefined when the font has no readable Unicode `cmap`.
 *
 * W-1741: a subset's `cmap` can leave out a vowel sign that is never drawn alone (Tamil "ு" in
 * "கு"). `mapped` is what the PDF maps a glyph to: where the forms of a letter and one unread
 * glyph are all mapped to that letter and the same sign, the unread glyph is that sign.
 */
export function fontReadings(
  bytes: Uint8Array,
  mapped?: (glyph: number) => string | undefined,
  unread: Set<number> = new Set(),
): Map<number, string[]> | undefined {
  try {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const tables = tablesOf(v);
    const cmap = tables.get("cmap");
    if (!cmap) return undefined;
    const budget = new Budget();
    const read = new Map<number, string[]>();
    const direct = new Set<number>();
    for (const [g, chars] of readCmap(v, cmap.at, budget)) {
      direct.add(g);
      read.set(
        g,
        chars.slice(0, MAX_READINGS).map((c) => String.fromCodePoint(c)),
      );
    }
    if (!read.size) return undefined;
    const gsub = tables.get("GSUB");
    if (!gsub) return read;
    let subs: Substitution[];
    try {
      subs = readGsub(v, gsub.at, budget, unread);
    } catch {
      return read;
    }
    if (mapped) for (const [g, sign] of missingSigns(subs, read, mapped)) read.set(g, [sign]);
    // A glyph that is a character of its own and also a letter's half form (Bengali "ৎ" and
    // "ত্") is, inside a conjunct, the half form.
    const half = new Map<number, string>();
    let last = -1;
    for (let round = 0; round < MAX_DEPTH && read.size + half.size !== last; round++) {
      last = read.size + half.size;
      const found = new Map<number, string[]>();
      for (const { from, to, feature } of subs) {
        if (from.includes(to)) continue;
        if (direct.has(to) && feature !== "half") continue;
        if (!direct.has(to) && read.has(to)) continue;
        let texts: string[] | undefined = [""];
        for (const g of from) {
          const r: string[] | undefined =
            from.length > 1 && half.has(g) ? [half.get(g) as string] : read.get(g);
          if (!r || r.length * texts.length > MAX_READINGS) {
            texts = undefined;
            break;
          }
          texts = texts.flatMap((t) => r.map((x) => t + x));
        }
        if (!texts) continue;
        const forms = texts.map((t) => formed(t, feature));
        if (direct.has(to)) {
          const t = forms.find((x) => LETTER_VIRAMA.test(x));
          if (t && !half.has(to)) half.set(to, t);
          continue;
        }
        const list = found.get(to) ?? [];
        for (const t of forms) if (!list.includes(t)) list.push(t);
        found.set(to, list);
      }
      for (const [g, list] of found) read.set(g, list.slice(0, MAX_READINGS + 1));
    }
    // W-1750: a form that draws a mark with it, but which one the tables leave open.
    for (const { to, feature } of subs)
      if (feature === WITH_MARK && read.get(to)?.length !== 1) unread.add(to);
    return read;
  } catch {
    return undefined;
  }
}

/** W-1741: this many forms have to show the same sign before an unread glyph is read as it. */
const MIN_SIGN_FORMS = 2;

/** W-1741: glyphs with no character of their own, read from the forms they are part of. */
function missingSigns(
  subs: Substitution[],
  read: Map<number, string[]>,
  mapped: (glyph: number) => string | undefined,
): Map<number, string> {
  const votes = new Map<number, Map<string, Set<number>>>();
  // A glyph the tables form from others is read from those, once they are read.
  const made = new Set(subs.map((s) => s.to));
  for (const { from, to } of subs) {
    const [letter, sign] = from as [number, number];
    if (from.length !== 2 || read.has(sign) || made.has(sign) || read.has(to)) continue;
    const base = read.get(letter);
    const whole = mapped(to);
    if (!whole || base?.length !== 1 || !whole.startsWith(base[0] as string)) continue;
    const rest = whole.slice((base[0] as string).length);
    if (!/^\p{M}$/u.test(rest)) continue;
    const forms = votes.get(sign) ?? new Map<string, Set<number>>();
    votes.set(sign, forms.set(rest, (forms.get(rest) ?? new Set()).add(to)));
  }
  const out = new Map<number, string>();
  for (const [g, forms] of votes) {
    const [first] = forms;
    if (forms.size === 1 && first && first[1].size >= MIN_SIGN_FORMS) out.set(g, first[0]);
  }
  return out;
}
