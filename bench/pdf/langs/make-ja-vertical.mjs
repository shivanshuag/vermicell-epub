// Typesets 夢十夜 (body.json from gen-texts.py) VERTICALLY (writing-mode: vertical-rl, right-to-left
// columns) in headless Chromium and prints it to PDF, the way a browser- or Word-made Japanese
// PDF is made. Typst has no vertical writing, so Chromium does the layout. Pages are filled in the
// page itself: paragraphs go into fixed A5 page boxes, splitting a paragraph at a character when
// it overflows. Each page has a page number (kanji-free Arabic digits) at the foot and a
// running head in the margin; each night starts a new page.
//
//   node bench/pdf/langs/make-ja-vertical.mjs <body.json> <font.otf> <out.pdf>
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const [bodyPath, fontPath, outPath] = process.argv.slice(2);
const require = createRequire(
  `${process.env.PLAYWRIGHT_PACKAGE_DIR ?? process.cwd()}/package.json`,
);
const { chromium } = require("playwright");
const data = JSON.parse(readFileSync(bodyPath, "utf8"));
const font = readFileSync(fontPath).toString("base64");

const html = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>${data.title}</title>
<style>
@font-face { font-family: "NSJ"; src: url(data:font/otf;base64,${font}); }
@page { size: 148mm 210mm; margin: 0; }
html, body { margin: 0; padding: 0; }
body { font-family: "NSJ"; font-size: 10.5pt; }
.page { width: 148mm; height: 210mm; position: relative; overflow: hidden; break-after: page; }
.frame { position: absolute; top: 18mm; right: 16mm; width: 116mm; height: 168mm;
  writing-mode: vertical-rl; line-height: 1.75; }
.frame p { margin: 0; text-indent: 1em; text-align: justify; }
.frame h1 { font-size: 1.6em; margin: 0 0 0 2em; padding-top: 3em; }
.head { position: absolute; top: 8mm; right: 16mm; left: 16mm; font-size: 8pt; text-align: right; }
.num { position: absolute; bottom: 9mm; left: 0; right: 0; text-align: center; font-size: 8.5pt; }
.title { writing-mode: vertical-rl; position: absolute; top: 40mm; right: 60mm; font-size: 24pt; }
.author { writing-mode: vertical-rl; position: absolute; top: 90mm; right: 75mm; font-size: 13pt; }
</style></head><body></body></html>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 560, height: 794 } });
  await page.emulateMedia({ media: "print" });
  await page.setContent(html);
  await page.evaluate(async (data) => {
    await document.fonts.ready;
    const body = document.body;
    const tp = document.createElement("div");
    tp.className = "page";
    tp.innerHTML = `<div class="title"></div><div class="author"></div>`;
    tp.querySelector(".title").textContent = data.title;
    tp.querySelector(".author").textContent = data.author;
    body.append(tp);
    let n = 1;
    let chapter = "";
    let frame;
    let opening = false;
    const newPage = (isOpening) => {
      n++;
      const pg = document.createElement("div");
      pg.className = "page";
      if (!isOpening) {
        const h = document.createElement("div");
        h.className = "head";
        h.textContent = n % 2 ? chapter : data.title;
        pg.append(h);
      }
      frame = document.createElement("div");
      frame.className = "frame";
      const num = document.createElement("div");
      num.className = "num";
      num.textContent = String(n);
      pg.append(frame, num);
      body.append(pg);
    };
    // Overflow: any line box of the frame's last block lies left of (or below) the frame.
    const over = () => {
      const f = frame.getBoundingClientRect();
      const last = frame.lastElementChild;
      if (!last) return false;
      const range = document.createRange();
      range.selectNodeContents(last);
      const b = last.getBoundingClientRect();
      return (
        b.left < f.left + 4 ||
        [...range.getClientRects()].some((r) => r.left < f.left - 0.5 || r.bottom > f.bottom + 0.5)
      );
    };
    for (const b of data.blocks) {
      if (b.type === "h1") {
        chapter = b.text;
        newPage(true);
        opening = true;
        const h = document.createElement("h1");
        h.textContent = b.text;
        frame.append(h);
        continue;
      }
      let text = b.segs.map((s) => s.t ?? "").join("");
      let cont = false;
      while (text) {
        const p = document.createElement("p");
        if (cont) p.style.textIndent = "0";
        p.textContent = text;
        frame.append(p);
        if (!over()) break;
        // Largest prefix that fits.
        let lo = 0;
        let hi = text.length;
        while (lo < hi) {
          const mid = Math.ceil((lo + hi) / 2);
          p.textContent = text.slice(0, mid);
          if (over()) hi = mid - 1;
          else lo = mid;
        }
        if (lo === 0) p.remove();
        else p.textContent = text.slice(0, lo);
        text = text.slice(lo);
        cont = lo > 0;
        newPage(false);
      }
    }
    void opening;
  }, data);
  await page.pdf({ path: outPath, preferCSSPageSize: true, printBackground: false });
} finally {
  await browser.close();
}
