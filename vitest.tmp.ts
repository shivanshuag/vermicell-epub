// Vitest setup for every project (each project's config lists it in setupFiles): the temporary
// folders a test file makes, itself or through the code it calls, all go through os.tmpdir().
// Point that at one fresh folder per test file and delete the folder when the file's tests are
// done, so a run leaves nothing behind in the system temp directory.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll } from "vitest";

const outer = process.env.TMPDIR;
const dir = mkdtempSync(join(tmpdir(), "vitest-"));
process.env.TMPDIR = dir;

afterAll(() => {
  if (outer === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = outer;
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
});
