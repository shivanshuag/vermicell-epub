// Runs the checks on an EPUB, or converts a PDF (keeping the converter's pages for the bleed
// check and float text) and runs them on the result.

import {
  type ConvertOptions,
  type ConvertResult,
  convertPdf,
  type Inspected,
} from "../../src/index.ts";
import {
  type BleedPage,
  type CheckName,
  type Finding,
  type FloatBox,
  type Ledger,
  runChecks,
} from "./checks.ts";
import { readBook } from "./epub.ts";
import { type PdfFacts, readPdf } from "./pdf.ts";

export type Findings = Partial<Record<CheckName, Finding[]>>;

export async function checkEpub(epub: Uint8Array, pdf?: Uint8Array): Promise<Findings> {
  const facts: PdfFacts | undefined = pdf ? await readPdf(pdf) : undefined;
  return runChecks({ book: readBook(epub), pdf: facts });
}

/** WP-K: the pictures a converted book keeps of its pages (figures with a box). */
export function keptPictures(blocks: Inspected["blocks"] | undefined): FloatBox[] {
  const out: FloatBox[] = [];
  for (const b of blocks ?? [])
    if (b.kind === "figure" && b.box && b.imageId) out.push({ pageIndex: b.pageIndex, ...b.box });
  return out;
}

/** WP-K: the drop ledger from `inspect("ledger")` and the report's body size. */
export function ledgerOf(
  drops: Inspected["ledger"] | undefined,
  result: ConvertResult,
): Ledger | undefined {
  return drops ? { drops, bodySize: result.report.dropped?.bodySize } : undefined;
}

export interface ConvertedCheck {
  result: ConvertResult;
  ms: number;
  findings?: Findings;
}

/** Converts `pdf` and checks the EPUB it wrote (nothing to check when the converter gave up). */
export async function convertAndCheck(
  pdf: Uint8Array,
  options: ConvertOptions = {},
): Promise<ConvertedCheck> {
  let pages: Inspected["pages"] | undefined;
  let blocks: Inspected["blocks"] | undefined;
  let ledger: Inspected["ledger"] | undefined;
  const t0 = performance.now();
  const result = await convertPdf(pdf, {
    ...options,
    inspect: (name: keyof Inspected, value: unknown) => {
      if (name === "pages") pages = value as Inspected["pages"];
      if (name === "blocks") blocks = value as Inspected["blocks"];
      if (name === "ledger") ledger = value as Inspected["ledger"];
    },
  } as ConvertOptions);
  const ms = Math.round(performance.now() - t0);
  if (result.gaveUp || !result.epub) return { result, ms };
  const facts = await readPdf(pdf);
  const findings = runChecks({
    book: readBook(result.epub),
    pdf: facts,
    pages: pages as unknown as BleedPage[] | undefined,
    ledger: ledgerOf(ledger, result),
    pictures: keptPictures(blocks),
  });
  return { result, ms, findings };
}
