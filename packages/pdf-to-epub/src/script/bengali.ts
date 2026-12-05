// W-143 (WP-L2): Bengali script (Bengali, Assamese). Spaced, left to right.

import { identity, indicOrphanSign, type ScriptProfile } from "./profile.ts";

export const bengali: ScriptProfile = {
  code: "Beng",
  letter: /\p{Script=Bengali}/u,
  direction: "ltr",
  lang: "bn",
  langs: ["bn", "as"],
  normalise: identity,
  // W-157: vowel signs and the hasanta follow a consonant (or its nukta); "ো ৌ" may come as
  // their two parts.
  orphanSign: indicOrphanSign(
    /[\u09BE-\u09C4\u09C7\u09C8\u09CB-\u09CD\u09D7\u09E2\u09E3]/u,
    /[\u0995-\u09B9\u09CE\u09DC-\u09DF\u09F0\u09F1]/u,
    "\u09BC",
    ["\u09C7\u09BE", "\u09C7\u09D7"],
  ),
};
