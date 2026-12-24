// Pictures from sites that are slow, busy or silent: the waits and the time limit (with a clock
// of the test's own), and the whole converter against a small server that misbehaves.

import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Clock, NotFetched, PictureFetcher, Places } from "../src/images/fetching.ts";
import { convertHtml, pictureFailure, retryAfterMs } from "../src/index.ts";
import { nodeImageFetcher } from "../src/node.ts";
import type { FetchImage } from "../src/types.ts";
import { article, picture } from "./helpers.ts";

const NOW = new Date("2026-01-01T00:00:00Z");
const PIXELS = new Uint8Array([1, 2, 3]);

/** A clock that jumps to the next thing due as soon as nothing else is going on. */
class TestClock implements Clock {
  private t = 0;
  private due: Array<{ at: number; run: () => void }> = [];
  now() {
    return this.t;
  }
  after(ms: number, run: () => void) {
    const d = { at: this.t + ms, run };
    this.due.push(d);
    return () => {
      this.due = this.due.filter((x) => x !== d);
    };
  }
  async play<T>(work: Promise<T>): Promise<T> {
    let over = false;
    const end = () => {
      over = true;
    };
    work.then(end, end);
    for (let i = 0; i < 100_000; i++) {
      await new Promise((go) => setImmediate(go));
      if (over) return work;
      const first = this.due.sort((a, b) => a.at - b.at).shift();
      if (!first) throw new Error("nothing is due and the work is not over");
      this.t = Math.max(this.t, first.at);
      first.run();
    }
    throw new Error("never over");
  }
}

const failure = (status: number, retryAfter?: number) =>
  Object.assign(new Error(`HTTP ${status}`), { status, retryAfterMs: retryAfter });

/** Asks for the pictures as the converter does; gives what came of each and when it was asked. */
async function ask(
  urls: string[],
  answer: (url: string, at: number, clock: TestClock) => Promise<Uint8Array | null>,
  { places = 2, timeMs = 180_000 } = {},
) {
  const clock = new TestClock();
  const asked: Array<[string, number]> = [];
  const f = new PictureFetcher(
    (url) => {
      asked.push([url, clock.now()]);
      return answer(url, clock.now(), clock);
    },
    timeMs,
    clock,
  );
  const p = new Places(places);
  const got: string[] = [];
  const at: number[] = [];
  const all = urls.map(async (u, i) => {
    await p.take();
    try {
      await f.get(u, p);
      got[i] = "ok";
    } catch (e) {
      if (!(e instanceof NotFetched)) throw e;
      got[i] = e.message;
    } finally {
      at[i] = clock.now();
      p.leave();
    }
  });
  await clock.play(Promise.all(all));
  return { got, asked, at, end: clock.now() };
}
const many = (n: number, host = "a.example") =>
  Array.from({ length: n }, (_, i) => `https://${host}/${i + 1}.png`);

