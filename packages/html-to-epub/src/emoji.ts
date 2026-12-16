// Emoji in the text, for e-readers whose fonts have none. The symbols inside the Basic
// Multilingual Plane ("✅", "❌", "⚠️", "❤️", "✨", "→") are dingbats that text fonts carry and
// readers draw. The emoji outside it (U+1F000 and up: faces, hands, objects, coloured circles
// and squares, flags) are in no text font, so a reader draws "?" or an empty box for each.
// Those are rewritten in the finished XHTML:
//
// - decoration goes: an emoji (or a run of them) that opens or closes its block or line, sits
//   next to a sentence's end ("Done! 🎉", "this 😅."), or is one of a run of two or more
//   ("🙏😎💥"). It adds a tone to the words, never words of its own;
// - an emoji standing for a word, between words ("the familiar 🔥 button", "Cabernet 🔴 –
//   too tannic", "a balloon (🎈)"), is replaced by its short name: "[fire]", "[red circle]",
//   "(balloon)";
// - a block or line that is only emoji keeps them as names (a table cell's "🟢"), and so does
//   code, which must not lose characters.
//
// Names are Unicode's short names (src/emoji-names.ts), looked up without skin tone; a joined
// emoji not listed takes its first part's name; a flag not listed gives its letters.

import { EMOJI_NAMES } from "./emoji-names.ts";

/** One emoji: a flag's pair of letters, or a pictograph with its modifiers and joins. */
const EMOJI =
  /[\u{1F1E6}-\u{1F1FF}]{2}|(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}️)(?:[\u{1F3FB}-\u{1F3FF}️⃣]|[\u{E0020}-\u{E007F}]|‍(?:\p{Emoji_Presentation}|\p{Extended_Pictographic})️?)*/gu;
/** Outside the Basic Multilingual Plane: no e-reader text font has it. */
const ASTRAL = /[\u{1F000}-\u{1FAFF}]/u;
/** Elements that start or end a block or a line of text in the converter's XHTML. */
const BOUNDARY =
  /^(p|li|ul|ol|dl|dt|dd|table|thead|tbody|tfoot|tr|td|th|caption|figure|figcaption|blockquote|pre|h[1-6]|div|section|aside|header|footer|nav|article|details|summary|hr|br|body|html|head|title)$/;
/** Words, numbers or a picture (\u0001n\u0001): what an emoji can stand beside. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: \u0001 delimits image tokens.
const CONTENT = /[\p{L}\p{N}\u0001]/u;

let names: Map<string, string> | undefined;

function lookup(key: string): string | undefined {
  if (!names) {
    names = new Map();
    for (const line of EMOJI_NAMES.split("\n")) {
      const tab = line.indexOf("\t");
      names.set(line.slice(0, tab), line.slice(tab + 1));
    }
  }
  return names.get(key);
}

/** An emoji's short name ("red circle", "flag Poland"). */
export function emojiName(emoji: string): string {
  const key = emoji.replace(/[️\u{1F3FB}-\u{1F3FF}]/gu, "");
  const known = lookup(key) ?? lookup(key.split("‍")[0] ?? "");
  if (known) return known;
  const flag = [...key].map((c) => (c.codePointAt(0) as number) - 0x1f1e6);
  if (flag.length === 2 && flag.every((n) => n >= 0 && n < 26))
    return `flag ${String.fromCharCode(...flag.map((n) => n + 65))}`;
  return "emoji";
}

function decode(s: string): string {
  return s.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi, (m, e: string) => {
    const k = e.toLowerCase();
    if (k === "amp") return "&";
    if (k === "lt") return "<";
    if (k === "gt") return ">";
    if (k === "quot") return '"';
    if (k === "apos") return "'";
    const n = k.startsWith("#x")
      ? Number.parseInt(k.slice(2), 16)
      : Number.parseInt(k.slice(1), 10);
    return Number.isFinite(n) ? String.fromCodePoint(n) : m;
  });
}

