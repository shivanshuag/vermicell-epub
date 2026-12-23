import { expect, it } from "vitest";
import { STYLESHEET } from "../src/index.ts";

it("breaks a word longer than the line (W-1820)", () => {
  expect(STYLESHEET).toContain("body { overflow-wrap: anywhere; }");
});
