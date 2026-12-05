// W-143 (WP-L2): Hangul (Korean). Spaced between words, unlike Han and kana.

import { identity, type ScriptProfile } from "./profile.ts";

export const hangul: ScriptProfile = {
  code: "Hang",
  letter: /\p{Script=Hangul}/u,
  direction: "ltr",
  lang: "ko",
  langs: ["ko"],
  normalise: identity,
};