describe("asking a site for pictures", () => {
  it("gets every picture of a site that allows 200 a minute and names no wait", async () => {
    let times: number[] = [];
    const r = await ask(many(298), async (_u, at, clock) => {
      await new Promise<void>((go) => clock.after(300, go));
      times = times.filter((t) => t > at - 60_000);
      if (times.length >= 200) throw failure(429);
      times.push(at);
      return PIXELS;
    });
    expect(r.got.every((g) => g === "ok")).toBe(true);
    // A few refusals, not one for each picture.
    expect(r.asked.length).toBeLessThan(298 + 10);
    expect(r.end).toBeLessThan(120_000);
  });

  it("waits as long as the site asks, up to a minute", async () => {
    const busyUntil = (ms: number, says: number) => async (_u: string, at: number) => {
      if (at < ms) throw failure(429, says);
      return PIXELS;
    };
    const five = await ask(many(1), busyUntil(5_000, 5_000));
    expect(five.asked.map((a) => a[1])).toEqual([0, 5_000]);
    const hour = await ask(many(1), busyUntil(60_000, 3_600_000));
    expect(hour.asked.map((a) => a[1])).toEqual([0, 60_000]);
    expect(hour.got).toEqual(["ok"]);
  });

  it("stops asking a site that stays busy, and says so", async () => {
    const r = await ask(many(50), async () => {
      throw failure(503);
    });
    expect(new Set(r.got)).toEqual(new Set(["fetch failed (site busy, HTTP 503)"]));
    // The two sent at first, then one after each growing wait: 2, 4, 8, 16 and 32 seconds.
    expect(r.asked.map((a) => a[1])).toEqual([0, 0, 2_000, 6_000, 14_000, 30_000, 62_000]);
  });

  it("slows down after a refusal and speeds up again with good answers", async () => {
    let refused = false;
    const r = await ask(many(12), async (_u, at, clock) => {
      await new Promise<void>((go) => clock.after(10, go));
      if (!refused && at >= 0) {
        refused = true;
        throw failure(429, 1_000);
      }
      return PIXELS;
    });
    const times = r.asked.map((a) => a[1]);
    const from = times.findIndex((t) => t >= 1_000);
    const gaps = times.slice(from, from + 5).map((t, i, all) => (i ? t - (all[i - 1] ?? 0) : 0));
    expect(gaps.slice(1)).toEqual([1_000, 500, 250, 10]);
    // Then all the rest with no wait.
    expect(r.end - (times[from + 4] ?? 0)).toBeLessThan(100);
  });

  it("asks once for a picture that is not there, twice for one with no answer", async () => {
    for (const status of [403, 404, 410]) {
      const r = await ask(many(3), async () => {
        throw failure(status);
      });
      expect(r.asked).toHaveLength(3);
      expect(r.got[0]).toBe(`fetch failed (HTTP ${status})`);
      expect(r.end).toBe(0);
    }
    const dropped = await ask(many(1), async () => {
      throw new TypeError("fetch failed");
    });
    expect(dropped.asked.map((a) => a[1])).toEqual([0, 2_000]);
    expect(dropped.got).toEqual(["fetch failed (no answer)"]);
    // Nothing said about why: once more, at once, as ever.
    const nothing = await ask(many(1), async () => null);
    expect(nothing.asked.map((a) => a[1])).toEqual([0, 0]);
    expect(nothing.got).toEqual(["fetch failed"]);
  });

  it("goes on with other sites while one is waited for", async () => {
    const r = await ask(
      [...many(6, "busy.example"), ...many(20, "fast.example")],
      async (u, at) => {
        if (u.includes("busy") && at < 30_000) throw failure(429, 30_000);
        return PIXELS;
      },
    );
    expect(r.got.every((g) => g === "ok")).toBe(true);
    expect(Math.max(...r.at.slice(6))).toBe(0);
    expect(Math.min(...r.at.slice(0, 6))).toBe(30_000);
  });

  it("gives a site that never answers one place only, and ends at the time limit", async () => {
    const hang = (clock: TestClock) =>
      new Promise<never>((_, no) => clock.after(10_000, () => no(new Error("timeout"))));
    const r = await ask(
      [...many(100, "dead.example"), ...many(20, "fast.example")],
      (u, _at, clock) => (u.includes("dead") ? hang(clock) : Promise.resolve(PIXELS)),
    );
    expect(r.end).toBe(180_000);
    expect(r.got.slice(100).every((g) => g === "ok")).toBe(true);
    expect(Math.max(...r.at.slice(100))).toBeLessThan(11_000);
    expect(r.got.filter((g) => g === "fetch failed (time limit)").length).toBeGreaterThan(70);
  });
});

describe("what a site's answer says", () => {
  it("reads Retry-After as seconds or as a date", () => {
    const now = Date.parse("2026-01-01T00:00:00Z");
    expect(retryAfterMs("120", now)).toBe(120_000);
    expect(retryAfterMs("Thu, 01 Jan 2026 00:00:30 GMT", now)).toBe(30_000);
    expect(retryAfterMs("Wed, 31 Dec 2025 00:00:00 GMT", now)).toBe(0);
    expect(retryAfterMs("soon", now)).toBeUndefined();
    expect(retryAfterMs(null, now)).toBeUndefined();
    const f = pictureFailure(new Response("", { status: 429, headers: { "retry-after": "7" } }));
    expect([f.status, f.retryAfterMs]).toEqual([429, 7_000]);
  });
});