function encode(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

interface Edit {
  start: number;
  end: number;
  text: string;
}

/** The edits for one stretch of text between block or line boundaries. */
function editsFor(text: string, inCode: (at: number) => boolean): Edit[] {
  const found = [...text.matchAll(EMOJI)].map((m) => ({
    start: m.index as number,
    end: (m.index as number) + m[0].length,
    emoji: m[0],
  }));
  if (!found.some((f) => ASTRAL.test(f.emoji))) return [];
  // Runs: emoji with only spaces between them.
  const runs: Array<typeof found> = [];
  for (const f of found) {
    const last = runs.at(-1);
    const prev = last?.at(-1);
    if (last && prev && /^\s*$/.test(text.slice(prev.end, f.start))) last.push(f);
    else runs.push([f]);
  }
  const edits: Edit[] = [];
  const named = (run: typeof found) => {
    for (const f of run)
      if (ASTRAL.test(f.emoji))
        edits.push({ start: f.start, end: f.end, text: `[${emojiName(f.emoji)}]` });
  };
  for (const run of runs) {
    if (!run.some((f) => ASTRAL.test(f.emoji))) continue;
    const first = run[0] as (typeof found)[number];
    const last = run.at(-1) as (typeof found)[number];
    if (inCode(first.start)) {
      named(run);
      continue;
    }
    const before = text.slice(0, first.start);
    const after = text.slice(last.end);
    const wordsBefore = CONTENT.test(before);
    const wordsAfter = CONTENT.test(after);
    if (!wordsBefore && !wordsAfter) {
      named(run);
      continue;
    }
    const decoration =
      !wordsBefore ||
      !wordsAfter ||
      run.length > 1 ||
      /[.!?…]["'”’»]*\s*$/u.test(before) ||
      /^\s*[.!?…,;:]/u.test(after);
    if (decoration) {
      let start = first.start;
      let end = last.end;
      if (/^\s/.test(after) && (start === 0 || /\s$/.test(before))) {
        end += (/^\s+/.exec(after) as RegExpExecArray)[0].length;
      } else if (/\s$/.test(before) && (!after || /^[.!?…,;:)\]]/u.test(after))) {
        start -= (/\s+$/.exec(before) as RegExpExecArray)[0].length;
      }
      edits.push({ start, end, text: "" });
      continue;
    }
    const name = emojiName(first.emoji);
    const bracketed = /\($/.test(before) && /^\)/.test(after);
    let out = bracketed ? name : `[${name}]`;
    if (/[\p{L}\p{N}]$/u.test(before)) out = ` ${out}`;
    if (/^[\p{L}\p{N}@#]/u.test(after)) out = `${out} `;
    edits.push({ start: first.start, end: first.end, text: out });
  }
  return edits;
}

/**
 * The converter's XHTML (a body or the notes) with its astral emoji dropped or named (see
 * above). Tags and attributes are left as they are.
 */
export function emojiAsText(xhtml: string): string {
  if (!ASTRAL.test(xhtml)) return xhtml;
  const parts = xhtml.split(/(<[^>]*>)/);
  const out = parts.slice();
  let code = 0;
  let unit: Array<{ i: number; code: boolean }> = [];
  const flush = () => {
    if (!unit.length) return;
    const texts = unit.map((u) => decode(parts[u.i] as string));
    const joined = texts.join("");
    if (ASTRAL.test(joined)) {
      const starts: number[] = [];
      let at = 0;
      for (const t of texts) {
        starts.push(at);
        at += t.length;
      }
      // The part holding a position (an edit at the very end goes to the last part).
      const partAt = (pos: number) => {
        let k = 0;
        while (k + 1 < starts.length && (starts[k + 1] as number) <= pos) k++;
        return k;
      };
      const edits = editsFor(joined, (pos) => unit[partAt(pos)]?.code ?? false);
      if (edits.length) {
        const made = texts.map(() => "");
        // Unedited characters stay in their own part; an edit's text goes into the part where
        // it starts, and what it covers goes from every part it spans.
        const copy = (a: number, b: number) => {
          for (let k = partAt(a); a < b; k++) {
            const end = Math.min(b, (starts[k] as number) + (texts[k] as string).length);
            made[k] += joined.slice(a, end);
            a = end;
          }
        };
        let pos = 0;
        for (const e of edits) {
          copy(pos, e.start);
          made[partAt(e.start)] += e.text;
          pos = e.end;
        }
        copy(pos, joined.length);
        unit.forEach((u, k) => {
          if (made[k] !== texts[k]) out[u.i] = encode(made[k] as string);
        });
      }
    }
    unit = [];
  };
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i] as string;
    if (i % 2 === 1) {
      const m = /^<(\/?)([a-zA-Z][\w:-]*)/.exec(part);
      if (!m) continue;
      const name = (m[2] as string).toLowerCase();
      if (BOUNDARY.test(name)) flush();
      if (name === "pre" || name === "code") {
        if (m[1]) code = Math.max(0, code - 1);
        else if (!part.endsWith("/>")) code++;
      }
      continue;
    }
    if (part) unit.push({ i, code: code > 0 });
  }
  flush();
  return out.join("");
}
