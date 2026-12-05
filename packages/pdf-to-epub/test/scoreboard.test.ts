// The score floor: no corpus document may score below bench/pdf/scoreboard.json. The corpus
// run converts and scores every PDF (minutes), so it runs only with SCOREBOARD=1; documents
// whose PDFs are not on this machine are skipped.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { type Board, compare } from "../../../bench/pdf/scoreboard.mts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const script = `${root}bench/pdf/scoreboard.mts`;
const board = `${root}bench/pdf/scoreboard.json`;

const entry = (score: Record<string, number>, checks: Record<string, number> = {}) => ({
  score,
  checks,
});

describe("score floor", () => {
  it("flags a score down, a bad count up and a new check finding; skips absent documents", () => {
    const floor: Board = {
      a: entry({ total: 90, "parts.heads": 2 }, { "link-text": 3 }),
      gone: entry({ total: 50 }),
    };
    const now: Board = { a: entry({ total: 89, "parts.heads": 3 }, { "link-text": 3, bleed: 1 }) };
    expect(compare(floor, now).worse.map((c) => c.what)).toEqual([
      "score total",
      "score parts.heads",
      "check bleed",
    ]);
    const fine: Board = { a: entry({ total: 91, "parts.heads": 1 }, { "link-text": 0 }) };
    const r = compare(floor, fine);
    expect(r.worse).toEqual([]);
    expect(r.better).toHaveLength(3);
  });

  it.skipIf(!process.env.SCOREBOARD || !existsSync(board))(
    "no corpus document drops below the floor",
    () => {
      let out = "";
      let failed = false;
      try {
        out = execFileSync(process.execPath, [script, "--convert"], {
          cwd: root,
          maxBuffer: 1 << 26,
        }).toString();
      } catch (e) {
        failed = true;
        out = String((e as { stdout?: Buffer }).stdout ?? e);
      }
      const worse = out.split("\n").filter((l) => l.startsWith("WORSE"));
      expect(worse).toEqual([]);
      expect(failed).toBe(false);
    },
    1_800_000,
  );
});
