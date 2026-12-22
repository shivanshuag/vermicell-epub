import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { readEpub } from "./score-papers.mts";

const { strToU8, zipSync } = createRequire(
  new URL("../../../packages/pdf-to-epub/package.json", import.meta.url),
)("fflate") as typeof import("fflate");

test("a declaration before an image cannot add a bibliography entry", () => {
  const files = {
    "META-INF/container.xml": '<rootfile full-path="content.opf"/>',
    "content.opf": `<package><manifest>
      <item id="chapter" href="chapter.xhtml" media-type="application/xhtml+xml"/>
      <item id="picture" href="picture.xhtml" media-type="application/xhtml+xml"/>
      </manifest><spine><itemref idref="chapter"/><itemref idref="picture" linear="no"/></spine></package>`,
    "chapter.xhtml":
      "<html><body><h2>References</h2><p>One entry with an author.</p></body></html>",
    "picture.xhtml": `<?xml version="1.0" encoding="utf-8"?>
      <!DOCTYPE html><html><head><title>Cover</title></head>
      <body><div><img src="picture.jpg" alt="Cover"/></div></body></html>`,
  };
  const zip = zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
  const { items } = readEpub(zip);
  assert.deepEqual(
    items.filter((item) => item.kind === "block").map((item) => item.text),
    ["References", "One entry with an author."],
  );
  assert.equal(items.filter((item) => item.kind === "img").length, 1);
});
