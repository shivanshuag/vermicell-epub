// W-111 conversion report: the parts each stage measured, put together as plain JSON. It holds
// no book text beyond titles and short labels. Warnings are `code: message` strings from the
// stages, parsed into `{ code, page?, message }`, in page order, capped at REPORT_MAX_WARNINGS.

import { REPORT_MAX_WARNINGS } from "../constants.ts";
import type { GiveUp, MetadataSource } from "../types.ts";
import type { IsbnCandidate } from "./s16-isbn.ts";
import type { LanguageResult } from "./s16-language.ts";
import type { QualityResult } from "./s17-quality.ts";
import type { AssembleCounts } from "./s18-assemble.ts";

export interface ReportWarning {
  code: string;
  page?: number;
  message: string;
}

export interface SkippedPage {
  pageIndex: number;
  label?: string;
  reason: "cover" | "blank" | "contents-dropped" | "furniture-only" | "image-furniture";
}

export interface ConversionDetails {
  outcome: { result: "ok" } | { result: GiveUp["code"]; rule?: string; message: string };
  versions: { converter: string; extractor: string };
  timings: { totalMs: number; stages: Record<string, number>; peakMemoryBytes?: number };
  pages: {
    total: number;
    text: number;
    imageOnly: number;
    blank: number;
    scanned: number;
    skipped: SkippedPage[];
    /** W-450 (WP-V): pages kept as pictures of the page, and the rule that took their text. */
    pictured?: Array<{ pageIndex: number; rule: string }>;
  };
  sources: {
    mode: "tagged" | "untagged";
    outline: "used" | "unusable" | "none";
    headingLevels: string;
  };
  metadata: {
    fields: Record<string, { value: unknown; source: MetadataSource }>;
    isbnCandidates: IsbnCandidate[];
    language?: LanguageResult;
  };
  counts: AssembleCounts & {
    footnotesLinked: number;
    footnotesUnlinked: number;
    tablesAsImages: number;
    tablesAsRows: number;
    links: { internal: number; external: number; dropped: number };
    contentsPage: "linked" | "dropped" | "none";
  } & Record<string, unknown>;
  quality?: {
    retention: number;
    brokenJoinFraction: number;
    medianParagraphWords: number;
    garbleFraction?: number;
    lowStructure: boolean;
  };
  warnings: ReportWarning[];
  warningsOmitted: number;
}

const PAGE = /\bpages? (\d+)\b/i;

/** "code: message" (as the stages write them) → a structured warning. */
export function parseWarning(text: string): ReportWarning {
  const m = /^([a-z][a-z0-9-]*):\s*(.*)$/s.exec(text);
  const code = m?.[1] ?? "warning";
  const message = m?.[2] ?? text;
  const page = PAGE.exec(message)?.[1];
  return page ? { code, page: Number(page), message } : { code, message };
}

/** W-111: page order (warnings without a page last, in their original order), capped. */
export function reportWarnings(warnings: string[]): { warnings: ReportWarning[]; omitted: number } {
  const parsed = warnings.map(parseWarning).map((w, i) => ({ w, i }));
  parsed.sort(
    (a, b) =>
      (a.w.page ?? Number.POSITIVE_INFINITY) - (b.w.page ?? Number.POSITIVE_INFINITY) || a.i - b.i,
  );
  const all = parsed.map((p) => p.w);
  return {
    warnings: all.slice(0, REPORT_MAX_WARNINGS),
    omitted: Math.max(0, all.length - REPORT_MAX_WARNINGS),
  };
}

export interface ReportParts {
  giveUp?: GiveUp;
  converter: string;
  extractor: string;
  timings: Record<string, number>;
  peakMemoryBytes?: number;
  pages: ConversionDetails["pages"];
  sources: ConversionDetails["sources"];
  metadata: ConversionDetails["metadata"]["fields"];
  isbnCandidates?: IsbnCandidate[];
  language?: LanguageResult;
  counts: ConversionDetails["counts"];
  quality?: QualityResult;
  garbleFraction?: number;
  warnings: string[];
}

export function conversionDetails(parts: ReportParts): ConversionDetails {
  const { warnings, omitted } = reportWarnings(parts.warnings);
  const totalMs = Object.values(parts.timings).reduce((a, b) => a + b, 0);
  return {
    outcome: parts.giveUp
      ? { result: parts.giveUp.code, rule: parts.giveUp.rule, message: parts.giveUp.message }
      : { result: "ok" },
    versions: { converter: parts.converter, extractor: parts.extractor },
    timings: { totalMs, stages: parts.timings, peakMemoryBytes: parts.peakMemoryBytes },
    pages: parts.pages,
    sources: parts.sources,
    metadata: {
      fields: parts.metadata,
      isbnCandidates: parts.isbnCandidates ?? [],
      language: parts.language,
    },
    counts: parts.counts,
    quality: parts.quality
      ? {
          retention: parts.quality.retention.retention,
          brokenJoinFraction: parts.quality.joins.brokenFraction,
          medianParagraphWords: parts.quality.joins.medianWords,
          garbleFraction: parts.garbleFraction,
          lowStructure: parts.quality.lowStructure,
        }
      : undefined,
    warnings,
    warningsOmitted: omitted,
  };
}
