// W-143 (WP-L2): Cyrillic script. Left to right and spaced like Latin; no single language (S16's stop words
// tell Russian from Ukrainian), so a block gets no lang of its own.

import { identity, type ScriptProfile } from "./profile.ts";

export const cyrillic: ScriptProfile = {
  code: "Cyrl",
  letter: /\p{Script=Cyrillic}/u,
  direction: "ltr",
  langs: ["ru", "uk", "be", "bg", "sr", "mk", "kk", "ky", "mn", "tg"],
  normalise: identity,
};
