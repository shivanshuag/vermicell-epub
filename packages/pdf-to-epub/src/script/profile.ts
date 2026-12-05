// W-143 (WP-L2): per-script profiles. The pipeline never guesses a language from the text's
// words outside S16's stop-word test; what differs between writing systems is chosen per text
// run or block from the Unicode script of its letters, through this interface. Latin is the
// default profile and changes nothing. One file per script under src/script/, listed in
// registry.ts; docs/scripts.md says what each one does.

export interface ScriptProfile {
  /** ISO 15924 code ("Arab", "Hebr", "Deva", …). */
  code: string;
  /** Matches one letter of this script. */
  letter: RegExp;
  /** Reading direction of a block written in this script. */
  direction: "ltr" | "rtl";
  /**
   * The language a block in this script is tagged with when the book's own language is in
   * another script (a lang attribute has to name a language; this is the script's most widely
   * read one, and undefined where no single one fits, as for Latin).
   */
  lang?: string;
  /** Languages written in this script, for keeping a PDF's own language tag (W-145). */
  langs?: string[];
  /** Run text after S2's character cleanup: compatibility forms to base letters. */
  normalise(text: string): string;
  /**
   * W-157 (WP-L3): for a script that writes vowels as signs on a consonant, whether the sign
   * at `chars[i]` sits on nothing it can follow (a word start, another vowel sign, a virama).
   * Undefined for the other scripts, and for a character that is no such sign. W-121 counts
   * these: many in a book mean its fonts give the signs in drawing order or map glyphs to the
   * wrong letters.
   */
  orphanSign?(chars: string[], i: number): boolean | undefined;
  /**
   * W-158 (WP-J): the script is also set in vertical columns read right to left (Chinese,
   * Japanese); a page mostly in such columns is turned before S1 (vertical.ts).
   */
  vertical?: boolean;
}

/**
 * W-157: `orphanSign` for an Indic script: `sign` matches its dependent vowel signs and virama,
 * `base` the letters they follow, `nukta` a dot between the two, and `pairs` the two-part
 * vowels written as their parts (Tamil "ொ" as "ெ" + "ா"), where the second part follows the first.
 */
export function indicOrphanSign(
  sign: RegExp,
  base: RegExp,
  nukta: string | undefined,
  pairs: string[],
): (chars: string[], i: number) => boolean | undefined {
  return (chars, i) => {
    const c = chars[i] as string;
    if (!sign.test(c)) return undefined;
    let p = chars[i - 1] ?? " ";
    if (nukta && p === nukta) p = chars[i - 2] ?? " ";
    if (base.test(p)) return false;
    return !pairs.includes(p + c);
  };
}

export const identity = (text: string): string => text;
