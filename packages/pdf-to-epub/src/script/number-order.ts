// W-1914: numbers and lone signs in a right-to-left line, from the order they stand on the page to
// the order they are written in. A reader lays the text out with the Unicode bidirectional
// algorithm, so what is stored must be what that algorithm turns back into the printed order:
// "156–135" on paper, read from the right, is "135–156" in writing.

interface Ordered {
  text: string;
  dir?: "ltr" | "rtl";
  gapBefore?: "none" | "space" | "tab";
  size?: number;
}

// A letter, never a digit: the digits Persian and Urdu use belong to the Arabic script too.
export const RTL_LETTER =
  /(?=\p{L})[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}ـ]/u;
const ARABIC_LETTER = /(?=\p{L})[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}ـ]/u;
const LETTER = /\p{L}/u;
const DIGIT = /\p{Nd}/u;
const BRACKETS: Record<string, string> = { "(": ")", ")": "(", "[": "]", "]": "[" };

/**
 * Whether a sign between two numbers keeps them one number, read left to right ("3.5", "1/2").
 * After an Arabic letter a hyphen or a plus doesn't, as in the algorithm.
 */
const joins = (sign: string, arabic: boolean) =>
  (arabic ? /^[.,:/،٫٬ ]$/u : /^[.,:/،٫٬ +\-−]$/u).test(sign);

/** Numbers with the signs that join them, a percent or money sign with its number, other signs. */
function pieces(text: string, arabic: boolean): string[] {
  const out: string[] = [];
  const chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i] as string;
    const last = out.at(-1);
    if (last && DIGIT.test([...last].at(-1) as string)) {
      const next = chars[i + 1];
      if (DIGIT.test(ch) || (!arabic && /^[%‰°\p{Sc}]$/u.test(ch))) {
        out[out.length - 1] = last + ch;
        continue;
      }
      if (joins(ch, arabic) && next && DIGIT.test(next)) {
        out[out.length - 1] = last + ch;
        continue;
      }
    } else if (last && DIGIT.test(ch)) {
      const joined = DIGIT.test(last) && joins([...last].at(-1) as string, arabic);
      if (joined || (!arabic && /^[%#\p{Sc}]$/u.test(last))) {
        out[out.length - 1] = last + ch;
        continue;
      }
    }
    out.push(ch);
  }
  return out;
}

/** Text without letters, as it stands on the page from left to right, in writing order. */
export function writtenOrder(text: string, arabic: boolean): string {
  // A number typed with its full stop or bracket after it, left to right, keeps them.
  return /^\s*\p{Nd}+[.)]\s*$/u.test(text) ? text : inOrder(text, arabic);
}

function inOrder(text: string, arabic: boolean): string {
  const out = pieces(text, arabic).reverse().join("");
  // A font can map a bracket to its shape or to its place in the text. A pair that reads as a
  // pair on the page was mapped by shape, and turns round.
  const pair = /[([][^()[\]]*[)\]]/u;
  return pair.test(text) && !pair.test(out)
    ? out.replace(/[()[\]]/gu, (b) => BRACKETS[b] as string)
    : out;
}

/**
 * Touching runs, right to left, in writing order. Each letter stays with the run it is printed in, so
 * a raised "[12]" after a full stop stays raised and the full stop does not.
 */
function inPieces<R extends Ordered>(runs: R[], arabic: boolean): R[] {
  const printed = [...runs].reverse();
  const from = printed.flatMap((r) => [...r.text].map(() => r));
  const page = printed.map((r) => r.text).join("");
  const text = [...inOrder(page, arabic)];
  let end = from.length;
  const owners = pieces(page, arabic)
    .reverse()
    .flatMap((p) => {
      const start = end - [...p].length;
      const own = from.slice(start, end);
      end = start;
      return own;
    });
  const out: R[] = [];
  let last: R | undefined;
  text.forEach((ch, i) => {
    const run = owners[i] as R;
    const at = out.length - 1;
    if (run === last) out[at] = { ...(out[at] as R), text: (out[at] as R).text + ch };
    else out.push({ ...run, text: ch, gapBefore: i === 0 ? runs[0]?.gapBefore : "none" });
    last = run;
  });
  return out;
}

