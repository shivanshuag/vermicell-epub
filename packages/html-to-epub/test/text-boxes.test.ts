// Boxes that hold the text or its pictures and that their name or form would take away: a page-wide
// form, a column named after the sidebar beside it, a wiki's framed notes, a quote marked as an
// aside, a picture with its file's details; and bylines read whole.
import { describe, expect, it } from "vitest";
import { bareByline } from "../src/bylines.ts";
import { convertHtml } from "../src/index.ts";
import { splitByline } from "../src/metadata.ts";
import { article, picture } from "./helpers.ts";

const NOW = new Date("2026-12-01T12:00:00Z");
const words = (n: number, w = "harbour") =>
  Array.from({ length: n }, (_, i) => `${w}${i % 7}`).join(" ");
const convert = (html: string) =>
  convertHtml({
    html,
    url: "https://news.example/2026/a-quiet-harbour",
    now: NOW,
    fetchImage: async () => picture(600, 400),
  });
const page = (body: string) =>
  `<html><head><title>A quiet harbour | The Example News</title></head><body><header class="site-header"><nav><a href="/">Home</a></nav></header>${body}<footer><p>All rights reserved.</p></footer></body></html>`;
const paras = (from: number, n: number) =>
  Array.from(
    { length: n },
    (_, i) => `<p>Paragraph ${from + i}: ${words(45)}, as we always do, and then.</p>`,
  ).join("");
const text = async (html: string) => article((await convert(html)).epub as Uint8Array);
const pictures = (x: string) => (x.match(/<img /g) ?? []).length;

describe("a form round the whole page", () => {
  it("keeps the article in it, without its fields", async () => {
    const x = await text(
      page(
        `<form method="post" action="./view.aspx"><input type="hidden" name="s" value="1"/><main><article><h1>A quiet harbour</h1>${paras(1, 6)}</article></main><button>Send now</button></form>`,
      ),
    );
    expect(x).toContain("Paragraph 6:");
    expect(x).not.toContain("Send now");
  });

  it("still drops a form in the text", async () => {
    const x = await text(
      page(
        `<main><article><h1>A quiet harbour</h1>${paras(1, 6)}<form><p>Tell us your postcode: ${words(20, "field")}.</p><input name="p"/></form></article></main>`,
      ),
    );
    expect(x).toContain("Paragraph 6:");
    expect(x).not.toContain("postcode");
  });
});

describe("boxes named after a sidebar or a portal", () => {
  it("keeps the text's own column named sidebar", async () => {
    const x = await text(
      page(
        `<main><article><h1>A quiet harbour</h1><p class="lead">The lead: ${words(30, "lead")}.</p><div class="x_root x_sidebar"><div>${paras(1, 7)}</div></div></article></main>`,
      ),
    );
    expect(x).toContain("Paragraph 1:");
    expect(x).toContain("Paragraph 7:");
  });

  it("still drops a sidebar beside the text", async () => {
    const card = (i: number) =>
      `<p><a href="/s/${i}">Another story ${i} ${words(14, "card")}</a></p>`;
    const x = await text(
      page(
        `<main><article><h1>A quiet harbour</h1>${paras(1, 6)}</article><div class="page-sidebar">${[1, 2, 3, 4].map(card).join("")}<p>About us: ${words(30, "about")}.</p></div></main>`,
      ),
    );
    expect(x).toContain("Paragraph 6:");
    expect(x).not.toContain("Another story");
    expect(x).not.toContain("About us");
  });

  it("keeps a portal page's framed note, not a box that links a portal", async () => {
    const x = await text(
      page(
        `<main><h1>A quiet harbour</h1>${paras(1, 3)}<div class="portal-note"><p>Anyone can edit the chart: ${words(25, "note")}.</p><ul><li>Open the editor and ${words(20, "step")}.</li></ul></div>${paras(4, 3)}<div class="noprint portal"><a href="/wiki/Portal:Ships">Ships portal</a></div></main>`,
      ),
    );
    expect(x).toContain("Anyone can edit the chart");
    expect(x).toContain("Open the editor");
    expect(x).not.toContain("Ships portal");
  });
});

describe("a quote marked as an aside", () => {
  const forum = (quote: string) =>
    page(
      `<main><h1>A quiet harbour</h1><div class="post"><span>Loose text ${words(80)}.<br/><br/></span><div class="quote"><aside><blockquote><div>${quote}</div></blockquote></aside></div><span>More loose text ${words(80, "boat")}, ending with these very words about the tide.</span>${paras(1, 3)}</div></main>`,
    );
  it("keeps a quote of another text", async () => {
    const x = await text(forum("“It handles very well and makes sharp pictures.”"));
    expect(x).toContain("It handles very well");
    expect(x).toContain("<blockquote");
  });
  it("still drops a pull quote of the text itself", async () => {
    const x = await text(forum("ending with these very words about the tide"));
    expect((x.match(/these very words/g) ?? []).length).toBe(1);
  });
});

describe("pictures with nothing but links or numbers beside them", () => {
  it("keeps pictures that open their own file, without the file's name and size", async () => {
    const pic = (i: number) =>
      `<p></p><div class="lightbox-wrapper"><a class="lightbox" href="https://cdn.example/full/${i}.png"><img src="https://cdn.example/small/${i}.png" alt="image" width="600" height="400"/><div class="meta"><span class="filename">scope_${i}</span><span class="informations">1017×1575 109 KB</span></div></a></div>`;
    const x = await text(
      page(
        `<main><h1>A quiet harbour</h1><div class="cooked">${paras(1, 3)}${[1, 2, 3, 4].map(pic).join("")}${paras(4, 3)}</div></main>`,
      ),
    );
    expect(pictures(x)).toBe(4);
    expect(x).not.toContain("109 KB");
  });
});

describe("bylines read whole", () => {
  it("drops labels, dates and what follows the name", () => {
    const cases: [string, string][] = [
      ["By: Ada Lovelace", "Ada Lovelace"],
      ["Autorin/Autor:\n  Ada Lovelace", "Ada Lovelace"],
      ["作者：王小明", "王小明"],
      ["โดย\n   สมชาย ใจดี", "สมชาย ใจดี"],
      ["Text by Ada Lovelace", "Ada Lovelace"],
      ["Dec 22  - Ada Lovelace", "Ada Lovelace"],
      ["Ada Lovelace on November 20, 2026", "Ada Lovelace"],
      ["Ada Lovelace\n  |\n  School of Engineering", "Ada Lovelace"],
      ["Über den Autor\n Ada Lovelace\n Engineer · Writer", "Ada Lovelace"],
      ["Ada Lovelace\n 18. Dezember 2026", "Ada Lovelace"],
      ["Date of change: 24.12.2026 19:35 Date of release: 24.12.2026 19:23", ""],
      ["di Ada Lovelace", "Ada Lovelace"],
      ["12:52 Uhr", ""],
      ["19 November 2026", ""],
      ["লেখা:", ""],
    ];
    for (const [from, to] of cases) expect(bareByline(from), from).toBe(to);
  });

  it("leaves names alone", () => {
    for (const name of [
      "Ada Lovelace",
      "Diana Letizia",
      "Vonda N. McIntyre",
      "Avery May",
      "Di Wu",
      "April June",
      "powersj",
      "sadmin9",
      "@Wicho",
      "최경미 기자",
      "Agencia Pública - Reporting",
    ])
      expect(bareByline(name), name).toBe(name);
    expect(bareByline("Ada Lovelace\n Charles Babbage")).toBe("Ada Lovelace Charles Babbage");
    expect(splitByline("By Ada Lovelace, Bo Kim and Cy Tan").length).toBe(3);
  });
});
