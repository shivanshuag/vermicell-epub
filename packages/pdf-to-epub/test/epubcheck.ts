// Runs the official EPUBCheck when it has been downloaded to bench/.cache/epubcheck (see README).

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

export const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
const jar = join(repoRoot, "bench/.cache/epubcheck/epubcheck-5.4.0/epubcheck.jar");
const java = existsSync("/usr/lib/jvm/java-17-openjdk-amd64/bin/java")
  ? "/usr/lib/jvm/java-17-openjdk-amd64/bin/java"
  : "java";

export const hasEpubcheck = existsSync(jar);

export interface EpubcheckMessage {
  severity: string;
  ID: string;
  message: string;
  locations?: Array<{ path?: string; line?: number }>;
}

/** Messages of severity ERROR or FATAL (warnings included when `warnings` is set). */
export async function epubcheck(epub: Uint8Array, warnings = true): Promise<EpubcheckMessage[]> {
  const dir = await mkdtemp(join(tmpdir(), "epubcheck-"));
  try {
    const file = join(dir, "book.epub");
    const report = join(dir, "report.json");
    await writeFile(file, epub);
    await promisify(execFile)(java, ["-jar", jar, file, "--json", report], {
      maxBuffer: 1 << 24,
    }).catch(
      () => undefined, // a non-zero exit just means the report lists errors
    );
    const parsed = JSON.parse(await readFile(report, "utf8")) as { messages: EpubcheckMessage[] };
    const bad = new Set(warnings ? ["FATAL", "ERROR", "WARNING"] : ["FATAL", "ERROR"]);
    return parsed.messages.filter((m) => bad.has(m.severity));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