/**
 * `runs` of a right-to-left line, right to left; each run's text is put in writing order. The parts
 * between tabs are apart (cells of a table). Where no right-to-left letter stands, a number is a
 * figure read from the left (".79", "-5.87"), not part of a sentence.
 */
export function writtenNumbers<R extends Ordered>(runs: R[]): R[] {
  const out: R[] = [];
  for (let from = 0; from < runs.length; ) {
    let to = from + 1;
    while (to < runs.length && runs[to]?.gapBefore !== "tab") to++;
    const part = runs.slice(from, to);
    // Numbers beside a left-to-right word, in the next cell too, are put in order with it (W-146).
    const latin = part.map((_, k) => nearLatin(runs, from + k));
    if (part.some((r) => RTL_LETTER.test(r.text))) out.push(...writtenPart(part, latin));
    else out.push(...(latin[0] ? part : figures(part)));
    from = to;
  }
  return out;
}

/**
 * Runs without right-to-left letters, left to right as printed. A full stop, comma or colon at an
 * end stays there: it closes the line it is on (".2005").
 */
function figures<R extends Ordered>(runs: R[]): R[] {
  const first = runs.findIndex((r) => !STOP.test(r.text));
  const last = runs.findLastIndex((r) => !STOP.test(r.text));
  if (first < 0) return runs;
  const gaps = runs.slice(first, last + 1).map((r) => r.gapBefore);
  const turned = runs.slice(first, last + 1).reverse();
  return turnedPairs([
    ...runs.slice(0, first),
    ...turned.map((r, k) => ({ ...r, gapBefore: gaps[k === 0 ? 0 : turned.length - k] })),
    ...runs.slice(last + 1),
  ]);
}
const STOP = /^[\s.,:;،؛]*$/u;

function writtenPart<R extends Ordered>(runs: R[], latin: boolean[]): R[] {
  let arabic = ARABIC_LETTER.test(runs.find((r) => RTL_LETTER.test(r.text))?.text ?? "");
  const context = runs.map((r) => {
    const letters = [...r.text].filter((ch) => LETTER.test(ch));
    if (letters.length) arabic = ARABIC_LETTER.test(letters.at(-1) as string);
    return arabic;
  });
  const out: R[] = [];
  for (let i = 0, end = 0; i < runs.length; i = end) {
    // Touching pieces of one number or range: read together as they are printed, from the left.
    end = i + 1;
    while (end < runs.length && signs(runs[end - 1]) && signs(runs[end]) && touch(runs, end, i))
      end++;
    const alone = runs[i] as R;
    // Beside a left-to-right word the signs are that word's.
    if (latin[i]) {
      out.push(...runs.slice(i, end));
      continue;
    }
    if (end === i + 1) {
      const asIs =
        alone.dir === "rtl" ||
        [...alone.text.trim()].length < 2 ||
        LETTER.test(latinOf(alone.text));
      const text = asIs
        ? alone.text
        : writtenOrder(onPage(alone.text, context[i] as boolean), context[i] as boolean);
      out.push(text === alone.text ? alone : { ...alone, text });
      continue;
    }
    out.push(...inPieces(runs.slice(i, end), context[i] as boolean));
  }
  return turnedPairs(out);
}

/**
 * A font can map each bracket to its shape. Read from the right, "[9]" is then "]9[": a closing
 * bracket tight before its words and an opening one tight after them. Such a pair is turned round.
 * "a) b (c" has its spaces on the inner sides and stays, and so does an open interval ("]0,1[").
 * A bracket whose partner is on another line is told by its spaces: a closing one after a space and
 * tight before a word opens, an opening one tight after a word and before a space closes. The two in
 * "one( )two" are no pair either.
 */
