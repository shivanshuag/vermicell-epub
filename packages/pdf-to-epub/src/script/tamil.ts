// W-143 (WP-L2): Tamil script. Spaced, left to right.

import { identity, indicOrphanSign, type ScriptProfile } from "./profile.ts";

export const tamil: ScriptProfile = {
  code: "Taml",
  letter: /\p{Script=Tamil}/u,
  direction: "ltr",
  lang: "ta",
  langs: ["ta"],
  normalise: identity,
  // W-157: vowel signs and the pulli follow a consonant; "ொ ோ ௌ" may come as their two parts.
  orphanSign: indicOrphanSign(
    /[\u0BBE-\u0BC2\u0BC6-\u0BC8\u0BCA-\u0BCD\u0BD7]/u,
    /[\u0B95-\u0BB9]/u,
    undefined,
    ["\u0BC6\u0BBE", "\u0BC7\u0BBE", "\u0BC6\u0BD7"],
  ),
};
