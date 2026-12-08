import { strFromU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { convertDocument, splitDocuments } from "../src/document.ts";
import { prepareImage } from "../src/images/process.ts";
import { opf, picture, unzip } from "./helpers.ts";

/** The book's text files, in order, joined. */
function text(epub: Uint8Array): string {
  const files = unzip(epub);
  return Object.keys(files)
    .filter((n) => /text-\d+\.xhtml$/.test(n))
    .sort()
    .map((n) => strFromU8(files[n] as Uint8Array))
    .join("\n");
}

const NOW = new Date(Date.UTC(2000, 0, 1));

describe("convertDocument", () => {
  it("writes the whole document under a title block, with a title card cover", async () => {
    const { epub, cover, report } = await convertDocument({
      html: "<h1>Plain Title</h1><h2>First</h2><p>One two three.</p><h2>Second</h2><p>Four five.</p>",
      title: "Plain Title",
      authors: ["Ada Moor", "Ben Lake"],
      language: "en",
      now: NOW,
    });
    const body = text(epub);
    expect(body).toContain('<h1 id="title">Plain Title</h1>');
    expect(body).toContain("By Ada Moor and Ben Lake");
    // The heading that repeats the title is dropped; the others are kept.
    expect(body.match(/>Plain Title<\/h/g)).toHaveLength(1);
    expect(body).toContain(">First</h2>");
    expect(cover?.mediaType).toBe("image/png");
    expect(report).toMatchObject({ headings: 2, paragraphs: 2, documents: 1 });
    expect(opf(epub)).toContain("<dc:creator");
  });

  it("puts a subtitle under the title, inside the title block", async () => {
    const { epub } = await convertDocument({
      html: "<p>Text.</p>",
      title: "Main",
      subtitle: "A shorter line",
      authors: ["Ada Moor"],
      now: NOW,
    });
    expect(text(epub)).toContain(
      '<h1 id="title">Main</h1>\n<p class="subtitle">A shorter line</p>\n<p class="byline">By Ada Moor</p>\n</header>',
    );
  });

  it("is the same bytes for the same input", async () => {
    const opts = { html: "<p>Same words.</p>", title: "Same", now: NOW, identifierSeed: "s" };
    const a = await convertDocument(opts);
    const b = await convertDocument(opts);
    expect(Buffer.from(a.epub).equals(Buffer.from(b.epub))).toBe(true);
  });

  it("keeps the caller's pictures and data: pictures, and says the others in words", async () => {
    const jpeg = picture(400, 300);
    const png = picture(200, 150, "png");
    const dataUri = `data:image/png;base64,${Buffer.from(png).toString("base64")}`;
    const { epub, report } = await convertDocument({
      html: `<p>Text.</p><p><img src="file-pic:1" alt="A boat"/></p><p><img src="${dataUri}" alt="A map"/></p><p><img src="https://example.org/x.jpg" alt="A hill"/></p>`,
      title: "Pictures",
      images: new Map([["file-pic:1", jpeg]]),
      now: NOW,
    });
    expect(report.imagesKept).toBe(2);
    const body = text(epub);
    expect(body).toContain('alt="A boat"');
    expect(body).toContain('alt="A map"');
    expect(body).toContain("[Image: A hill]");
    expect(body).not.toContain("example.org");
  });

  it("keeps lines as written where the caller marks them", async () => {
    const { epub } = await convertDocument({
      html: "<p data-h2e-lines>The rain is soft,<br/>the hill is long.</p>",
      title: "Lines",
      now: NOW,
    });
    expect(text(epub)).toContain('<p class="lines">The rain is soft,<br/>the hill is long.</p>');
  });

  it("sets a right-to-left language's direction", async () => {
    const { epub } = await convertDocument({
      html: "<p>نص قصير.</p>",
      title: "عنوان",
      language: "ar",
      now: NOW,
    });
    expect(opf(epub)).toMatch(/page-progression-direction="rtl"|dir="rtl"/);
  });
});

describe("splitDocuments", () => {
  it("keeps a short document in one file", () => {
    const docs = splitDocuments(
      '<header class="title-block"><h1 id="title">T</h1></header><h2 id="a">A</h2><p>x</p><h2 id="b">B</h2><p>y</p>',
      "T",
    );
    expect(docs).toHaveLength(1);
  });

  it("splits a long document at its chapters and points links at the right file", () => {
    const para = `<p>${"word ".repeat(6000)}</p>`;
    const xhtml = `<header class="title-block"><h1 id="title">T</h1></header><p><a href="#b">to B</a></p><h2 id="a">A</h2>${para}<h2 id="b">B</h2>${para}`;
    const docs = splitDocuments(xhtml, "T");
    expect(docs.map((d) => d.title)).toEqual(["T", "A", "B"]);
    expect(docs[0]?.body).toContain('href="text-003.xhtml#b"');
    expect(docs[0]?.body).toContain('id="title"');
  });

  it("splits a long run without headings at block boundaries", () => {
    const para = `<p>${"word ".repeat(1000)}</p>`;
    const docs = splitDocuments(para.repeat(60), "T");
    expect(docs.length).toBeGreaterThan(2);
    for (const d of docs) expect(d.body.startsWith("<p>")).toBe(true);
  });
});

describe("prepareImage", () => {
  it("leaves out a picture too large to decode", () => {
    const head = picture(40, 40, "png");
    const huge = new Uint8Array(head);
    const view = new DataView(huge.buffer);
    view.setUint32(16, 20_000);
    view.setUint32(20, 20_000);
    expect(prepareImage(huge, 1600)).toMatchObject({ ok: false, reason: "too many pixels" });
  });
});