function turnedPairs<R extends Ordered>(runs: R[]): R[] {
  const chars: Array<{ ch: string; run: number }> = [];
  runs.forEach((r, i) => {
    if (r.gapBefore && r.gapBefore !== "none") chars.push({ ch: " ", run: -1 });
    for (const ch of r.text) chars.push({ ch, run: i });
  });
  const at = (i: number) => chars[i]?.ch ?? " ";
  const between = (a: number, b: number) =>
    chars
      .slice(a + 1, b)
      .map((c) => c.ch)
      .join("");
  const open: number[] = [];
  const lone: number[] = [];
  let closer = -1;
  let turned = false;
  for (let i = 0; i < chars.length; i++) {
    const ch = (chars[i] as { ch: string }).ch;
    if (ch === "(" || ch === "[") {
      const inner = between(closer, i);
      const pair = closer >= 0 && chars[closer]?.ch === BRACKETS[ch];
      if (pair && inner.length && !/^\s|\s$/u.test(inner) && !interval(ch, inner)) {
        (chars[closer] as { ch: string }).ch = ch;
        (chars[i] as { ch: string }).ch = BRACKETS[ch] as string;
        lone.pop();
        turned = true;
      } else open.push(i);
      closer = -1;
    } else if (ch === ")" || ch === "]") {
      const from = open.at(-1) ?? -1;
      const back =
        from > 0 && i > from + 1 && !/\S/u.test(between(from, i)) && !!at(from - 1).trim();
      if (!back && chars[from]?.ch === BRACKETS[ch]) {
        open.pop();
        closer = -1;
      } else {
        lone.push(i);
        closer = i;
      }
    }
  }
  for (const i of [...lone, ...open]) {
    const spaced = lone.includes(i)
      ? /\s/u.test(at(i - 1)) && /[\p{L}\p{M}\p{N}]/u.test(at(i + 1))
      : /[\s.,،؛:]/u.test(at(i + 1)) && /[\p{L}\p{M}\p{N}.]/u.test(at(i - 1));
    // A square one beside a number can be an open interval's.
    const number = /\p{N}/u.test(lone.includes(i) ? at(i + 1) : at(i - 1));
    if (!spaced || (number && /[[\]]/.test(at(i)))) continue;
    (chars[i] as { ch: string }).ch = BRACKETS[at(i)] as string;
    turned = true;
  }
  if (!turned) return runs;
  const text = runs.map(() => "");
  for (const c of chars) if (c.run >= 0) text[c.run] += c.ch;
  return runs.map((r, i) => (r.text === text[i] ? r : { ...r, text: text[i] as string }));
}

const interval = (bracket: string, inner: string) =>
  bracket === "[" && /[,;،؛]/u.test(inner) && !LETTER.test(inner);

const latinOf = (text: string) => [...text].filter((ch) => !RTL_LETTER.test(ch)).join("");

/**
 * A few right-to-left letters among more signs (", ד(י)", ".עמ' 57ב ,)"): pdf.js took the piece for
 * left-to-right text and turned round only the letters, with the numbers between them. They go back
 * to where they stand on the page.
 */
const onPage = (text: string, arabic: boolean) =>
  text.replace(LETTERS_APART, (m) => pieces(m, arabic).reverse().join(""));
const LETTERS_APART = new RegExp(`${RTL_LETTER.source}(?:[^\\p{L}]*${RTL_LETTER.source})+`, "gu");

/** Digits and signs, no letters. */
const signs = (r: Ordered | undefined) => !!r && r.dir !== "rtl" && !/[\p{L}\p{M}\s]/u.test(r.text);

/**
 * Run `k` touches the one before it, to its right. A point between two digits may be of another
 * size. A smaller number to the left is a note's, read after the year; one to the right joins, as
 * a reader draws two numbers side by side from the left.
 */
const touch = (runs: Ordered[], k: number, from: number) => {
  const run = runs[k] as Ordered;
  if (run.gapBefore !== "none") return false;
  if (!DIGIT.test(run.text)) return true;
  const right = runs.slice(from, k).findLast((r) => DIGIT.test(r.text));
  return !right || (run.size ?? 0) > (right.size ?? 0) - 0.5;
};

/** A left-to-right letter before the next right-to-left one, on either side. */
function nearLatin(runs: Ordered[], i: number): boolean {
  for (const step of [1, -1])
    for (let k = i + step; k >= 0 && k < runs.length; k += step) {
      const text = (runs[k] as Ordered).text;
      if (RTL_LETTER.test(text)) break;
      if (LETTER.test(text)) return true;
    }
  return false;
}
