// Fails when any production dependency (direct or transitive, optional ones included when
// installed) has a licence other than MIT, Apache-2.0, BSD or ISC. This keeps every licence
// open to the project for later.
//
//   node packages/pdf-to-epub/scripts/check-licences.mts

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ALLOWED = new Set(["MIT", "Apache-2.0", "ISC", "BSD-2-Clause", "BSD-3-Clause", "0BSD"]);

/**
 * Packages whose own manifest is fine but which compile in code under another licence (a
 * WebAssembly build links Rust crates and C libraries npm never sees). Listed ones fail.
 * LiteParse 2.20 links resvg/usvg 0.44 (MPL-2.0), so it stays a dev-only trial dependency.
 */
export const BUNDLED: Record<string, string> = {
  "@llamaindex/liteparse-wasm": "MPL-2.0 (resvg and usvg 0.44 compiled into its wasm)",
};

export interface LicenceEntry {
  name: string;
  version: string;
  licence: string;
  ok: boolean;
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

/** Walks the production dependency tree of the package at `root`. */
export function checkLicences(root: string): LicenceEntry[] {
  const seen = new Map<string, LicenceEntry>();
  const visit = (dir: string, isRoot: boolean) => {
    const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Manifest;
    const key = `${manifest.name}@${manifest.version}`;
    if (!isRoot) {
      if (seen.has(key)) return;
      // A package of this repository's own workspace (linked, not installed from the registry)
      // is the project's own code; its dependencies are walked like any other.
      if (!dir.includes(`${sep}node_modules${sep}`)) {
        seen.set(key, {
          name: manifest.name,
          version: manifest.version,
          licence: "workspace",
          ok: true,
        });
      } else {
        const bundled = BUNDLED[manifest.name];
        const licence = bundled ? `${licenceOf(manifest)} AND ${bundled}` : licenceOf(manifest);
        seen.set(key, {
          name: manifest.name,
          version: manifest.version,
          licence,
          ok: !bundled && allowed(licence),
        });
      }
    }
    // Optional peers (the WebAssembly extractors) count when installed: whoever uses that
    // entry point ships them.
    const deps = {
      ...manifest.dependencies,
      ...manifest.optionalDependencies,
      ...manifest.peerDependencies,
    };
    for (const name of Object.keys(deps)) {
      const found = findPackage(dir, name);
      // Optional dependencies for other platforms are simply not installed.
      if (found) visit(found, false);
      else if (manifest.dependencies?.[name])
        throw new Error(`${name} (needed by ${key}) is not installed`);
    }
  };
  visit(root, true);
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
    console.log(`${e.ok ? "ok " : "BAD"} ${e.name}@${e.version} ${e.licence}`);
  const bad = entries.filter((e) => !e.ok);
  if (bad.length) {
    console.error(
      `${bad.length} dependenc${bad.length === 1 ? "y has" : "ies have"} a licence we can't use.`,
    );
    process.exit(1);
  }
}