describe("a whole page from a server that misbehaves", () => {
  // Two servers are two sites (the port is part of the name).
  const servers = [0, 1].map(() => createServer((q, s) => serve(q, s)));
  let site: string[] = [];
  const seen = new Map<string, number>();
  const asked: string[] = [];
  const png = (path: string) =>
    picture(600, 400 + (createHash("md5").update(path).digest()[0] ?? 0));

  function serve(q: IncomingMessage, s: ServerResponse) {
    const path = q.url ?? "";
    asked.push(path);
    const n = (seen.get(path) ?? 0) + 1;
    seen.set(path, n);
    const kind = path.split("/")[1];
    if (kind === "hang") return;
    if (kind === "drop" && n === 1) return void q.socket.destroy();
    if (kind === "gone") return void s.writeHead(404).end();
    if (kind === "busy" && n === 1) return void s.writeHead(429).end();
    if (kind === "says" && n === 1) return void s.writeHead(429, { "retry-after": "1" }).end();
    s.writeHead(200, { "content-type": "image/png" }).end(png(path));
  }

  beforeAll(async () => {
    for (const s of servers) await new Promise<void>((go) => s.listen(0, "127.0.0.1", go));
    site = servers.map((s) => `http://127.0.0.1:${(s.address() as AddressInfo).port}`);
  });
  afterAll(async () => {
    for (const s of servers) {
      s.closeAllConnections();
      await new Promise((go) => s.close(go));
    }
  });

  const page = (urls: string[]) =>
    `<html><head><title>A story</title></head><body><article><h1>A story</h1>${urls
      .map(
        (u, i) =>
          `<p>Paragraph ${i} of the article tells the reader something worth knowing about the subject at some length, so that it reads as running prose.</p><figure><img src="${u}" alt="Picture ${i}"></figure>`,
      )
      .join("")}</article></body></html>`;
  const convert = async (
    urls: string[],
    fetchImage: FetchImage,
    imageTimeMs = 30_000,
    concurrency = 2,
  ) => {
    const t = Date.now();
    const r = await convertHtml({
      html: page(urls),
      url: "https://news.example/a-story",
      now: NOW,
      fetchImage,
      limits: { concurrency, imageTimeMs },
    });
    if (!r.epub) throw new Error(`no epub: ${r.gaveUp?.message}`);
    return { r, ms: Date.now() - t, text: article(r.epub) };
  };

  it.concurrent("keeps every picture in its place, the same book as from a good server", async () => {
    const [a, b] = site;
    const urls = [
      `${a}/busy/1`,
      `${b}/fine/2`,
      `${a}/fine/3`,
      `${b}/says/4`,
      `${b}/drop/5`,
      `${a}/fine/6`,
    ];
    const { r } = await convert(urls, nodeImageFetcher());
    const good = await convert(urls, async (u) => png(new URL(u).pathname));
    expect(r.report.images.map((i) => i.status)).toEqual(urls.map(() => "kept"));
    expect(r.report.imagesNotFetched).toBeUndefined();
    expect(Buffer.from(r.epub).equals(Buffer.from(good.r.epub))).toBe(true);
  });

  it.concurrent("ends at the time limit, keeps what came, links the rest and counts them", async () => {
    const [a, b] = site;
    const urls = [`${a}/hang/1`, `${b}/fine/7`, `${a}/hang/2`, `${b}/gone/3`, `${b}/fine/8`];
    const { r, ms, text } = await convert(urls, nodeImageFetcher(), 3_000, 3);
    expect(ms).toBeLessThan(9_000);
    expect(r.report.images.map((i) => i.status)).toEqual([
      "dropped",
      "kept",
      "dropped",
      "dropped",
      "kept",
    ]);
    expect(r.report.imagesNotFetched).toEqual({ busy: 0, timeLimit: 2, gone: 1, failed: 0 });
    expect(r.report.warnings).toContain(
      "3 pictures could not be fetched: 2 the time limit of 3 s cut off, 1 the site does not have or refuses",
    );
    expect(text).toContain(`<a href="${a}/hang/2">[Image: Picture 2]</a>`);
    expect(asked.filter((p) => p === "/gone/3")).toHaveLength(1);
  });
});
