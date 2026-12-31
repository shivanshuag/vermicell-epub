// S11 Inline styles (W-59, W-60, W-109 output): the runs of a paragraph's lines → text spans
// marked bold, italic, mono, small caps, superscript or subscript. Run styles come from the
// font name (W-59, fonts.ts, read in S2); here they become spans relative to the paragraph.

import type { BookStats, Inline, InlineStyle, Line, LineRun } from "../types.ts";
import { spaceBefore, WORD_GAP } from "../word-gap.ts";
import { mathReading, pieceStyle, scriptPieces } from "./s3-scripts.ts";
import { hasStyle, sameStyle, wordStyles } from "./s11-word-styles.ts";
import { endsInAddress, lineJoin } from "./s13-hyphenation.ts";
import { joinsWithoutSpace } from "./scripts.ts";

/** W-1470: a quarter-em word space measured at the base letter's size. */
const MATH_SCRIPT_GAP_EM = 0.25;

/** W-2581: gaps narrower than a typical third-em space can be glyph spacing. */
const FUNCTION_PAREN_GAP_EM = 1 / 3;
const VARIABLE = /^\p{L}$/u;

type Text = Extract<Inline, { kind: "text" }>;

/** A piece of text with the raw style of the run it came from. */
interface Piece {
  text: string;
  style: InlineStyle;
}

const isBlank = (s: string) => !/[\p{L}\p{N}]/u.test(s);

function runStyle(run: LineRun): InlineStyle {
  const s: InlineStyle = {};
  if (run.style.bold || run.fakeBold) s.bold = true; // W-59 step 4: fake bold is bold
  if (run.style.italic) s.italic = true;
  if (run.style.mono) s.mono = true;
  if (run.style.smallCaps) s.smallCaps = true;
  if (run.style.struck) s.struck = true;
  if (run.script === "sup") s.sup = true;
  if (run.script === "sub") s.sub = true;
  if (run.scriptStack !== undefined) s.scriptStack = run.scriptStack;
  return s;
}

/** The paragraph-level decisions of W-60: which style keys are worth marking at all. */
interface Policy {
  italic: boolean;
  bold: boolean;
  mono: boolean;
}

function policy(lines: Line[], stats: BookStats): Policy {
  let chars = 0;
  const count = { bold: 0, mono: 0 };
  for (const l of lines)
    for (const r of l.runs) {
      const n = r.text.replace(/\s/g, "").length;
      if (!n || r.script) continue;
      chars += n;
      if (r.style.bold || r.fakeBold) count.bold += n;
      if (r.style.mono) count.mono += n;
    }
  // Bold and mono are marked only where they differ from the paragraph: a wholly bold heading
  // carries no <b>. Italic is always marked unless the book's body is italic; a wholly italic
  // paragraph then comes out as one italic span (wrapped as a whole).
  return {
    italic: !stats.bodyItalic,
    bold: count.bold < chars,
    mono: count.mono < chars,
  };
}

function nearParenthesis(left: LineRun, right: LineRun, paren: LineRun): boolean {
  return (
    right.gapBefore !== "tab" &&
    right.x - (left.x + left.width) < FUNCTION_PAREN_GAP_EM * paren.size
  );
}

/** W-2581: a balanced call with a lower index on its name or a differential argument. */
function functionClose(runs: LineRun[], openAt: number): number | undefined {
  const open = runs[openAt];
  const preceding = runs[openAt - 1];
  if (!open || !preceding || open.script || !nearParenthesis(preceding, open, open)) return;

  const indexed = preceding.script === "sub" && preceding.gapBefore === "none";
  const name = indexed ? runs[openAt - 2] : preceding;
  if (!name || name.script || !VARIABLE.test(name.text)) return;
  if (indexed && !VARIABLE.test(preceding.text)) return;

  let cursor = openAt + 1;
  const first = runs[cursor];
  if (!first || first.script || first.gapBefore !== "none") return;
  const differential = /^[∇∂]/u.test(first.text);
  if (!indexed && !differential) return;
  let variable = differential ? first.text.slice(1) : first.text;
  if (differential && variable === "") {
    const next = runs[++cursor];
    if (!next || next.script || next.gapBefore !== "none") return;
    variable = next.text;
  }
  if (!VARIABLE.test(variable)) return;

  const index = runs[cursor + 1];
  if (index?.script === "sub" && index.gapBefore === "none" && VARIABLE.test(index.text)) cursor++;
  const close = runs[cursor + 1];
  const last = runs[cursor];
  if (!close?.text.startsWith(")") || close.script || !last || !nearParenthesis(last, close, close))
    return;

  for (let i = openAt - (indexed ? 2 : 1); i <= cursor + 1; i++) {
    const run = runs[i];
    if (run?.style.mono || run?.movedBracket || run?.openBracket || run?.closeBracket) return;
  }
  return cursor + 1;
}

