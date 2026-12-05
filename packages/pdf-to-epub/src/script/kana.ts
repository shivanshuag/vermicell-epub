// W-143 (WP-L2): Hiragana and Katakana (Japanese). Unspaced (W-40); a block with kana is
// Japanese even when most of its letters are Han.

import { identity, type ScriptProfile } from "./profile.ts";

export const kana: ScriptProfile = {
  code: "Kana",
  letter: /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
  direction: "ltr",
  lang: "ja",
  langs: ["ja"],
  normalise: identity,
  // W-158 (WP-J)
  vertical: true,
};
