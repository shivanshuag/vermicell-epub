// Pieces of an article that an earlier rule, made for another page, lost, moved or said twice.
import { describe, expect, it } from "vitest";
import { convertHtml } from "../src/index.ts";
import { article, picture } from "./helpers.ts";

const words = (n: number, w = "harbour") =>
  Array.from({ length: n }, (_, i) => `${w}${i % 7}`).join(" ");
const convert = async (html: string) => {
  const r = await convertHtml({
    html,
    url: "https://news.example/2026/a-quiet-harbour",
    now: new Date("2026-12-01T12:00:00Z"),
    fetchImage: async (u) => (u.includes("/e") ? picture(80, 24) : picture(400, 300)),
  });
  return article(r.epub as Uint8Array);
};
const para = (i: number) => `<p>Paragraph ${i}: ${words(45)}, as we always do, and then.</p>`;
const paras = (from: number, n: number) =>
  Array.from({ length: n }, (_, i) => para(from + i)).join("");
const page = (inner: string) =>
  `<html><head><title>A quiet harbour | The Example News</title></head><body><main><article><h1>A quiet harbour</h1>${inner}</article></main></body></html>`;
const plain = (x: string) => x.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");

describe("pieces that a rule for another page took", () => {
  it("keeps a number whose unit is written for the eye and for the ear", async () => {
    const x = await convert(
      page(
        `${paras(1, 4)}<div><span>Cooking time: </span><span class="time"><span>15<span class="sr-only"> minutes</span></span> <span aria-hidden="true">min</span></span></div>${paras(5, 2)}`,
      ),
    );
    expect(plain(x)).toContain("Cooking time: 15 min");
  });

  it("keeps a sign in an element of its own between two numbers near the top", async () => {
    const x = await convert(
      page(`<p>The pier (89<span>–</span>90 metres) is closed.</p>${paras(1, 5)}`),
    );
    expect(plain(x)).toContain("(89–90 metres)");
  });

  it("keeps a heading named by its own word over a short sentence", async () => {
    const x = await convert(
      page(
        `${paras(1, 5)}<h2 id="community">Community</h2><p>We welcome questions, ideas and help from everyone who sails here.</p><ul><li><a href="/a">Ask</a></li><li><a href="/b">Read the guide</a></li></ul>`,
      ),
    );
    expect(x).toMatch(/<h2[^>]*>Community<\/h2>/);
  });
});