function piecesOf(line: Line, keep: Policy): Piece[] {
  const out: Piece[] = [];
  let closeAt: number | undefined;
  for (const [i, run] of line.runs.entries()) {
    if (run.movedBracket) continue;
    const style = runStyle(run);
    if (!keep.italic) delete style.italic;
    if (!keep.bold) delete style.bold;
    if (!keep.mono) delete style.mono;
    const closesCall = i === closeAt;
    if (line.dir === "ltr" && run.text === "(") closeAt = functionClose(line.runs, i);
    const opensCall = run.text === "(" && closeAt !== undefined;
    if (out.length && run.gapBefore !== "none" && !run.tightBracket && !opensCall && !closesCall) {
      // W-1470: italic correction can look like a word space at the script's smaller size.
      const base = line.runs[i - 1];
      const attached =
        run.gapBefore === "space" &&
        run.script &&
        line.dir === "ltr" &&
        base?.style.math &&
        !base.script &&
        /^\p{L}$/u.test(base.text) &&
        run.x - (base.x + base.width) < MATH_SCRIPT_GAP_EM * base.size;
      if (!attached) out.push({ text: spaceBefore(run), style: {} });
    }
    if (run.openBracket) out.push({ text: run.openBracket, style: {} });
    let text = mathReading(run);
    // W-1642: after an equals sign an en dash before a scalar denotes negation.
    if (
      /^–\d+(?:[.,]\d+)?$/u.test(text) &&
      line.runs[i - 1]?.text.trim() === "=" &&
      !run.style.mono
    )
      text = `−${text.slice(1)}`;
    // W-1490: join the dots for reading, leaving the source runs intact for display detection.
    if (run.style.math && !run.style.mono && text.includes(" ")) {
      text = text.replace(/, \. \. \. ,/g, ", …,").replace(/(?<!· ?)· · ·(?! ?·)/g, "⋯");
    }
    // W-1381: a script held in the run's text between marks becomes a span of its own.
    for (const p of scriptPieces(text)) out.push({ text: p.text, style: pieceStyle(style, p) });
    if (run.closeBracket) out.push({ text: run.closeBracket, style: {} });
  }
  return out;
}

/**
 * W-60: never style a span made only of whitespace or punctuation, except a dash or quote
 * inside a styled phrase (we keep superscripts and subscripts, which are note markers and
 * formulas); then merge neighbours of the same style, including across a single space.
 */
function normalise(pieces: Piece[]): Text[] {
  const ps = wordStyles(pieces.filter((p) => p.text));
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i] as Piece;
    if (!isBlank(p.text) || p.style.sup || p.style.sub || !hasStyle(p.style)) continue;
    const prev = ps.slice(0, i).findLast((q) => !isBlank(q.text));
    const next = ps.slice(i + 1).find((q) => !isBlank(q.text));
    const inside =
      /^[\s\-‐–—'"‘’“”«»]+$/u.test(p.text) &&
      prev &&
      next &&
      sameStyle(prev.style, p.style) &&
      sameStyle(next.style, p.style);
    if (!inside) p.style = {};
  }
  // A space between two pieces of the same style takes that style, so they merge.
  for (let i = 1; i + 1 < ps.length; i++) {
    const p = ps[i] as Piece;
    const a = ps[i - 1] as Piece;
    const b = ps[i + 1] as Piece;
    if ((p.text === " " || p.text === WORD_GAP) && hasStyle(a.style) && sameStyle(a.style, b.style))
      p.style = a.style;
  }
  const out: Text[] = [];
  for (const p of ps) {
    const last = out.at(-1);
    if (last && sameStyle(last.style, p.style)) last.text += p.text;
    else
      out.push(
        hasStyle(p.style)
          ? { kind: "text", text: p.text, style: { ...p.style } }
          : { kind: "text", text: p.text },
      );
  }
  // Leading and trailing spaces of a styled span move outside it.
  const result: Text[] = [];
  for (const t of out) {
    if (!t.style) {
      const last = result.at(-1);
      if (last && !last.style) last.text += t.text;
      else result.push(t);
      continue;
    }
    const lead = /^\s*/.exec(t.text)?.[0] ?? "";
    const trail = /\s*$/.exec(t.text)?.[0] ?? "";
    const core = t.text.slice(lead.length, t.text.length - trail.length);
    if (lead) pushPlain(result, lead);
    if (core) result.push({ kind: "text", text: core, style: t.style });
    if (trail) pushPlain(result, trail);
  }
  return result;
}

