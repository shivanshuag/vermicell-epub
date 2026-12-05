// The paywall give-up needs evidence that the text is cut off, not a paywall flag alone; and
// search-highlight marks are dropped, their words kept.
import { describe, expect, it } from "vitest";
import { convertHtml } from "../src/index.ts";
import { article } from "./helpers.ts";

const NOW = new Date("2026-11-19T12:00:00Z");
const words = (n: number, w = "harbour") =>
  Array.from({ length: n }, (_, i) => `${w}${i % 9}`).join(" ");
/** n paragraphs of 40 words each. */
const paras = (n: number) =>
  Array.from({ length: n }, (_, i) => `<p>Line ${i + 1} ${words(38)} end.</p>`).join("");
const ld = (o: Record<string, unknown>) =>
  `<script type="application/ld+json">${JSON.stringify({ "@type": "NewsArticle", headline: "Harbour", ...o })}</script>`;
const page = (head: string, body: string) =>
  `<html><head><title>Harbour news</title>${head}</head><body><article><h1>Harbour news</h1>${body}</article></body></html>`;
const convert = (html: string) =>
  convertHtml({ html, url: "https://news.example/harbour", now: NOW });

describe("a page flagged not free", () => {
  it("with its whole short text is an EPUB (a metered site flags every article)", async () => {
    const r = await convert(
      page(ld({ isAccessibleForFree: false, articleBody: words(240) }), paras(6)),
    );
    expect(r.gaveUp).toBeUndefined();
    expect(article(r.epub as Uint8Array)).toContain("Line 6");
  });

  it("whose closed part is missing gives up as a teaser", async () => {
    const r = await convert(
      page(
        ld({
          isAccessibleForFree: false,
          hasPart: { "@type": "WebPageElement", isAccessibleForFree: false, cssSelector: ".rest" },
        }),
        paras(4),
      ),
    );
    expect(r.gaveUp?.code).toBe("paywalled");
  });

  it("whose closed part holds the text (hidden by a script) is the whole article", async () => {
    const r = await convert(
      page(
        ld({
          isAccessibleForFree: false,
          hasPart: {
            "@type": "WebPageElement",
            isAccessibleForFree: false,
            cssSelector: ".paywall",
          },
        }),
        `<p>A short standfirst on the harbour.</p><div class="paywall">${paras(7)}</div>`,
      ),
    );
    expect(r.gaveUp).toBeUndefined();
    expect(article(r.epub as Uint8Array)).toContain("Line 7");
  });

  it("whose closed part holds less than the text around it (the teaser alone) gives up", async () => {
    const r = await convert(
      page(
        ld({
          isAccessibleForFree: false,
          hasPart: { "@type": "WebPageElement", isAccessibleForFree: false, cssSelector: ".body" },
        }),
        `${paras(3)}<div class="body">${paras(1)}</div>`,
      ),
    );
    expect(r.gaveUp?.code).toBe("paywalled");
  });

  it("whose structured data gives a much longer article gives up", async () => {
    const r = await convert(page(ld({ isAccessibleForFree: false, wordCount: 1800 }), paras(5)));
    expect(r.gaveUp?.code).toBe("paywalled");
  });

  it("whose text stops mid-sentence gives up", async () => {
    const r = await convert(
      page(ld({ isAccessibleForFree: false }), `${paras(3)}<p>And then the harbour master…</p>`),
    );
    expect(r.gaveUp?.code).toBe("paywalled");
  });

  it("with a subscription prompt where the text stops gives up", async () => {
    const r = await convert(
      page("", `${paras(4)}<p>Subscribe now to continue reading this story.</p>`),
    );
    expect(r.gaveUp?.code).toBe("paywalled");
  });
});

describe("search highlights", () => {
  it("lose their mark and keep their words", async () => {
    const hl = (w: string) => `<span class="highlighted">${w}</span>`;
    const r = await convert(
      page(
        "",
        `${paras(3)}<h2>Running the ${hl("harbour")} loop</h2><p>The ${hl("harbour")} ${words(60)} <mark data-markjs="true">tide</mark>.</p>${paras(3)}`,
      ),
    );
    const a = article(r.epub as Uint8Array);
    expect(a).toContain("Running the harbour loop</h2>");
    expect(a).toContain("<p>The harbour ");
    expect(a).toContain(" tide.</p>");
    expect(a).not.toMatch(/highlighted|<mark/);
  });
});
