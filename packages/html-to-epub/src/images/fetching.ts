// Asks the caller's `fetchImage` for the book's pictures, with manners: a site that answers
// "too many requests", or drops the connection, is given time before it is asked again and is
// then asked slowly until it answers well, while pictures on other sites go on; an answer that
// will not change (404, 403, 410) is not asked for twice; and all the pictures of a book
// together have one time limit. Nothing here knows whether it runs in Node or in a browser.
//
// Only when a picture is asked for depends on the answers; which picture goes where in the book
// does not, so the same answers give the same book.

import type { FetchImage, FetchPage, PicturesNotFetched } from "../types.ts";

/** The first wait after a refusal that names none, in milliseconds; each next is twice as long. */
const FIRST_WAIT = 2_000;
const LONGEST_WAIT = 32_000;
/** A wait the site asks for (Retry-After) is kept up to this. */
const LONGEST_ASKED_WAIT = 60_000;
/** Waiting for one site in a row, with no good answer between, before its pictures are given up. */
const PATIENCE = 90_000;
/** A site that refused is asked one picture at a time, this far apart, halved by each good answer. */
const SLOW_GAP = 1_000;
const LEAST_GAP = 100;
/** Tries in a row a site gave no answer to; past them each picture is tried once only. */
const SILENT = 4;

/** What is known of why a picture did not come. */
export class NotFetched extends Error {
  readonly why: keyof PicturesNotFetched | "tooLarge";
  constructor(why: NotFetched["why"], reason: string) {
    super(reason);
    this.why = why;
  }
}

/** Time, as the waits see it (tests give their own). */
export interface Clock {
  now(): number;
  after(ms: number, run: () => void): () => void;
}

const CLOCK: Clock = {
  now: () => Date.now(),
  after: (ms, run) => {
    const t = setTimeout(run, Math.min(ms, 2 ** 31 - 1));
    return () => clearTimeout(t);
  },
};

interface Site {
  /** Requests out now. */
  open: number;
  /** One at a time, `gap` apart. */
  slow: boolean;
  gap: number;
  notBefore: number;
  /** Refusals and waiting since the last good answer. */
  refusals: number;
  waited: number;
  /** Tries in a row with no answer at all. */
  silent: number;
  /** Changes at each setback, so that requests sent before it say nothing about after it. */
  era: number;
  gaveUp?: NotFetched;
  line: Array<() => void>;
  timer: boolean;
}

/** The places for work done at the same time; one waiting for a slow site gives up its place. */
export class Places {
  private free: number;
  private readonly back: Array<() => void> = [];
  private readonly start: Array<() => void> = [];
  private away = 0;
  private readonly full: () => boolean;

  /** `full`: whether finished work piles up behind a waiting picture, so that no more starts. */
  constructor(count: number, full: () => boolean = () => false) {
    this.free = Math.max(1, count);
    this.full = full;
  }

  take(): Promise<void> {
    return new Promise((go) => {
      this.start.push(go);
      this.next();
    });
  }

  leave(): void {
    this.free++;
    this.next();
  }

  /** Waits without holding a place. */
  async without(wait: Promise<void>): Promise<void> {
    this.away++;
    this.leave();
    await wait;
    await new Promise<void>((go) => {
      this.back.push(go);
      this.next();
    });
  }

  private next(): void {
    while (this.free > 0) {
      const returning = this.back.shift();
      if (returning) this.away--;
      else if (this.away > 0 && this.full()) return;
      const go = returning ?? this.start.shift();
      if (!go) return;
      this.free--;
      go();
    }
  }
}

const numberOf = (e: unknown, key: string): number | undefined => {
  const v = (e as Record<string, unknown> | null | undefined)?.[key];
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
};

const siteOf = (url: string): string => {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
};

export class PictureFetcher {
  private readonly sites = new Map<string, Site>();
  private readonly ask: FetchImage;
  private readonly timeMs: number;
  private readonly clock: Clock;
  private deadline: number | undefined;

  constructor(ask: FetchImage, timeMs: number, clock: Clock = CLOCK) {
    this.ask = ask;
    this.timeMs = timeMs;
    this.clock = clock;
  }

  /** The picture's bytes; a `NotFetched` is thrown when it does not come. */
  async get(url: string, places?: Places): Promise<Uint8Array> {
    const site = this.site(url);
    let unsaid = 0;
    let dropped = 0;
    for (let asked = 0; ; asked++) {
      await this.turn(site, places, asked > 0);
      const era = site.era;
      let failed: unknown;
      let bytes: Uint8Array | null = null;
      try {
        bytes = await this.timed((signal) => this.ask(url, { signal }));
      } catch (e) {
        failed = e ?? new Error("fetch failed");
      } finally {
        site.open--;
      }
      const answer = this.judge(site, era, bytes, failed);
      this.wake(site);
      if (bytes?.length) return bytes;
      if (answer instanceof NotFetched) throw answer;
      // Nothing said about why: tried once more at once.
      if (answer === "unsaid" && ++unsaid > 1) throw new NotFetched("failed", "fetch failed");
      if (answer === "dropped" && (++dropped > 1 || site.silent > SILENT)) {
        const status = numberOf(failed, "status");
        throw new NotFetched(
          "failed",
          `fetch failed (${status === undefined ? "no answer" : `HTTP ${status}`})`,
        );
      }
    }
  }

  /** A page asked for on the way (a picture's own page), inside the same time limit. */
  async page(url: string, fetchPage: FetchPage): Promise<string | null> {
    try {
      return await this.timed(() => fetchPage(url));
    } catch {
      return null;
    }
  }

