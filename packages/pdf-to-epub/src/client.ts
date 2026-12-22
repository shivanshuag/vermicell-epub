// Main-thread side of the worker protocol (see worker.ts).

import type { PdfjsOptions } from "./extract/pdfjs.ts";
import type { ConvertResult, MetadataInput, ProgressEvent } from "./types.ts";
import type { WorkerRequest, WorkerResponse } from "./worker.ts";

const SOURCE = "pdf-to-epub";

export interface WorkerLike {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
  removeEventListener(type: "message", listener: (event: MessageEvent) => void): void;
}

let nextId = 0;

/**
 * Runs `convertPdf` in `worker`. The PDF's buffer is transferred, so `bytes` is unusable
 * afterwards; pass a copy to keep it. Aborting `signal` cancels the conversion and rejects.
 */
export function convertInWorker(
  worker: WorkerLike,
  bytes: Uint8Array,
  options: {
    metadata?: MetadataInput;
    pdfjs?: PdfjsOptions;
    /** W-1611: display equations as MathML where read surely (`ConvertOptions.mathml`). */
    mathml?: boolean;
    onProgress?: (event: ProgressEvent) => void;
    signal?: AbortSignal;
  } = {},
): Promise<ConvertResult> {
  const id = `c${++nextId}`;
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(options.signal.reason);
      return;
    }
    const cleanup = () => {
      worker.removeEventListener("message", onMessage);
      options.signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      worker.postMessage({ source: SOURCE, type: "cancel", id } satisfies WorkerRequest);
    };
    const onMessage = (event: MessageEvent) => {
      const msg = event.data as WorkerResponse | undefined;
      if (!msg || msg.source !== SOURCE || msg.id !== id) return;
      switch (msg.type) {
        case "progress":
          options.onProgress?.(msg.event);
          return;
        case "done":
          cleanup();
          resolve({ epub: new Uint8Array(msg.epub), report: msg.report });
          return;
        case "gave-up":
          cleanup();
          resolve({ gaveUp: msg.gaveUp, report: msg.report });
          return;
        case "cancelled":
          cleanup();
          reject(options.signal?.reason ?? new DOMException("Cancelled", "AbortError"));
          return;
        case "error":
          cleanup();
          reject(new Error(msg.message));
          return;
      }
    };
    worker.addEventListener("message", onMessage);
    options.signal?.addEventListener("abort", onAbort, { once: true });
    const buffer =
      bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
        ? (bytes.buffer as ArrayBuffer)
        : (bytes.slice().buffer as ArrayBuffer);
    const request: WorkerRequest = {
      source: SOURCE,
      type: "convert",
      id,
      bytes: buffer,
      metadata: options.metadata,
      pdfjs: options.pdfjs,
      ...(options.mathml ? { mathml: true } : {}),
    };
    worker.postMessage(request, [buffer]);
  });
}
