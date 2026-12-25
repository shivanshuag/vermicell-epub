// The development script must never write over a PDF.

import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const script = fileURLToPath(new URL("../scripts/convert.mts", import.meta.url));
const PDF = "%PDF-1.7\nnot a whole one\n";
let dir: string;
const at = (name: string) => join(dir, name);
const run = (...names: string[]) =>
  spawnSync(
    process.execPath,
    ["--conditions=vermicell-source", script, ...names.map((n) => at(n))],
    { encoding: "utf8" },
  );

describe("scripts/convert.mts", { timeout: 60_000 }, () => {
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "convert-script-"));
    writeFileSync(at("a.pdf"), PDF);
    writeFileSync(at("b.pdf"), PDF);
    writeFileSync(at("download"), PDF);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it.each([
    ["an output named .pdf that is there", ["a.pdf", "b.pdf"]],
    ["one that is not there yet", ["a.pdf", "new.PDF"]],
    ["an output that holds a PDF under another name", ["a.pdf", "download"]],
    ["a report over a PDF", ["a.pdf", "out.epub", "b.pdf"]],
  ])("refuses %s", (_, names) => {
    const { status, stderr } = run(...names);
    expect(stderr).toContain("will not write over a PDF");
    expect(status).toBe(1);
  });

  it("refuses more arguments than it takes", () => {
    const { status, stderr } = run("a.pdf", "out.epub", "out.json", "more");
    expect(stderr).toContain("usage:");
    expect(status).toBe(1);
  });

  it("left every file as it was", () => {
    expect(readdirSync(dir).sort()).toEqual(["a.pdf", "b.pdf", "download"]);
    for (const name of readdirSync(dir)) expect(readFileSync(at(name), "utf8")).toBe(PDF);
  });

  it("still writes a report where the paths are fine", () => {
    expect(run("a.pdf", "out.epub", "out.json").stderr).not.toContain("will not write");
    expect(readdirSync(dir)).toContain("out.json");
  });
});