  private site(url: string): Site {
    const name = siteOf(url);
    let s = this.sites.get(name);
    if (!s) {
      s = {
        open: 0,
        slow: false,
        gap: 0,
        notBefore: 0,
        refusals: 0,
        waited: 0,
        silent: 0,
        era: 0,
        line: [],
        timer: false,
      };
      this.sites.set(name, s);
    }
    return s;
  }

  private left(): number {
    this.deadline ??= this.clock.now() + this.timeMs;
    return this.deadline - this.clock.now();
  }

  /** What an answer means: undefined for a picture, else why there is none, or what to do. */
  private judge(
    site: Site,
    era: number,
    bytes: Uint8Array | null,
    failed: unknown,
  ): NotFetched | "again" | "unsaid" | "dropped" | undefined {
    if (failed instanceof NotFetched) return failed;
    const status = numberOf(failed, "status");
    const current = era === site.era;
    if (status === 429 || status === 503) {
      if (current) this.refused(site, status, numberOf(failed, "retryAfterMs"));
      return site.gaveUp ?? "again";
    }
    const large = failed !== undefined && /too large|over \d+ bytes/.test(String(failed));
    if (
      failed !== undefined &&
      !large &&
      (status === undefined || status >= 500 || status === 408)
    ) {
      if (current) this.silence(site);
      return "dropped";
    }
    if (failed === undefined && !bytes?.length) return "unsaid";
    if (current) this.answered(site);
    if (large) return new NotFetched("tooLarge", "too large to fetch");
    return failed === undefined
      ? undefined
      : new NotFetched("gone", `fetch failed (HTTP ${status})`);
  }

  private answered(site: Site): void {
    site.refusals = 0;
    site.waited = 0;
    site.silent = 0;
    if (!site.slow) return;
    site.gap /= 2;
    if (site.gap < LEAST_GAP) {
      site.gap = 0;
      site.slow = false;
    }
  }

  private refused(site: Site, status: number, asked = 0): void {
    const growing = Math.min(LONGEST_WAIT, FIRST_WAIT * 2 ** site.refusals);
    const wait = Math.min(
      LONGEST_ASKED_WAIT,
      asked > 0 && site.refusals === 0 ? asked : Math.max(asked, growing),
    );
    site.refusals++;
    site.waited += wait;
    if (site.waited > PATIENCE || wait >= this.left())
      site.gaveUp = new NotFetched("busy", `fetch failed (site busy, HTTP ${status})`);
    this.setback(site, wait);
  }

  private silence(site: Site): void {
    site.silent++;
    this.setback(site, site.silent > SILENT ? 0 : FIRST_WAIT);
  }

  private setback(site: Site, wait: number): void {
    site.era++;
    site.slow = true;
    site.gap = SLOW_GAP;
    site.notBefore = this.clock.now() + wait;
  }

  private may(site: Site): boolean {
    return !site.slow || (site.open === 0 && this.clock.now() >= site.notBefore);
  }

  private admit(site: Site): void {
    site.open++;
    if (site.slow) site.notBefore = this.clock.now() + site.gap;
  }

  /** Waits until the site may be asked; a picture asked for before goes ahead of new ones. */
  private async turn(site: Site, places: Places | undefined, first: boolean): Promise<void> {
    if (!site.gaveUp && (site.line.length === 0 || first) && this.may(site)) this.admit(site);
    else if (!site.gaveUp) {
      const wait = new Promise<void>((go) => {
        if (first) site.line.unshift(go);
        else site.line.push(go);
      });
      this.wake(site);
      await (places ? places.without(wait) : wait);
    } else site.open++;
    const why = site.gaveUp ?? (this.left() <= 0 ? this.late() : undefined);
    if (!why) return;
    site.open--;
    this.wake(site);
    throw why;
  }

  /** Lets the next in line ask, now or when the site's wait is over. */
  private wake(site: Site): void {
    while (site.line.length > 0) {
      if (!site.gaveUp && this.left() > 0 && !this.may(site)) {
        // Woken again by the one that is out, else by the clock.
        if (site.open > 0 || site.timer) return;
        site.timer = true;
        const wait = Math.min(site.notBefore - this.clock.now(), this.left());
        this.clock.after(Math.max(1, wait), () => {
          site.timer = false;
          this.wake(site);
        });
        return;
      }
      this.admit(site);
      site.line.shift()?.();
    }
  }

  private late(): NotFetched {
    return new NotFetched("timeLimit", "fetch failed (time limit)");
  }

  /** The work, or a throw when the time for the book's pictures is up; the request is ended. */
  private async timed<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const left = this.left();
    if (left <= 0) throw this.late();
    const ended = new AbortController();
    if (!Number.isFinite(left)) return await work(ended.signal);
    let stop = () => {};
    const over = new Promise<never>((_, no) => {
      stop = this.clock.after(left, () => {
        no(this.late());
        ended.abort();
      });
    });
    try {
      return await Promise.race([work(ended.signal), over]);
    } finally {
      stop();
    }
  }
}

/** What to say of the pictures that did not come; undefined when all did. */
export function notFetchedWarning(n: PicturesNotFetched, timeMs: number): string | undefined {
  const parts = [
    n.busy && `${n.busy} the site was too busy to give`,
    n.timeLimit && `${n.timeLimit} the time limit of ${Math.round(timeMs / 1000)} s cut off`,
    n.gone && `${n.gone} the site does not have or refuses`,
    n.failed && `${n.failed} failed`,
  ].filter(Boolean);
  const all = n.busy + n.timeLimit + n.gone + n.failed;
  return all > 0
    ? `${all} picture${all === 1 ? "" : "s"} could not be fetched: ${parts.join(", ")}`
    : undefined;
}