function pushPlain(out: Text[], text: string) {
  const last = out.at(-1);
  if (last && !last.style) last.text += text;
  else out.push({ kind: "text", text });
}

/**
 * S11 for prose: the lines joined with one space (W-40), or with a `join` marker where S13
 * decides (line-end hyphens and dashes, W-50, W-53).
 */
export function inlineContent(lines: Line[], stats: BookStats): Inline[] {
  const keep = policy(lines, stats);
  const out: Inline[] = [];
  let pieces: Piece[] = [];
  const flush = () => {
    out.push(...normalise(pieces));
    pieces = [];
  };
  // W-2322: an address over three lines or more is known by its first ("https://…/shared/", then
  // "pdf/report.", then "en.pdf"), so a line that goes on with one is read with what it goes on.
  let before = "";
  lines.forEach((line, i) => {
    const next = lines[i + 1];
    pieces.push(...piecesOf(line, keep));
    if (!next) return;
    const join = lineJoin(line.text, next.text);
    const text = before + line.text;
    before = "";
    if (join) {
      flush();
      out.push(join);
    } else if (urlContinues(text, next.text)) before = text.trimEnd();
    else if (!joinsWithoutSpace(line.text, next.text)) {
      // W-40 (changed in language round): no space between two CJK characters.
      pieces.push({ text: " ", style: {} });
    }
  });
  flush();
  return out;
}

/**
 * W-40: no space after a line-final "/" when the joined text looks like a URL.
 * W-1445 (new in WP-DW): nor inside a URL's scheme ("http:" then "//arxiv.org/…"), nor after a
 * URL's line-final "." when the next line's first word goes on with a "/" ("https://doi.org/10."
 * then "1214/17-AOS1549"): a sentence after a URL opens with no slash.
 * W-1934: a DOI printed with no "https://" is an address too ("10.1038/" then "nature10137"),
 * and a line that opens with a mark no sentence opens with, right before a letter or digit,
 * goes on with the address above it ("…neuroimage.2021" then ".118095, PubMed").
 * W-2311: after a line-final "_", and after a "." when the next line opens with more of an address
 * ("https://doi.org/10.1016/j." then "wsif.2018.03.006"; "…/index." then "php?title=x").
 * W-2322: so does a file's name after a dot ("…/report." then "en.pdf").
 */
export function urlContinues(end: string, start: string): boolean {
  const e = end.trimEnd();
  if (/^\s/.test(start)) return false;
  if (/(?:^|\s)https?:$/i.test(e)) return start.startsWith("//");
  if (!endsInAddress(e)) return false;
  if (/[/_]$/.test(e) || ADDRESS_MARK.test(start)) return true;
  return (
    e.endsWith(".") &&
    (/^[^\s/]+\/\S/.test(start) || ADDRESS_REST.test(start) || FILE_NAME_END.test(start))
  );
}

/**
 * W-2311: what goes on with an address after its line-final ".": a word in small letters with a
 * digit or an address's mark in it, a file's ending, or a number too long (no year) or too dotted to
 * open a sentence or an entry.
 */
const ADDRESS_REST =
  /^(?:\p{Ll}[^\s\d?=&_]*[\d?=&_]|(?:pdf|html?|php|aspx?|jsp)(?![\p{L}\p{N}])|(?!(?:1[5-9]|20)\d\d(?!\d))\d{4}|\d+\.\d)/u;

/** W-2322: the end of a file's name, which an address goes on with after a dot ("en.pdf"). */
const FILE_NAME_END = /^[\p{L}\p{N}_-]+\.(?:pdf|html?|php|aspx?)(?![\p{L}\p{N}])/iu;

/** W-1934: the mark an address goes on with on its next line, and a letter or digit after it. */
const ADDRESS_MARK = /^[./_?=&%#~][\p{L}\p{N}]/u;

/** S11 for verse (W-38): one span list per printed line. */
export function inlineRows(lines: Line[], stats: BookStats): Inline[][] {
  const keep = policy(lines, stats);
  return lines.map((l) => normalise(piecesOf(l, keep)));
}

/** Plain text of inline content, for alt text, nav labels and pattern tests. */
export function inlineText(content: Inline[]): string {
  return content.map((c) => (c.kind === "text" ? c.text : c.kind === "break" ? " " : "")).join("");
}
