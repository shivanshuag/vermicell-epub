// Web Worker entry. Import it from a worker file of your own (it serves requests on import):
//
//   // convert.worker.ts
//   import "@vermicell/pdf-to-epub/worker";
//   // main thread
//   const worker = new Worker(new URL("./convert.worker.ts", import.meta.url), { type: "module" });
//
// and talk to it with `convertInWorker` from `pdf-to-epub/client`. Bytes travel as transferred
// ArrayBuffers both ways, so a large PDF is never copied.
//
// Every message we send carries `source: "pdf-to-epub"`. pdf.js's parser, which runs in this
// same thread, announces itself on the worker's port too; those messages lack the tag and the
// client ignores them.

import { type PdfjsOptions, pdfjsExtractor } from "./extract/pdfjs.ts";
import { convertPdf } from "./index.ts";
import type { GiveUp, MetadataInput, ProgressEvent, Report } from "./types.ts";

export const SOURCE = "pdf-to-epub";

export type WorkerRequest =
  | {
      source: typeof SOURCE;
      type: "convert";
      id: string;
      bytes: ArrayBuffer;
      metadata?: MetadataInput;
      pdfjs?: PdfjsOptions;
      /** W-1611: display equations as MathML where read surely (`ConvertOptions.mathml`). */
      mathml?: boolean;
    }
  | { source: typeof SOURCE; type: "cancel"; id: string };

export type WorkerResponse =
  | { source: typeof SOURCE; type: "progress"; id: string; event: ProgressEvent }
  | { source: typeof SOURCE; type: "done"; id: string; epub: ArrayBuffer; report: Report }
  | { source: typeof SOURCE; type: "gave-up"; id: string; gaveUp: GiveUp; report: Report }
  | { source: typeof SOURCE; type: "cancelled"; id: string }
  | { source: typeof SOURCE; type: "error"; id: string; message: string };

/** The parts of a worker's global scope we use; a fake one is enough in tests. */
export interface WorkerScope {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
}

/** Answers convert and cancel requests on `scope`. */
export function serveConverter(scope: WorkerScope): void {
  const running = new Map<string, AbortController>();
  const post = (message: WorkerResponse, transfer: Transferable[] = []) =>
    scope.postMessage(message, transfer);

  scope.addEventListener("message", async (event) => {
    const msg = event.data as WorkerRequest | undefined;
    if (!msg || msg.source !== SOURCE) return;
    if (msg.type === "cancel") {
      running.get(msg.id)?.abort();
      return;
    }
    const controller = new AbortController();
    running.set(msg.id, controller);
    try {
      const result = await convertPdf(new Uint8Array(msg.bytes), {
        metadata: msg.metadata,
        extractor: pdfjsExtractor(msg.mathml ? { ...msg.pdfjs, mathGlyphs: true } : msg.pdfjs),
        ...(msg.mathml ? { mathml: true } : {}),
        signal: controller.signal,
        onProgress: (e) => post({ source: SOURCE, type: "progress", id: msg.id, event: e }),
      });
      if (result.gaveUp) {
        post({
          source: SOURCE,
          type: "gave-up",
          id: msg.id,
          gaveUp: result.gaveUp,
          report: result.report,
        });
      } else {
        const buffer = toTransferable(result.epub);
        post({ source: SOURCE, type: "done", id: msg.id, epub: buffer, report: result.report }, [
          buffer,
        ]);
      }
    } catch (err) {
      if (controller.signal.aborted) post({ source: SOURCE, type: "cancelled", id: msg.id });
      else
        post({
          source: SOURCE,
          type: "error",
          id: msg.id,
          message: String((err as Error)?.message ?? err),
        });
    } finally {
      running.delete(msg.id);
    }
  });
}

function toTransferable(bytes: Uint8Array): ArrayBuffer {
  if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength) {
    return bytes.buffer as ArrayBuffer;
  }
  return bytes.slice().buffer as ArrayBuffer;
}

declare const WorkerGlobalScope: { new (): unknown } | undefined;

if (typeof WorkerGlobalScope !== "undefined" && globalThis instanceof WorkerGlobalScope) {
  serveConverter(globalThis as unknown as WorkerScope);
}
