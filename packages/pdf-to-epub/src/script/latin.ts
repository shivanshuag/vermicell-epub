// W-143 (WP-L2): Latin script, the default profile: everything the pipeline did before the
// profiles. It changes no text and adds no markup.

import { identity, type ScriptProfile } from "./profile.ts";

export const latin: ScriptProfile = {
  code: "Latn",
  letter: /\p{Script=Latin}/u,
  direction: "ltr",
  normalise: identity,
};
