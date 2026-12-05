// W-143 (WP-L2): Hebrew script (Hebrew, Yiddish). Right to left. The presentation forms
// (U+FB1D–FB4F: letters with their points as one character, wide letters) become the letters
// and points they stand for.

import type { ScriptProfile } from "./profile.ts";

const PRESENTATION = /[\uFB1D-\uFB4F]/gu;

export const hebrew: ScriptProfile = {
  code: "Hebr",
  letter: /\p{Script=Hebrew}/u,
  direction: "rtl",
  lang: "he",
  langs: ["he", "iw", "yi"],
  normalise: (text) => text.replace(PRESENTATION, (form) => form.normalize("NFKC")),
};
