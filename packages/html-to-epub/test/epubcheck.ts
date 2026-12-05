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
}

/** EPUBCheck messages of severity FATAL, ERROR or WARNING. */
export async function epubcheck(epub: Uint8Array): Promise<EpubcheckMessage[]> {
  const dir = await mkdtemp(join(tmpdir(), "h2e-epubcheck-"));
  try {
    const file = join(dir, "book.epub");
    const report = join(dir, "report.json");
    await writeFile(file, epub);
    await promisify(execFile)(java, ["-jar", jar, file, "--json", report], {
      maxBuffer: 1 << 24,
    }).catch(() => undefined);
    const parsed = JSON.parse(await readFile(report, "utf8")) as { messages: EpubcheckMessage[] };
    return parsed.messages.filter((m) => ["FATAL", "ERROR", "WARNING"].includes(m.severity));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
