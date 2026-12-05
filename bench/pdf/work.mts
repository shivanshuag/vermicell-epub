// Where the corpus runs read and write. Inputs (the corpus PDFs) are in
// bench/.cache/pdf. What a run makes (our EPUBs and
// reports, the check counts, the scorers' results) goes to a folder of this checkout, so two
// worktrees running the scoreboard at once do not overwrite each other's files.
//
//   BENCH_WORK=<dir>  write there instead of bench/.work/pdf

import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));

/** Shared inputs: corpus/, papers/corpus/, langs/corpus/, … */
export const inputs = join(root, "bench/.cache/pdf");

/** This checkout's outputs: ours/, papers/ours[-forced]/, langs/ours-*\/, checks/, results. */
export const work = process.env.BENCH_WORK
  ? resolve(process.env.BENCH_WORK)
  : join(root, "bench/.work/pdf");
