// Vitest knows each test file by a 32-bit hash of its path. Two files with the same hash are
// reported as one: the other's results are lost, failures included, and the run still says that
// everything passed. No two test files of a package may therefore share that hash.

import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const packages = fileURLToPath(new URL("../../", import.meta.url));

/** Vitest's own hash of a path. */
function pathHash(path: string): number {
  let hash = 0;
  for (let i = 0; i < path.length; i++) hash = (hash * 31 + path.charCodeAt(i)) | 0;
  return hash;
}

function sameHash(paths: readonly string[]): string[][] {
  const byHash = new Map<number, string[]>();
  for (const path of paths)
    byHash.set(pathHash(path), [...(byHash.get(pathHash(path)) ?? []), path]);
  return [...byHash.values()].filter((group) => group.length > 1);
}

function testFiles(name: string): string[] {
  return ["src", "test"].flatMap((folder) => {
    try {
      return readdirSync(`${packages}${name}/${folder}`, { recursive: true, encoding: "utf8" })
        .filter((path) => path.endsWith(".test.ts"))
        .map((path) => `${folder}/${path.replaceAll("\\", "/")}`);
    } catch {
      return [];
    }
  });
}

describe("names of the test files", () => {
  it("finds two names that Vitest would take for one", () => {
    expect(sameHash(["src/fq.test.ts", "src/h3.test.ts", "src/h4.test.ts"])).toEqual([
      ["src/fq.test.ts", "src/h3.test.ts"],
    ]);
  });

  it.each(["pdf-to-epub", "html-to-epub", "epub-narrow"])("are told apart in %s", (name) => {
    const files = testFiles(name);
    expect(files.length).toBeGreaterThan(0);
    expect(sameHash(files)).toEqual([]);
  });
});
