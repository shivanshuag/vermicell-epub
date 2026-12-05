// Real-book checks for S12–S14, through the whole pipeline (test/corpus.ts). They measure hyphen
// samples and chapter lists against the truth files.

import { describe, expect, it } from "vitest";
import { hasCorpus, realBook, truth } from "../../test/corpus.ts";
import type { NavEntry } from "./s14-headings.ts";
import { titleSimilarity } from "./s14-headings.ts";

interface HyphenSample {
  lineEnd: string;
  nextLineStart: string;
  correct: string;
  kind: "join" | "keep";
}

const run = async (id: string) => {
  const { inspected } = await realBook(id);
  const { hyphens, headings } = inspected;
  if (!hyphens || !headings) throw new Error(`${id}: the pipeline stopped before S14`);
  return { hyphens, headings };
};

const word = (s: string) => s.replace(/^[^\p{L}\p{N}]+/u, "").replace(/[-­‐]+$/u, "");
const head = (s: string) => (s.match(/^[^\s,.;:!?”"’)—–]+/u)?.[0] ?? s).replace(/^[“"‘(]/u, "");

/** Whether each truth sample came out right in the decisions S13 took. */
export async function hyphenScore(id: string) {
  const { hyphens } = await run(id);
  const samples = truth(id).hyphens as HyphenSample[];
  const wrong: string[] = [];
  for (const s of samples) {
    // "--" is a dash, not a hyphen (W-53): no hyphen decision may be taken on it.
    if (/--$/.test(s.lineEnd)) {
      if (hyphens.decisions.some((x) => x.before.endsWith("-"))) wrong.push(s.lineEnd);
      continue;
    }
    const a = word(s.lineEnd).toLowerCase();
    const b = head(s.nextLineStart).toLowerCase();
    const d = hyphens.decisions.find(
      (x) => x.before.toLowerCase().endsWith(a) && x.after.toLowerCase().startsWith(b),
    );
    const want = s.kind === "join";
    if (!d || d.join !== want)
      wrong.push(
        `${s.lineEnd}|${s.nextLineStart} → ${d ? (d.join ? "joined" : "kept") : "missing"} (${d?.step ?? "-"})`,
      );
  }
  return { samples: samples.length, wrong, dashes: hyphens.dashes };
}

/** Nav entries in order, each with its heading's level (or its nav depth for an anchor). */
const flat = (
  nav: NavEntry[],
  levels: Map<string, number>,
  depth = 1,
): Array<{ label: string; level: number }> =>
  nav.flatMap((e) => [
    { label: e.label, level: levels.get(e.target) ?? depth },
    ...flat(e.children, levels, depth + 1),
  ]);

export async function chapterScore(id: string) {
  const { headings } = await run(id);
  const want = truth(id).chapters as Array<{ title: string; level: number; label?: string }>;
  const levelOf = new Map(
    headings.blocks.flatMap((b) => (b.kind === "heading" ? [[b.id, b.level] as const] : [])),
  );
  const got = flat(headings.nav, levelOf);
  // Walk both in order; a truth entry matches the next nav entry whose label contains its
  // title (or label), at the same level.
  let j = 0;
  let found = 0;
  let levels = 0;
  const missing: string[] = [];
  for (const w of want) {
    const k = got.findIndex(
      (g, i) =>
        i >= j &&
        [w.title, w.label, w.label ? `${w.label}: ${w.title}` : undefined].some(
          (t) =>
            t &&
            (titleSimilarity(g.label, t) >= 0.6 || g.label.toLowerCase().includes(t.toLowerCase())),
        ),
    );
    if (k < 0) {
      missing.push(w.title);
      continue;
    }
    found++;
    if (got[k]?.level === w.level) levels++;
    j = k + 1;
  }
  return { truth: want.length, nav: got.length, found, levels, missing, got };
}

const BOOKS = ["frankenstein", "poincare", "hume", "alice", "arxiv-bambidrop", "pp-two-column"];

describe("S13 hyphen samples on real books (whole pipeline)", () => {
  for (const id of BOOKS) {
    it.skipIf(!hasCorpus(id))(
      id,
      async () => {
        const r = await hyphenScore(id);
        if (process.env.F1_REPORT) console.log(id, JSON.stringify(r));
        expect(r.wrong).toEqual([]);
      },
      60_000,
    );
  }
});

describe("S14 chapter lists on real books (whole pipeline)", () => {
  for (const id of ["frankenstein", "poincare", "hume", "alice", "dickinson"]) {
    it.skipIf(!hasCorpus(id))(
      id,
      async () => {
        const r = await chapterScore(id);
        if (process.env.F1_REPORT)
          console.log(id, JSON.stringify({ ...r, got: r.got.slice(0, 60) }));
        expect(r.missing).toEqual([]);
        expect(r.levels).toBe(r.truth);
      },
      60_000,
    );
  }
});
