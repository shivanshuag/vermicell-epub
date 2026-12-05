// W-143 (WP-L2): Arabic script (Arabic, Persian, Urdu, Pashto…). Right to left. Fonts that map
// glyphs to the presentation forms (U+FB50–FDFF, U+FE70–FEFC: a letter's initial, medial, final
// or isolated shape, lam-alef ligatures) give text that search, line breaking and readers'
// shaping do not treat as letters; NFKC turns each into its base letters, in reading order
// (pdf.js has already put the text in reading order, the ligature as one character).

import type { ScriptProfile } from "./profile.ts";

// U+FDFA–FDFD (honorifics, a whole basmala) stay: NFKC would give a sentence.
const PRESENTATION = /[ﭐ-ﷹ﷾﷿ﹰ-ﻼ]/gu;

export const arabic: ScriptProfile = {
  code: "Arab",
  letter: /\p{Script=Arabic}/u,
  direction: "rtl",
  lang: "ar",
  langs: ["ar", "fa", "ur", "ps", "ckb", "sd", "ug", "ku"],
  normalise: (text) => text.replace(PRESENTATION, (form) => form.normalize("NFKC")),
};
