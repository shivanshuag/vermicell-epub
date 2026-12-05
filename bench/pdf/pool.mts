// A small job pool for the corpus runs (bench/pdf/checks.mts, bench/pdf/scoreboard.mts): how many jobs at once, and a memory guard.
//
//   --jobs N  or  CONVERT_JOBS=N   (the flag wins; default: cores minus one, at least 1)
//
// The guard: no new job starts while the machine has under 1 GB available (MemAvailable in
// /proc/meminfo, the kernel's estimate of what can be allocated without swapping; MemFree alone
// leaves out the page cache). With nothing running a job starts anyway, so a run never stalls.

import { readFileSync } from "node:fs";
import { availableParallelism, freemem } from "node:os";

export const MIN_FREE_MB = 1024;

/** The --jobs flag, else CONVERT_JOBS, else cores minus one. */
export function jobsFrom(
  args: string[],
  fallback = Math.max(1, availableParallelism() - 1),
): number {
  const i = args.indexOf("--jobs");
  const raw = i >= 0 ? args[i + 1] : process.env.CONVERT_JOBS;
  const n = raw === undefined || raw === "" ? fallback : Number(raw);
  if (!Number.isInteger(n) || n < 1) throw new Error(`--jobs / CONVERT_JOBS: bad value ${raw}`);
  return n;
}

export function availableMb(): number {
  try {
    const m = /MemAvailable:\s+(\d+)/.exec(readFileSync("/proc/meminfo", "utf8"));
    if (m) return Number(m[1]) / 1024;
  } catch {
    // not Linux
  }
  return freemem() / 2 ** 20;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Runs `fn` on every item, at most `jobs` at once, starting a job only when there is memory for
 * it. Results come back in the items' order, whatever order the jobs finish in.
 */
export async function pool<T, R>(
  items: readonly T[],
  jobs: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  let running = 0;
  let waited = false;
  const lane = async () => {
    while (next < items.length) {
      // Memory guard: hold back while others run and memory is short.
      while (running > 0 && availableMb() < MIN_FREE_MB) {
        if (!waited) console.error(`pool: under ${MIN_FREE_MB} MB available, waiting`);
        waited = true;
        await wait(500);
      }
      if (next >= items.length) break;
      const i = next++;
      running++;
      try {
        out[i] = await fn(items[i] as T, i);
      } finally {
        running--;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(jobs, items.length)) }, lane));
  return out;
}
