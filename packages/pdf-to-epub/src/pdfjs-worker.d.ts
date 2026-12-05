// pdf.js ships no types for its parser module; we only import it for its side effect.
declare module "pdfjs-dist/legacy/build/pdf.worker.mjs" {
  export const WorkerMessageHandler: unknown;
}

// W-132 decodes an encoded JPEG small, for the check only, with pdf.js's own JPEG decoder.
declare module "pdfjs-dist/legacy/image_decoders/pdf.image_decoders.mjs" {
  export class JpegImage {
    width: number;
    height: number;
    numComponents: number;
    parse(data: Uint8Array): void;
    getData(options: { width: number; height: number; forceRGBA?: boolean }): Uint8ClampedArray;
  }
}
