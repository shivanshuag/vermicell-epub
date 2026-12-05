// Web round A3: class words Readability scores down, layout modifiers taken for boilerplate,
// twin copies of the lead, headless author lines and closing chrome.
import { describe, expect, it } from "vitest";
import { convertHtml } from "../src/index.ts";
import { article } from "./helpers.ts";

const NOW = new Date("2026-11-19T12:00:00Z");
const words = (n: number, w = "river") =>
  Array.from({ length: n }, (_, i) => `${w}${i % 7}`).join(" ");
const convert = (html: string, url = "https://news.example/story") =>
  convertHtml({ html, url, now: NOW });
const text = (r: Awaited<ReturnType<typeof convert>>) =>
  article(r.epub as Uint8Array).replace(/<[^>]+>/g, " ");

describe("a text in blocks whose class names hold 'media' or 'meta'", () => {
  it("is found by a second look without class names", async () => {
    const intro = `<p class="hero__label">Picture of the day</p><p class="hero__subtext"><a href="/a">Discover!</a> Each day a different image is featured, with a brief explanation written by an expert, for anyone who likes to look up at the sky at night.</p>`;
    const body = `<div class="media-detail__row"><div class="media-detail__col"><p class="media-detail__description"><strong>Explanation:</strong> ${words(180, "comet")}, and so on.</p></div></div>`;
    const html = `<html><head><title>A picture</title></head><body><main><article><div class="entry-content"><div class="media-detail-hero">${intro}<h1>A picture</h1>${body}</div></div></article></main></body></html>`;
    const r = await convert(html);
    expect(r.gaveUp).toBeUndefined();
    expect(text(r)).toContain("Explanation:");
  });
});

describe("a layout box named for what sits beside it", () => {
  it("is not taken for the sidebar ('content__with-sidebar', 'beside-sidebar')", async () => {
    const ps = Array.from(
      { length: 3 },
      (_, i) => `<p>Paragraph ${i + 1} ${words(40)}, with commas, and more.</p>`,
    ).join("");
    const html = `<html><head><title>Story</title></head><body><main><div class="t-content__with-sidebar"><div class="t-content__beside-sidebar"><h1>Story</h1>${ps}</div><div class="o-sidebar"><ul><li><a href="/x">Other story one</a></li><li><a href="/y">Other story two</a></li></ul></div></div></main></body></html>`;
    const r = await convert(html);
    expect(r.gaveUp).toBeUndefined();
    expect(text(r)).toContain("Paragraph 3");
    expect(text(r)).not.toContain("Other story one");
  });
});

describe("twin copies (a phone and a desktop copy)", () => {
  const ps = Array.from({ length: 6 }, (_, i) => `<p>Paragraph ${i + 1} ${words(60)}.</p>`).join(
    "",
  );
  it("keeps one copy of the lead picture and of the standfirst", async () => {
    const lead = `<p><img src="https://news.example/lead.jpg?w=2400" alt="A headset"></p>`;
    const html = `<html><head><title>Story</title></head><body><article><section class="m"><p>A standfirst that says what the story is about.</p></section><section class="d"><p>A standfirst that says what the story is about.</p></section>${lead}<div>${lead.replace("2400", "1200")}</div>${ps}</article></body></html>`;
    const r = await convert(html);
    const a = article(r.epub as Uint8Array);
    expect(a.match(/A standfirst/g)?.length).toBe(1);
    expect(a.match(/\[Image: A headset\]|alt="A headset"/g)?.length).toBe(1);
  });
  it("keeps a paragraph the author repeats in one box", async () => {
    const same = `<p>Again and again the river runs to the sea, as it always has.</p>`;
    const html = `<html><head><title>Poem</title></head><body><article>${ps}${same}${same}</article></body></html>`;
    const r = await convert(html);
    expect(article(r.epub as Uint8Array).match(/Again and again/g)?.length).toBe(2);
  });
});

describe("closing chrome", () => {
  it("drops a follow prompt, a filing line, a © line and a headless author line", async () => {
    const ps = Array.from({ length: 6 }, (_, i) => `<p>Paragraph ${i + 1} ${words(60)}.</p>`).join(
      "",
    );
    const html = `<html><head><title>Story</title></head><body><article>${ps}<p>is a senior reporter covering technology and games, who joined in 2019.</p><p><strong>Follow topics and authors</strong> from this story to see more like this.</p><p>Posted in: Recipes, Vegetables</p><p>© RIPRODUZIONE RISERVATA</p></article></body></html>`;
    const r = await convert(html);
    const t = text(r);
    expect(t).toContain("Paragraph 6");
    for (const gone of ["senior reporter", "Follow topics", "Posted in", "RIPRODUZIONE"])
      expect(t).not.toContain(gone);
  });
  it("drops 'Reading time 1 min' and a lone 'Posted by'", async () => {
    const ps = Array.from({ length: 6 }, (_, i) => `<p>Paragraph ${i + 1} ${words(60)}.</p>`).join(
      "",
    );
    const html = `<html><head><title>Story</title></head><body><article><div>Reading time 1 min</div><p>POSTED BY</p>${ps}</article></body></html>`;
    const t = text(await convert(html));
    expect(t).not.toContain("Reading time");
    expect(t).not.toContain("POSTED BY");
  });
});

describe("a box of site extras", () => {
  it("is furniture, not the post", async () => {
    const ps = Array.from({ length: 5 }, (_, i) => `<p>Point ${i + 1} ${words(50)}.</p>`).join("");
    const html = `<html><head><title>Post</title></head><body><div id="extras-container"><p class="smaller">This site is made possible by member support.</p><p class="smaller">Thanks to our host for the servers.</p></div><article>${ps}</article></body></html>`;
    expect(text(await convert(html))).not.toContain("member support");
  });
});

describe("the title card", () => {
  const body = Array.from({ length: 6 }, (_, i) => `<p>Paragraph ${i + 1} ${words(60)}.</p>`).join(
    "",
  );
  it("is left out when its font cannot draw the title (the reader's font shows it)", async () => {
    const html = `<html lang="ja"><head><title>十一月十一日の記念日</title></head><body><article><h1>十一月十一日の記念日</h1>${body}</article></body></html>`;
    const r = await convert(html);
    expect(r.gaveUp).toBeUndefined();
    expect(r.report.cover).toBe("none");
  });
  it("is made for a title in Latin, Greek or Cyrillic letters", async () => {
    const html = `<html><head><title>Λαχάρ and Москва</title></head><body><article><h1>Λαχάρ and Москва</h1>${body}</article></body></html>`;
    expect((await convert(html)).report.cover).toBe("title-card");
  });
});
