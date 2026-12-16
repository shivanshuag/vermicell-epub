// Fails when any production dependency (direct or transitive, optional ones included when
// installed), or any third-party file compiled into the source, has a licence other than MIT,
// Apache-2.0, BSD or ISC (fonts in fonts/ may be SIL OFL 1.1).
//
//   node packages/html-to-epub/scripts/check-licences.mts

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ALLOWED = new Set(["MIT", "Apache-2.0", "ISC", "BSD-2-Clause", "BSD-3-Clause", "0BSD"]);

/**
 * Third-party data copied into src/ (so no manifest lists it as a dependency). Each must say
 * where it came from; the check reads the licence from that package's manifest.
 */
export const EMBEDDED: Array<{ file: string; from: string }> = [
  { file: "src/cover/font-data.ts", from: "roboto-fontface" },
  { file: "src/emoji-names.ts", from: "unicode-emoji-json" },
];

/**
 * Font files shipped as they are in fonts/, each beside its licence. Fonts may also be under
 * the SIL Open Font License, which allows bundling a font with software.
 */
export const FONTS: Array<{ file: string; name: string; version: string; licence: string }> = [
  {
    file: "fonts/Arimo-Regular.woff2",
    name: "Arimo Regular",
    version: "googlefonts-22e482e",
    licence: "OFL-1.1",
  },
  {
    file: "fonts/Arimo-Bold.woff2",
    name: "Arimo Bold",
    version: "googlefonts-22e482e",
    licence: "OFL-1.1",
  },
];
const FONT_LICENCES = new Set(["OFL-1.1"]);

export interface LicenceEntry {
  name: string;
  version: string;
  licence: string;
  ok: boolean;
  embedded?: string;
}

interface Manifest {
  name: string;
  version: string;
  license?: string | { type?: string };
  licenses?: Array<{ type?: string }>;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

/** Walks the production dependency tree of the package at `root`, plus embedded files. */
export function checkLicences(root: string): LicenceEntry[] {
  const seen = new Map<string, LicenceEntry>();
  const visit = (dir: string, isRoot: boolean) => {
    const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Manifest;
    const key = `${manifest.name}@${manifest.version}`;
    if (!isRoot) {
      if (seen.has(key)) return;
      // A package of this repository's own workspace (linked, not installed from the registry)
      // is the project's own code; its dependencies are walked like any other.
      const own = !dir.includes(`${sep}node_modules${sep}`);
      const licence = own ? "workspace" : licenceOf(manifest);
      seen.set(key, {
        name: manifest.name,
        version: manifest.version,
        licence,
        ok: own || allowed(licence),
      });
    }
    const deps = {
      ...manifest.dependencies,
      ...manifest.optionalDependencies,
      ...manifest.peerDependencies,
    };
    for (const name of Object.keys(deps)) {
      const found = findPackage(dir, name);
      if (found) visit(found, false);
      else if (manifest.dependencies?.[name])
        throw new Error(`${name} (needed by ${key}) is not installed`);
    }
  };
  visit(root, true);
  for (const e of EMBEDDED) {
    const dir = findPackage(root, e.from);
    if (!dir) throw new Error(`${e.from} (source of ${e.file}) is not installed`);
    const m = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Manifest;
    const licence = licenceOf(m);
    seen.set(`${m.name}@${m.version}#${e.file}`, {
      name: m.name,
      version: m.version,
      licence,
      ok: allowed(licence),
      embedded: e.file,
    });
  }
  for (const f of FONTS) {
    const there = existsSync(join(root, f.file)) && existsSync(join(root, "fonts/OFL.txt"));
    seen.set(`${f.name}@${f.version}#${f.file}`, {
      name: f.name,
      version: f.version,
      licence: f.licence,
      ok: there && (allowed(f.licence) || FONT_LICENCES.has(f.licence)),
      embedded: f.file,
    });
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function findPackage(from: string, name: string): string | undefined {
  let dir = from;
  for (;;) {
    const candidate = join(dir, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) return realpathSync(candidate);
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

function licenceOf(m: Manifest): string {
  if (typeof m.license === "string") return m.license;
  if (m.license?.type) return m.license.type;
  if (m.licenses?.length) return m.licenses.map((l) => l.type ?? "?").join(" OR ");
  return "UNKNOWN";
}

/** Understands simple SPDX expressions: OR needs one allowed side, AND needs both. */
export function allowed(expression: string): boolean {
  const expr = expression.trim().replace(/^\((.*)\)$/, "$1");
  if (/\s+OR\s+/i.test(expr)) return expr.split(/\s+OR\s+/i).some(allowed);
  if (/\s+AND\s+/i.test(expr)) return expr.split(/\s+AND\s+/i).every(allowed);
  return ALLOWED.has(expr);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const entries = checkLicences(root);
  for (const e of entries)
    console.log(
      `${e.ok ? "ok " : "BAD"} ${e.name}@${e.version} ${e.licence}${e.embedded ? ` (embedded in ${e.embedded})` : ""}`,
    );
  const bad = entries.filter((e) => !e.ok);
  if (bad.length) {
    console.error(
      `${bad.length} dependenc${bad.length === 1 ? "y has" : "ies have"} a licence we can't use.`,
    );
    process.exit(1);
  }
}
