// W-143 (WP-L2): Han (Chinese; with kana, Japanese). Unspaced (W-40); CJK compatibility
// ideographs and radicals are mapped in S2's cleanText (W-108).

import { identity, type ScriptProfile } from "./profile.ts";

export const han: ScriptProfile = {
  code: "Hani",
  letter: /\p{Script=Han}/u,
  direction: "ltr",
  lang: "zh",
  langs: ["zh"],
  normalise: identity,
  // W-158 (WP-J)
  vertical: true,
};
