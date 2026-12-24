import { expect, it } from "vitest";
import { parseHtml, startsBefore } from "../src/dom.ts";

// Fails with a compareDocumentPosition that compares nesting depth (W-1924).
it("tells which of two elements starts first, whatever their depth", async () => {
  const doc = await parseHtml(
    "<div><p>a<b>b</b></p><ul><li><p><i>c</i></p></li><li>d</li></ul></div><p>e</p><section><h2>f</h2></section>",
  );
  const els = [...doc.querySelectorAll("*")];
  expect(els.length).toBeGreaterThan(10);
  for (const [i, a] of els.entries())
    for (const [j, b] of els.entries()) expect(startsBefore(a, b), `${i} ${j}`).toBe(i < j);
  expect(startsBefore(doc.createElement("p"), els[0] as Element)).toBe(false);
});
