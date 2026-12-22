// W-1611: Unicode's mathematical alphanumerics (𝐱 𝒟 𝔼 ℝ 𝜽 …), a styled letter both ways.
// MathML written with these characters keeps its letter styles on readers that ignore
// `mathvariant`.

const LATIN: Record<string, number> = {
  bold: 0x1d400,
  italic: 0x1d434,
  "bold-italic": 0x1d468,
  script: 0x1d49c,
  "bold-script": 0x1d4d0,
  fraktur: 0x1d504,
  "double-struck": 0x1d538,
  "bold-fraktur": 0x1d56c,
  "sans-serif": 0x1d5a0,
  "bold-sans-serif": 0x1d5d4,
  "sans-serif-italic": 0x1d608,
  "sans-serif-bold-italic": 0x1d63c,
  monospace: 0x1d670,
};
/** Letters encoded before the block, in the Letterlike Symbols (the block has holes there). */
const HOLES = new Map<number, string>([
  [0x1d455, "ℎ"],
  [0x1d49d, "ℬ"],
  [0x1d4a0, "ℰ"],
  [0x1d4a1, "ℱ"],
  [0x1d4a3, "ℋ"],
  [0x1d4a4, "ℐ"],
  [0x1d4a7, "ℒ"],
  [0x1d4a8, "ℳ"],
  [0x1d4ad, "ℛ"],
  [0x1d4ba, "ℯ"],
  [0x1d4bc, "ℊ"],
  [0x1d4c4, "ℴ"],
  [0x1d506, "ℭ"],
  [0x1d50b, "ℌ"],
  [0x1d50c, "ℑ"],
  [0x1d515, "ℜ"],
  [0x1d51d, "ℨ"],
  [0x1d53a, "ℂ"],
  [0x1d53f, "ℍ"],
  [0x1d545, "ℕ"],
  [0x1d547, "ℙ"],
  [0x1d548, "ℚ"],
  [0x1d549, "ℝ"],
  [0x1d551, "ℤ"],
]);
const GREEK: Record<string, number> = {
  bold: 0x1d6a8,
  italic: 0x1d6e2,
  "bold-italic": 0x1d71c,
  "bold-sans-serif": 0x1d756,
  "sans-serif-bold-italic": 0x1d790,
};
const GREEK_TAIL = "∂ϵϑϰϕϱϖ";
const DIGITS: Record<string, number> = {
  bold: 0x1d7ce,
  "double-struck": 0x1d7d8,
  "sans-serif": 0x1d7e2,
  "bold-sans-serif": 0x1d7ec,
  monospace: 0x1d7f6,
};

function greekIndex(ch: string): number {
  const c = ch.codePointAt(0) ?? 0;
  if (ch === "ϴ") return 17;
  if (c >= 0x391 && c <= 0x3a9 && c !== 0x3a2) return c - 0x391;
  if (ch === "∇") return 25;
  if (c >= 0x3b1 && c <= 0x3c9) return 26 + c - 0x3b1;
  const k = GREEK_TAIL.indexOf(ch);
  return k >= 0 ? 51 + k : -1;
}

/** The letter or digit in a style, or undefined where Unicode has no such character. */
export function styled(ch: string, variant: string): string | undefined {
  const latin = LATIN[variant];
  if (/^[A-Za-z]$/.test(ch) && latin !== undefined) {
    const cp = latin + (ch <= "Z" ? ch.charCodeAt(0) - 65 : 26 + ch.charCodeAt(0) - 97);
    return HOLES.get(cp) ?? String.fromCodePoint(cp);
  }
  const digits = DIGITS[variant];
  if (/^[0-9]$/.test(ch) && digits !== undefined) return String.fromCodePoint(digits + Number(ch));
  const greek = GREEK[variant];
  const g = greekIndex(ch);
  if (g >= 0 && greek !== undefined) return String.fromCodePoint(greek + g);
  return undefined;
}

const BACK = new Map<string, { variant: string; base: string }>();
for (const variant of new Set([
  ...Object.keys(LATIN),
  ...Object.keys(GREEK),
  ...Object.keys(DIGITS),
]))
  for (const base of [
    ..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789",
    ..."ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡϴΣΤΥΦΧΨΩ∇αβγδεζηθικλμνξοπρςστυφχψω",
    ...GREEK_TAIL,
  ]) {
    const s = styled(base, variant);
    if (s && !BACK.has(s)) BACK.set(s, { variant, base });
  }

/** A styled letter's style and plain letter (undefined for a plain character). */
export function unstyle(ch: string): { variant: string; base: string } | undefined {
  return BACK.get(ch);
}
