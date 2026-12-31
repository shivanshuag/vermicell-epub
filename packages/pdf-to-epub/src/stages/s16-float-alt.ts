// W-124 (new in X4 round): alt text for float pictures (W-114). A screen reader, or a reader
// that cannot show the picture, gets a short, ordered description instead of the raw text of the
// region: "Equation (1.1): dρ(u) = …", "Table 2: Parameter values …", "Figure 3: …".

const MAX_ALT = 300;
/** W-1894: the words of a labelled picture. */
const MAX_LABELS = 2000;

// MathType's private encoding (W-92): brackets "ð" "Þ", "¼" for "=", "þ" for "+", "À" for "−".
const MATHTYPE: Record<string, string> = { ð: "(", Þ: ")", "¼": "=", þ: "+", À: "−" };

const OPEN = "([{⟨";
const CLOSE = ")]}⟩";

/** Drops brackets with no partner, keeping the rest in reading order. */
function balanceBrackets(text: string): string {
  const chars = [...text];
  const drop = new Set<number>();
  const stack: number[] = [];
  chars.forEach((c, i) => {
    if (OPEN.includes(c)) stack.push(i);
    else if (CLOSE.includes(c)) {
      const top = stack.at(-1);
      if (top !== undefined && OPEN.indexOf(chars[top] as string) === CLOSE.indexOf(c)) stack.pop();
      else drop.add(i);
    }
  });
  for (const i of stack) drop.add(i);
  return chars.filter((_, i) => !drop.has(i)).join("");
}

/**
 * The linear form of a display equation's extracted text: MathType brackets and signs read
 * back, the printed number and radical-extender fragments ("ffiffiffi") removed, unpartnered
 * brackets and stray punctuation at the ends dropped, spaces normalised. No LaTeX.
 */
export function equationText(text: string, number?: string): string {
  let t = text;
  if (/[ðÞ]/.test(t)) t = t.replace(/[ðÞ¼þÀ]/g, (c) => MATHTYPE[c] ?? c);
  if (number) {
    const n = number.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    t = t.replace(new RegExp(`(?<![_^])\\(\\s*${n}\\s*\\)`, "g"), " ");
  }
  t = t
    .replace(/\S*(?:ffi){2,}\S*/gu, " ")
    .replace(/\bs?f*(?:ffi)+f*\b/gu, " ")
    .replace(/(?:^|\s)[<>](?:\s+[<>])+(?=\s|$)/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  t = balanceBrackets(t)
    .replace(/\s+/g, " ")
    .replace(/^[\s,.;:]+|[\s,;:]+$/gu, "")
    .trim();
  return t;
}

const LABEL =
  /^\s*(Fig(?:ure)?s?\.?|Table|Algorithm|Listing|Scheme|Chart|Plate|Map|Illustration)\s*([A-Z]?\d+(?:[.-]\d+)*[a-z]?|[IVXLC]+)\s*[.:|—–-]?\s*/iu;

const KIND_NAME: Record<string, string> = { fig: "Figure", figs: "Figures", figure: "Figure" };

/** "Fig 7. Bode diagrams." → "Figure 7: Bode diagrams." Other captions are kept as given. */
export function captionAlt(caption: string): string {
  const text = caption.replace(/\s+/g, " ").trim();
  const m = LABEL.exec(text);
  if (!m) return text;
  const word = (m[1] as string).replace(/\.$/, "");
  const kind =
    KIND_NAME[word.toLowerCase()] ?? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
  const rest = text.slice(m[0].length).trim();
  return rest ? `${kind} ${m[2]}: ${rest}` : `${kind} ${m[2]}`;
}

/** A printed number at the end of an equation's text that W-92 did not take apart. */
const TRAILING_NUMBER = /(?<![_^])\((\d+(?:\.\d+)*[a-z]?)\)\s*$/u;
/** The same number read out of order: just after the equation's closing "." or ",". */
const PUNCTUATED_NUMBER = /[.,]\s*\((\d+(?:\.\d+)*[a-z]?)\)(?=\s|$)/u;

/** The text up to a limit of characters, cut between words. */
function cutAtWord(text: string, max: number): string {
  const chars = [...text];
  if (chars.length <= max) return text;
  const head = chars.slice(0, max - 1).join("");
  const space = head.lastIndexOf(" ");
  return `${space > max / 2 ? head.slice(0, space) : head}…`;
}

// W-124: a number can be part of an identifier, have internal punctuation, or carry a unit.
const CAPTION_TOKEN =
  /[+−-]?\.?[\p{L}\p{M}\p{N}_]+(?:(?:[.:/‐‑–-]|(?<=\p{N}),(?=\p{N}))[\p{L}\p{M}\p{N}_]+)*(?:%|°[\p{L}\p{M}]*)?/gu;

/** W-2400: only complete terms with an unambiguous reading in the equation's font. */
export function repairEquationAlt(
  text: string,
  fonts: readonly ReadonlyMap<string, string | null>[],
): string {
  if (fonts.length !== 1) return text;
  return text.replace(/[\p{L}\p{N}\uFFFD]+/gu, (term) => {
    if (!term.includes("\uFFFD")) return term;
    const replacement = fonts[0]?.get(term.normalize("NFKC"));
    if (!replacement || replacement.length !== [...term].length) return term;
    return [...term].map((c, i) => (c === "\uFFFD" ? replacement[i] : c)).join("");
  });
}

/** W-124: the alt text of a float's picture. */
export function floatAlt(f: {
  kind: string;
  text?: string;
  number?: string;
  caption?: string;
  labels?: string;
}): string {
  if (f.labels) return cutAtWord(f.labels, MAX_LABELS);
  let alt = "";
  if (f.caption?.trim()) alt = captionAlt(f.caption);
  else if (f.kind === "equation") {
    const text = f.text ?? "";
    const number = f.number ?? (TRAILING_NUMBER.exec(text) ?? PUNCTUATED_NUMBER.exec(text))?.[1];
    const body = equationText(text, number);
    const head = number ? `Equation (${number})` : "Equation";
    alt = body ? `${head}: ${body}` : head;
  }
  const chars = [...alt];
  if (chars.length <= MAX_ALT) return alt;
  const head = chars.slice(0, MAX_ALT - 1).join("");
  if (f.kind === "figure" && f.caption) {
    for (const token of alt.matchAll(CAPTION_TOKEN)) {
      if (token.index >= head.length) break;
      if (token.index + token[0].length > head.length && /\p{N}/u.test(token[0])) {
        const prefix = head.slice(0, token.index).trimEnd();
        // As with cutAtWord, retain the hard cut when there is no nearby safe boundary.
        if ([...prefix].length > MAX_ALT / 2) return `${prefix}…`;
        break;
      }
    }
  }
  return `${head}…`;
}
