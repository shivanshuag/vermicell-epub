// EPUBCheck for the scorers (score.mts, papers/score-papers.mts, langs/score-langs.mts), with
// its messages cached by the EPUB's bytes: EPUBCheck's verdict depends only on the file, the jar
// and the flags, and each Java start costs seconds. The baseline EPUBs never change, and ours
// come out byte-identical when the converter has not changed, so most checks are cache hits.
// Cache: bench/.cache/epubcheck-results/<sha256>.json (delete it to re-check everything).

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const jar = join(root, "bench/.cache/epubcheck/epubcheck-5.4.0/epubcheck.jar");
const store = join(root, "bench/.cache/epubcheck-results");

export interface Message {
  severity: string;
  ID: string;
  message: string;
}

/** EPUBCheck's messages for `file`, run with `flags` (e.g. ["-q"]) or read from the cache. */
export function epubcheckMessages(file: string, flags: string[] = []): Message[] {
  const key = createHash("sha256")
    .update(`${jar}\0${flags.join(" ")}\0`)
    .update(readFileSync(file))
    .digest("hex");
  const hit = join(store, `${key}.json`);
  if (existsSync(hit)) return JSON.parse(readFileSync(hit, "utf8")) as Message[];
  const java = existsSync("/usr/lib/jvm/java-17-openjdk-amd64/bin/java")
    ? "/usr/lib/jvm/java-17-openjdk-amd64/bin/java"
    : "java";
  const dir = mkdtempSync(join(tmpdir(), "epubcheck-"));
  try {
    const out = join(dir, "r.json");
    try {
      execFileSync(java, ["-jar", jar, ...flags, file, "--json", out], { stdio: "ignore" });
    } catch {
      // errors give a non-zero exit
    }
    const r = JSON.parse(readFileSync(out, "utf8")) as { messages: Message[] };
    const messages = r.messages.map(({ severity, ID, message }) => ({ severity, ID, message }));
    mkdirSync(store, { recursive: true });
    const part = join(store, `${key}.${process.pid}.part`);
    writeFileSync(part, JSON.stringify(messages));
    renameSync(part, hit); // whole or not at all, for scorers running side by side
    return messages;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
