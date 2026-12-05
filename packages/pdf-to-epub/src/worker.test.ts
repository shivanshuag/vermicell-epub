import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { MessageChannel, type MessagePort } from "node:worker_threads";
import { afterEach, describe, expect, it } from "vitest";
import { makePdf } from "../test/pdf.ts";
import { convertInWorker, type WorkerLike } from "./client.ts";
import type { ProgressEvent } from "./types.ts";
import { SOURCE, serveConverter, type WorkerScope } from "./worker.ts";

const pdfjsRoot = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
const pdfjs = { standardFontDataUrl: `${join(pdfjsRoot, "standard_fonts")}/` };

// The two ends of a MessageChannel stand in for the worker's scope and the Worker object:
// messages are structured-cloned and buffers really are transferred.
let ports: MessagePort[] = [];
function pair(): { scope: WorkerScope; worker: WorkerLike } {
  const { port1, port2 } = new MessageChannel();
  ports.push(port1, port2);
  port1.start();
  port2.start();
  return { scope: port1 as unknown as WorkerScope, worker: port2 as unknown as WorkerLike };
}
afterEach(() => {
  for (const p of ports) p.close();
  ports = [];
});

const book = () =>
  makePdf(
    Array.from({ length: 6 }, (_, i) => ({
      texts: [
        { text: `Page ${i + 1} begins with a sentence of ordinary prose.`, x: 50, y: 100 },
        { text: "And it carries on for another line of words here.", x: 50, y: 114 },
      ],
    })),
    { title: "Worker Book", author: "Pat Tester" },
  );

describe("worker protocol", () => {
  it("converts, reports progress, and transfers the buffers", async () => {
    const { scope, worker } = pair();
    serveConverter(scope);
    const bytes = await book();
    const events: ProgressEvent[] = [];
    const result = await convertInWorker(worker, bytes, {
      pdfjs,
      onProgress: (e) => events.push(e),
    });
    expect(bytes.byteLength).toBe(0); // detached: it was transferred, not copied
    expect(result.gaveUp).toBeUndefined();
    expect(result.epub?.byteLength).toBeGreaterThan(1000);
    expect(events.length).toBeGreaterThan(0);
    expect(result.report.pages.total).toBe(6);
  });

  it("passes give-ups through", async () => {
    const { scope, worker } = pair();
    serveConverter(scope);
    const scan = await makePdf([{ images: [{ x: 0, y: 0, width: 420, height: 595 }] }]);
    const result = await convertInWorker(worker, scan, { pdfjs });
    expect(result.gaveUp?.code).toBe("scanned");
  });

  it("cancels", async () => {
    const { scope, worker } = pair();
    serveConverter(scope);
    const controller = new AbortController();
    const done = convertInWorker(worker, await book(), {
      pdfjs,
      signal: controller.signal,
      onProgress: () => controller.abort(),
    });
    await expect(done).rejects.toMatchObject({ name: "AbortError" });
  });

  it("ignores messages that are not ours (pdf.js announces itself on the same port)", async () => {
    const { scope, worker } = pair();
    serveConverter(scope);
    scope.postMessage({ action: "ready" });
    scope.postMessage({
      source: SOURCE,
      type: "done",
      id: "someone-else",
      epub: new ArrayBuffer(1),
    });
    const result = await convertInWorker(worker, await book(), { pdfjs });
    expect(result.epub).toBeDefined();
  });
});
