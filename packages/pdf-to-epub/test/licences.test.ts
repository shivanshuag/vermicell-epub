import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { allowed, BUNDLED, checkLicences } from "../scripts/check-licences.mts";

describe("dependency licences", () => {
  it("are all MIT, Apache-2.0, BSD or ISC", () => {
    const entries = checkLicences(fileURLToPath(new URL("..", import.meta.url)));
    expect(entries.map((e) => e.name)).toEqual(expect.arrayContaining(["fflate", "pdfjs-dist"]));
    expect(entries.filter((e) => !e.ok)).toEqual([]);
  });

  it("knows LiteParse compiles in MPL-2.0 code, so it is never a dependency", () => {
    expect(BUNDLED["@llamaindex/liteparse-wasm"]).toMatch(/MPL-2.0/);
    const names = checkLicences(fileURLToPath(new URL("..", import.meta.url))).map((e) => e.name);
    expect(names).not.toContain("@llamaindex/liteparse-wasm");
    expect(names).toContain("edgeparse-wasm");
  });

  it("reads SPDX expressions", () => {
    expect(allowed("MIT")).toBe(true);
    expect(allowed("(MIT OR GPL-3.0)")).toBe(true);
    expect(allowed("MIT AND GPL-3.0")).toBe(false);
    expect(allowed("GPL-3.0-only")).toBe(false);
    expect(allowed("AGPL-3.0")).toBe(false);
    expect(allowed("UNKNOWN")).toBe(false);
  });
});
