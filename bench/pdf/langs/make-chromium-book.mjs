// Prints a body.json book (gen-texts.py) to an A5 PDF with headless Chromium, the way a browser,
// Google Docs or a web-to-PDF service makes one. Used for hi-typeset and ar-typeset because
// Typst 0.14 writes a ToUnicode map per glyph that repeats a whole cluster's text on every glyph
// of the cluster (so Devanagari and Arabic extract garbled; those PDFs are kept as hi-typst and
// ar-typst). CSS paged media does the rest: a title page, each h1 on a new page, the book title
// as running head (@top-center, not on the title page), page numbers in a CSS counter style
// (Devanagari for the first chapter's pages, then Western; or Arabic-Indic), and the footnotes
// as notes at the end of each chapter with linked superscript markers (Chromium has no
// float: footnote).
//
//   node bench/pdf/langs/make-chromium-book.mjs <body.json> <out.pdf> <lang> <dir> <counter> <font.ttf> [<bold.ttf>]
//   counter: devanagari-first | arabic-indic | decimal
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const [bodyPath, outPath, lang, dir, counter, fontPath, boldPath] = process.argv.slice(2);
const require = createRequire(
  `${process.env.PLAYWRIGHT_PACKAGE_DIR ?? process.cwd()}/package.json`,
);
const { chromium } = require("playwright");
const data = JSON.parse(readFileSync(bodyPath, "utf8"));
const b64 = (p) => readFileSync(p).toString("base64");
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const num = (n) =>
  lang === "hi"
    ? String(n).replace(/\d/g, (d) => "०१२३४५६७८९"[d])
    : lang === "ar"
      ? String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d])
      : String(n);

let html = "";
let notes = [];
let chapter = 0;
const flushNotes = () => {
  if (!notes.length) return;
  html += `<div class="notes"><hr>${notes.map((n) => `<p id="n${n.n}"><a href="#r${n.n}">${num(n.n)}</a> ${esc(n.text)}</p>`).join("")}</div>`;
  notes = [];
};
for (const b of data.blocks) {
  if (b.type === "h1") {
    flushNotes();
    if (chapter) html += "</section>";
    chapter++;
    const pg = counter === "devanagari-first" ? (chapter === 1 ? "deva" : "west") : "main";
    html += `<section class="chapter" style="page:${pg}"><h1>${b.num ? `<span class="num">${esc(b.num)}</span>` : ""}${esc(b.text)}</h1>`;
  } else if (b.type === "h2") html += `<h2>${esc(b.text)}</h2>`;
  else {
    html += "<p>";
    for (const s of b.segs) {
      if (s.t !== undefined) html += esc(s.t);
      else {
        html += `<sup><a id="r${s.fn}" href="#n${s.fn}">${num(s.fn)}</a></sup>`;
        notes.push({
          n: s.fn,
          text: s.paras.map((p) => p.map((x) => x.t ?? "").join("")).join(" "),
        });
      }
    }
    html += "</p>";
  }
}
flushNotes();
html += "</section>";

const pageNum = (style) => `@bottom-center { content: counter(page, ${style}); font-size: 9pt; }`;
const doc = `<!doctype html><html lang="${lang}" dir="${dir}"><head><meta charset="utf-8"><title>${esc(data.title)}</title>
<style>
@font-face { font-family: "F"; src: url(data:font/ttf;base64,${b64(fontPath)}); font-weight: 400; }
${boldPath ? `@font-face { font-family: "F"; src: url(data:font/ttf;base64,${b64(boldPath)}); font-weight: 700; }` : ""}
@page { size: 148mm 210mm; margin: 20mm 18mm 20mm 18mm;
  @top-center { content: "${data.title}"; font-family: "F"; font-size: 8.5pt; border-bottom: 0.4pt solid black; }
  ${pageNum(counter === "arabic-indic" ? "arabic-indic" : "decimal")} }
@page :first { @top-center { content: none; border: none; } @bottom-center { content: none; } }
@page deva { ${pageNum("devanagari")} }
@page west { ${pageNum("decimal")} }
body { font-family: "F"; font-size: ${lang === "ar" ? 12 : 11}pt; line-height: 1.75; margin: 0; }
p { margin: 0; text-indent: 2em; text-align: justify; }
.chapter { break-before: page; }
h1 { text-align: center; font-size: 19pt; margin: 18mm 0 10mm; }
h1 .num { display: block; font-size: 11.5pt; font-weight: 400; margin-bottom: 4mm; }
h2 { text-align: center; font-size: 11.5pt; margin: 1.2em 0 0.6em; break-after: avoid; }
sup { font-size: 0.7em; line-height: 0; }
sup a, .notes a { color: inherit; text-decoration: none; }
.notes { font-size: 9pt; margin-top: 1.5em; break-inside: avoid; }
.notes hr { width: 30%; margin: 0 0 0.5em; margin-inline-start: 0; border: 0; border-top: 0.5pt solid black; }
.notes p { text-indent: 0; }
.title { text-align: center; padding-top: 55mm; }
.title h1 { margin: 0 0 8mm; font-size: 24pt; }
</style></head><body>
<div class="title"><h1>${esc(data.title)}</h1><p style="text-indent:0;text-align:center;font-size:14pt">${esc(data.author)}</p></div>
${html}
</body></html>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent(doc, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({ path: outPath, preferCSSPageSize: true });
} finally {
  await browser.close();
}
