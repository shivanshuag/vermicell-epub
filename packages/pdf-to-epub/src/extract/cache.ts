// W-1256 (new in WP-CM): drawings and pictures asked for twice are made once. A page's figures
// can ask for the same region at the same scale several times (images stacked in one box), and
// the W-450 second pass asks again for every drawing and picture of the pages it does not keep
// as pictures. Answers are kept, as copies, in one store for drawings and pictures, under the
// conversion's `cacheBytes` less the PNGs' share (W-1257); when it is full, the answers that
// took longest to make for their size are the ones kept, so a costly drawing is not crowded out
// by large pictures that decode quickly. A drawing asked for as pixels (`raw`) is kept and handed
// out as a copy, so a caller that writes into it (a mask) never changes what the next one gets.
// W-1292 (new in WP-DB): pictures and encoded drawings are kept and handed out as they are, with
// no copy: nothing writes into them, and a page-sized picture (70 MB of pixels at 4961 × 3508)
// copied on the way in and again on each ask doubled what keeping it cost. The answers are the
// extractor's own, so the book is the same, byte for byte, whatever is kept; only the time
// changes.

import { CACHE_PNGS_SHARE } from "../constants.ts";
import type { ExtractorSession, ImageBytes, RenderOptions } from "../types.ts";

/** W-1292: what is kept and what a later ask gets: a raw drawing's pixels copied (a caller may
 * write into them), anything else as it is. */
const handOut = (b: ImageBytes, writable: boolean): ImageBytes =>
  writable && b.rgba ? { ...b, rgba: { ...b.rgba, data: b.rgba.data.slice() } } : b;
const size = (b: ImageBytes) => (b.encoded?.bytes.length ?? 0) + (b.rgba?.data.length ?? 0);

interface Entry {
  value: ImageBytes;
  bytes: number;
  /** Milliseconds it took to make, per byte: what keeping it saves for what it holds. */
  worth: number;
}

/** Answers kept under one byte cap. When the cap is reached, an answer that saves less time for
 * its bytes than the new one makes room for it. */
class Kept {
  private readonly kept = new Map<string, Entry>();
  private bytes = 0;
  private readonly max: number;
  private readonly now: () => number;
  constructor(max: number, now: () => number) {
    this.max = max;
    this.now = now;
  }

  /** `writable`: the caller may write into the pixels it gets (W-1292). */
  async ask(key: string, make: () => Promise<ImageBytes | undefined>, writable = false) {
    if (this.max <= 0) return make();
    const hit = this.kept.get(key);
    if (hit) return handOut(hit.value, writable);
    const started = this.now();
    const made = await make();
    const bytes = made ? size(made) : 0;
    if (made && bytes > 0 && bytes <= this.max) {
      const worth = (this.now() - started) / bytes;
      if (this.makeRoom(bytes, worth)) {
        this.kept.set(key, { value: handOut(made, writable), bytes, worth });
        this.bytes += bytes;
      }
    }
    return made;
  }

  /** Frees `bytes` by dropping answers worth less than `worth`, the least first; false (and
   * nothing dropped) when that is not enough. */
  private makeRoom(bytes: number, worth: number): boolean {
    let need = this.bytes + bytes - this.max;
    if (need <= 0) return true;
    const cheaper = [...this.kept].filter(([, e]) => e.worth < worth);
    cheaper.sort((a, b) => a[1].worth - b[1].worth);
    const drop: string[] = [];
    for (const [key, e] of cheaper) {
      if (need <= 0) break;
      drop.push(key);
      need -= e.bytes;
    }
    if (need > 0) return false;
    for (const key of drop) {
      this.bytes -= this.kept.get(key)?.bytes ?? 0;
      this.kept.delete(key);
    }
    return true;
  }
}

export class SourceCache {
  private readonly kept: Kept;
  /** `now` is the clock that times each answer (a test's own). */
  constructor(bytes: number, now: () => number = () => performance.now()) {
    this.kept = new Kept(Math.floor(bytes * (1 - CACHE_PNGS_SHARE)), now);
  }

  /** The session, with its renders and pictures answered from the cache where they can be. */
  wrap(session: ExtractorSession): ExtractorSession {
    const { render } = session;
    // A picture is known by its page and its place in the page's drawing order (ids are the
    // session's own); one not found there is asked for afresh each time.
    const streamed = new Map<number, string[]>();
    return {
      info: session.info,
      async *pages(signal, ownText) {
        for await (const page of session.pages(signal, ownText)) {
          streamed.set(
            page.index,
            page.images.map((image) => image.id),
          );
          yield page;
        }
      },
      image: (pageIndex, id) => {
        const ids = streamed.get(pageIndex);
        const place = ids ? ids.indexOf(id) : -1;
        if (!ids || place < 0) return session.image(pageIndex, id);
        return this.kept.ask(`picture ${pageIndex}|${place}|${ids.length}`, () =>
          session.image(pageIndex, id),
        );
      },
      render: render
        ? (pageIndex: number, options: RenderOptions) =>
            this.kept.ask(
              `drawing ${pageIndex}|${renderKey(options)}`,
              () => render(pageIndex, options),
              options.raw === true,
            )
        : undefined,
      jpeg: session.jpeg,
      close: () => session.close(),
    };
  }
}

function renderKey(o: RenderOptions): string {
  const b = o.box;
  return [
    o.scale,
    o.format ?? "",
    o.raw ? 1 : 0,
    o.turn ?? 0,
    b ? `${b.x},${b.y},${b.width},${b.height}` : "",
  ]
    .map(String)
    .join("|");
}
