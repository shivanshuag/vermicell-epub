// zh-wikisource: Wikisource's own EPUB export (ws-export) of three Lu Xun stories, printed to an
// A5 PDF by headless Chromium, i.e. close to what ws-export's "PDF" button
// makes. Done locally because ws-export's PDF service timed out
// (HTTP 503) on 2026-11-19. The stories' XHTML is printed as Wikisource wrote it, with its own
// main.css, the license box and the header images dropped; Noto Serif SC is the only font.
// Running head: the book title (Chromium header template); footer: page number.
//
//   node bench/pdf/langs/make-ws-print.mjs <out.pdf> <font.otf> <a.epub> [<b.epub> ...]
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const [outPath, fontPath, ...epubs] = process.argv.slice(2);
const require = createRequire(
  `${process.env.PLAYWRIGHT_PACKAGE_DIR ?? process.cwd()}/package.json`,
);
const { chromium } = require("playwright");
const pkgRequire = createRequire(
  new URL("../../../packages/pdf-to-epub/package.json", import.meta.url),
);
const { unzipSync, strFromU8 } = pkgRequire("fflate");
const font = readFileSync(fontPath).toString("base64");

let css = "";
const chapters = [];
for (const path of epubs) {
  const files = unzipSync(new Uint8Array(readFileSync(path)));
  css ||= strFromU8(files["OPS/main.css"]);
  for (const [name, bytes] of Object.entries(files)) {
    if (!/^OPS\/c\d+_.*\.xhtml$/.test(name)) continue;
    let html = strFromU8(bytes);
    const title = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? "";
    html = html.slice(html.indexOf("<body"), html.lastIndexOf("</body>"));
    html = html.replace(/^<body[^>]*>/, "");
    html = html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<img[^>]*>/g, "");
    // The license box at the end of each page (Wikisource template, not part of the work).
    const lic = html.search(/<div[^>]*class="[^"]*licenseContainer/);
    if (lic > 0) html = html.slice(0, lic);
    chapters.push(`<section class="chapter"><h2 class="ch">${title}</h2>${html}</section>`);
  }
}

const doc = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>吶喊（選）</title>
<style>
@font-face { font-family: "NSSC"; src: url(data:font/otf;base64,${font}); }
${css}
@page { size: 148mm 210mm; margin: 18mm 15mm 18mm 15mm; }
body { font-family: "NSSC"; font-size: 10.5pt; line-height: 1.7; }
p { text-indent: 2em; margin: 0; text-align: justify; }
.chapter { break-before: page; }
h2.ch { text-align: center; font-size: 18pt; margin: 20mm 0 10mm; }
.titlepage { text-align: center; padding-top: 50mm; }
.titlepage h1 { font-size: 26pt; }
table, .ws-noexport, .noprint { display: none; }
/* Wikisource header boxes float beside the text; print it full width. */
.chapter * { float: none !important; width: auto !important; max-width: none !important; position: static !important; }
</style></head><body>
<div class="titlepage"><h1>吶喊（選）</h1><p style="text-indent:0">魯迅</p>
<p style="text-indent:0;font-size:8pt;margin-top:40mm">維基文庫 EPUB 匯出（ws-export），公有領域</p></div>
${chapters.join("\n")}
</body></html>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent(doc, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({
    path: outPath,
    preferCSSPageSize: true,
    displayHeaderFooter: true,
    headerTemplate: `<div style="font-size:7pt;width:100%;text-align:center;font-family:NSSC">吶喊（選）</div>`,
    footerTemplate: `<div style="font-size:7pt;width:100%;text-align:center"><span class="pageNumber"></span></div>`,
  });
} finally {
  await browser.close();
}
