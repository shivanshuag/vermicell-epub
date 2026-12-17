import { describe, expect, it } from "vitest";
import { parseHtml } from "../src/dom.ts";
import { type ConvertResult, convertHtml } from "../src/index.ts";
import { collectCandidates, resolveMetadata } from "../src/metadata.ts";

// W-1302: a page with no title anywhere is named by a short bold opening line, else its site.

const NOW = new Date("2026-03-05T00:00:00Z");
const prose = (n: number) =>
  Array.from(
    { length: n },
    (_, i) =>
      `<p>Paragraph ${i + 1}: the river ran high after the rain and the town kept to the hills, waiting for the water to fall back before anyone tried the old bridge again.</p>`,
  ).join("\n");
const page = (head: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8">${head}</head><body>${body}</body></html>`;

async function titleOf(html: string, url = "https://www.notices.example.org/notice") {
  const res = (await convertHtml({ html, url, now: NOW })) as ConvertResult & {
    report: { metadata?: { title: string } };
  };
  if ("gaveUp" in res && res.gaveUp) throw new Error(`gave up: ${res.gaveUp.message}`);
  return res.report.metadata?.title;
}

async function metaTitle(html: string, url = "https://www.notices.example.org/notice") {
  const doc = await parseHtml(html);
  return resolveMetadata(collectCandidates(doc, url), url, {}).metadata.title;
}

describe("a page with no title (W-1302)", () => {
  it("is named by a short bold line that opens the page on its own", async () => {
    const html = page("", `<p><strong>The bridge is closed.</strong></p>\n${prose(6)}`);
    expect(await titleOf(html)).toBe("The bridge is closed");
  });

  it("takes <b> as well, and keeps a question mark", async () => {
    const html = page("", `<div><b>Where did the ferry go?</b></div>\n${prose(6)}`);
    expect(await metaTitle(html)).toBe("Where did the ferry go?");
  });

  it("is named by the site's host, without www, when nothing else names it", async () => {
    const html = page("", prose(6));
    expect(await titleOf(html)).toBe("notices.example.org");
  });

  it("is named by the site's name from metadata before its host", async () => {
    const html = page('<meta property="og:site_name" content="River Notices">', prose(6));
    expect(await metaTitle(html)).toBe("River Notices");
  });

  it("keeps a real title over a bold opener", async () => {
    const html = page(
      "<title>Floods on the lower river</title>",
      `<p><strong>The bridge is closed.</strong></p>\n${prose(6)}`,
    );
    expect(await titleOf(html)).toBe("Floods on the lower river");
    const og = page(
      '<meta property="og:title" content="Floods on the lower river">',
      `<p><strong>The bridge is closed.</strong></p>\n${prose(6)}`,
    );
    expect(await metaTitle(og)).toBe("Floods on the lower river");
  });

  it("does not take a bold opener that is too long, or more than one sentence", async () => {
    const long = page(
      "",
      `<p><strong>The bridge over the lower river is closed to all traffic until the water falls back below the old flood mark</strong></p>\n${prose(6)}`,
    );
    expect(await metaTitle(long)).toBe("notices.example.org");
    const two = page(
      "",
      `<p><strong>The bridge is closed. Take the ferry.</strong></p>\n${prose(6)}`,
    );
    expect(await metaTitle(two)).toBe("notices.example.org");
  });

  it("does not take a line only partly bold, a byline, a date or a notice", async () => {
    for (const opener of [
      "<p><strong>The bridge</strong> is closed until spring.</p>",
      "<p><strong>By Jane Doe</strong></p>",
      "<p><strong>March 4, 2026</strong></p>",
      "<p><strong>Advertisement</strong></p>",
      "<p><strong>We use cookies on this site</strong></p>",
      "<p><strong>Update from the council:</strong></p>",
    ])
      expect(await metaTitle(page("", `${opener}\n${prose(6)}`))).toBe("notices.example.org");
  });

  it("looks past the page's navigation and cookie banner for its first text", async () => {
    const html = page(
      "",
      `<nav><a href="/">Home</a></nav><div class="cookie-banner"><b>Cookies help us</b></div><p><strong>The bridge is closed</strong></p>\n${prose(6)}`,
    );
    expect(await metaTitle(html)).toBe("The bridge is closed");
  });
});
