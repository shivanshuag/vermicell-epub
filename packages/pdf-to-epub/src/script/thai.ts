// W-143 (WP-L2): Thai script. Left to right, no spaces between words (line joins: W-40 in
// stages/scripts.ts, which lists Thai with the other unspaced scripts).

import { identity, type ScriptProfile } from "./profile.ts";

export const thai: ScriptProfile = {
  code: "Thai",
  letter: /\p{Script=Thai}/u,
  direction: "ltr",
  lang: "th",
  langs: ["th"],
  normalise: identity,
};
