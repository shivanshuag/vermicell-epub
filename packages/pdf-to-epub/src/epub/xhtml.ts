// Blocks → XHTML for chapter files (S18). Only structure and a few classes are emitted; the
// reader's own settings decide fonts, sizes, indents and justification (W-39, W-60).

import { blockMarkup } from "../script/registry.ts";
import { PICTURE_MARK, pictureMarksAsText } from "../stages/s3-inline-pictures.ts";
import { plainScripts } from "../stages/s3-scripts.ts";
import { breaksOnlyAtSpaces, RTL_LANGS } from "../stages/scripts.ts";
import type {
  Block,
  ContentsBlock,
  FigureBlock,
  Inline,
  InlineStyle,
  ListBlock,
} from "../types.ts";
import { contentsLabel } from "./labels.ts";
import type { EpubImage } from "./model.ts";

export function escapeXml(text: string): string {
  return (
    // W-1381: a script mark no stage wrote as markup is written in the plain form.
    // W-1782: a picture mark outside running text (an alt, a heading's entry) is its alt text.
    plainScripts(pictureMarksAsText(text))
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      // biome-ignore lint/suspicious/noControlCharactersInRegex: these are what XML forbids.
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
  );
}

/** An id that is valid XML: letters first, no spaces. */
export function safeId(id: string): string {
  const cleaned = id.replace(/[^A-Za-z0-9_.-]/g, "-");
  return /^[A-Za-z_]/.test(cleaned) ? cleaned : `x${cleaned}`;
}

/** W-122: the language's script is written right to left (ar, he, fa, ur…). */
export const isRtlLanguage = (language: string): boolean =>
  RTL_LANGS.has(language.toLowerCase().split(/[-_]/)[0] ?? "");

export function xhtmlDocument(opts: {
  title: string;
  language: string;
  body: string;
  stylesheet?: string;
}): string {
  const lang = escapeXml(opts.language);
  // W-122: a right-to-left book says so on html and body, so readers set the paragraph
  // direction and alignment even without our stylesheet.
  const dir = isRtlLanguage(opts.language) ? ' dir="rtl"' : "";
  const css = opts.stylesheet
    ? `\n<link rel="stylesheet" type="text/css" href="${escapeXml(opts.stylesheet)}"/>`
    : "";
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}" xml:lang="${lang}"${dir}>
<head>
<meta charset="utf-8"/>
<title>${escapeXml(opts.title)}</title>${css}
</head>
<body${dir}>
${opts.body}
</body>
</html>
`;
}

export interface RenderContext {
  images: Record<string, EpubImage>;
  /** The file being rendered, and where note anchors live (W-75): see EpubBook.anchorFiles. */
  file?: string;
  anchorFiles?: Record<string, string>;
  /** W-144: the book's language, against which a block's own script is told apart. */
  language?: string;
  /**
   * W-250: the inlines sit inside a link already (a contents entry's own link). XHTML forbids
   * a link inside a link (EPUBCheck RSC-005), so inner links are written as their text.
   */
  inLink?: boolean;
}

/** W-144: lang and dir attributes for a block whose script is not the book's. */
function scriptAttrs(inner: string, ctx: RenderContext, language?: string): string {
  if (language) {
    const tag = escapeXml(language);
    return ` lang="${tag}" xml:lang="${tag}" dir="${isRtlLanguage(language) ? "rtl" : "ltr"}"`;
  }
  if (ctx.language === undefined) return "";
  const m = blockMarkup(inner.replace(/<[^>]*>/g, ""), ctx.language);
  const lang = m.lang ? ` lang="${m.lang}" xml:lang="${m.lang}"` : "";
  return lang + (m.dir ? ` dir="${m.dir}"` : "");
}

/** A link to an anchor that may live in another file (notes, W-75). */
function anchorHref(id: string, ctx: RenderContext): string {
  const file = ctx.anchorFiles?.[id];
  return file && file !== ctx.file ? `${file}#${id}` : `#${id}`;
}

export function renderBlocks(blocks: Block[], ctx: RenderContext): string {
  return blocks.map((b) => pageMarkers(b) + renderBlock(b, ctx)).join("\n");
}

/** W-104: markers of pages whose first content is this block, when it has no inline text. */
function pageMarkers(block: Block): string {
  return (block.pageMarkers ?? [])
    .map((m) => pageBreak(m.pageIndex, m.label))
    .join("")
    .concat(block.pageMarkers?.length ? "\n" : "");
}

export function pageBreak(pageIndex: number, label: string): string {
  return `<span epub:type="pagebreak" role="doc-pagebreak" id="page-${pageIndex + 1}" aria-label="${escapeXml(label)}"/>`;
}

function renderBlock(block: Block, ctx: RenderContext): string {
  const id = ` id="${safeId(block.id)}"`;
  switch (block.kind) {
    case "paragraph": {
      const classes = [
        block.align === "center" ? "center" : "",
        block.align === "right" ? "right" : "",
        block.align === "left" ? "left" : "",
        block.small ? "small" : "",
        block.className ?? "",
        block.role ?? "",
      ].filter(Boolean);
      let inner = renderInlines(block.content, ctx);
      // W-1690: keep each static mark inside its label's paragraph.
      for (const kind of block.fields ?? []) {
        if (kind === "-" || kind === "–") {
          inner += ` ${kind}`;
          continue;
        }
        const [label, mark] = {
          checkbox: ["Unchecked checkbox", "☐"],
          radio: ["Unselected option", "○"],
          text: ["Blank text field", "________"],
          signature: ["Blank signature field", "________________"],
        }[kind];
        const field = `<span role="img" aria-label="${label}">${mark}</span>`;
        inner = kind === "checkbox" || kind === "radio" ? `${field} ${inner}` : `${inner} ${field}`;
      }
      // W-1124: Thai, Lao, Khmer and Myanmar paragraphs are set ragged, never justified.
      if (!block.align && breaksOnlyAtSpaces(inner.replace(/<[^>]*>/g, ""))) classes.push("ragged");
      const cls = classes.length ? ` class="${classes.join(" ")}"` : "";
      const p = `<p${id}${cls}${scriptAttrs(inner, ctx, block.language)}>${block.dropcap ? markDropcap(inner) : inner}</p>`;
      return block.blockquote ? `<blockquote>${p}</blockquote>` : p;
    }
    case "heading": {
      const level = Math.min(6, Math.max(1, block.level));
      const label = block.label?.length
        ? `<span class="label">${renderInlines(block.label, ctx)}</span><br/>`
        : "";
      const content = renderInlines(block.content, ctx);
      const cls = block.className ? ` class="${block.className}"` : "";
      return `<h${level}${id}${cls}${scriptAttrs(content, ctx, block.language)}>${label}${content}</h${level}>`;
    }
    case "verse": {
      // W-38 (changed after KOReader review): a stanza is a block of one paragraph per printed
      // line, so a long line wraps with a hanging indent and an indented line keeps its indent.
      const rows = block.rows
        .map((r, i) => {
          const n = block.indents?.[i] ?? 0;
          const language = block.rowLanguages?.[i];
          const attrs = language ? scriptAttrs("", ctx, language) : "";
          return `<p${n > 0 ? ` class="i${n}"` : ""}${attrs}>${renderInlines(r, ctx)}</p>`;
        })
        .join("\n");
      const cls = block.align === "center" ? "verse center" : "verse";
      return `<div${id} class="${cls}">\n${rows}\n</div>`;
    }
    case "code":
      return `<pre${id}><code>${escapeXml(block.text)}</code></pre>`;
    case "list":
      return renderList(block, id, ctx);
    case "scene-break":
      if (block.imageId && ctx.images[block.imageId]) {
        const img = ctx.images[block.imageId] as EpubImage;
        return `<p${id} class="scene"><img src="${escapeXml(img.href)}" alt="* * *"/></p>`;
      }
      // W-705 (WP-AI): an ornament with no Unicode (U+FFFD, private use) shows as "* * *".
      return `<p${id} class="scene">${escapeXml(block.symbol && !/[\uFFFD\p{Co}]/u.test(block.symbol) ? block.symbol : "* * *")}</p>`;
    case "scene-gap":
      return `<hr${id} class="scene-gap"/>`;
    case "figure": {
      // W-130: a table read from its text is an HTML table under its caption, the first rows
      // a <thead> of <th> cells (so a narrow-screen pass can write it as "header: value" rows).
      if (block.grid) {
        const caption = block.caption?.length
          ? `<figcaption>${renderInlines(block.caption, ctx)}</figcaption>`
          : "";
        const head = block.grid.rows.slice(0, block.grid.head);
        const body = block.grid.rows.slice(block.grid.head);
        // W-1650: in a measurement table a short, distinct stub identifies its row.
        const stubs = body.map(
          (r) =>
            r[0]?.content
              .map((i) => (i.kind === "text" ? i.text : ""))
              .join("")
              .trim() ?? "",
        );
        const grouped =
          head.length === 2 &&
          head[0]?.[0]?.content.some((i) => i.kind === "text" && i.text.includes("="));
        const labels = new Set(
          head.length && (grouped || new Set(stubs).size === body.length)
            ? body.filter(
                (r, index) =>
                  stubs[index] &&
                  !/\s/u.test(stubs[index] ?? "") &&
                  r.length > 1 &&
                  r
                    .slice(1)
                    .every((c) => c.content.some((i) => i.kind === "text" && /\d/u.test(i.text))),
              )
            : [],
        );
        const row = (cells: NonNullable<typeof block.grid>["rows"][number], header: boolean) =>
          `<tr>${cells
            .map((c, i) => {
              const span = c.span && c.span > 1 ? ` colspan="${c.span}"` : "";
              const inner = header ? renderInlines(c.content, ctx) : renderCell(c.content, ctx);
              const value = isFigure(inner, ctx) ? `<span dir="ltr">${inner}</span>` : inner;
              if (header) return `<th${span}${span ? "" : ' scope="col"'}>${value}</th>`;
              if (c.rowHeader || (!i && labels.has(cells) && !span))
                return `<th scope="row">${value}</th>`;
              return `<td${span}>${value}</td>`;
            })
            .join("")}</tr>`;
        const thead = head.length ? `<thead>${head.map((r) => row(r, true)).join("")}</thead>` : "";
        // W-1048: a banner over the columns is a line above the table, not a column head.
        const lead = block.grid.lead?.length
          ? `<p class="table-lead">${renderInlines(block.grid.lead, ctx)}</p>`
          : "";
        return `<figure${id} class="table float-table"${hintAttrs(block.hints)}>${caption}${lead}<table>${thead}<tbody>${body
          .map((r) => row(r, false))
          .join("")}</tbody></table>${
          block.grid.notes?.length
            ? `<p class="table-note"${block.grid.noteId ? ` id="${safeId(block.grid.noteId)}"` : ""}>${renderInlines(block.grid.notes, ctx)}</p>`
            : ""
        }</figure>`;
      }
      const img = ctx.images[block.imageId];
      if (!img) return "";
      const width = Math.round(Math.min(1, Math.max(0.05, block.width)) * 100);
      const caption = block.caption?.length
        ? `<figcaption>${renderInlines(block.caption, ctx)}</figcaption>`
        : "";
      const cls = [
        block.table ? "table" : "",
        block.fullPage ? "full-page" : "",
        block.float ? `float-${block.float}` : "",
      ].filter(Boolean);
      const clsAttr = cls.length ? ` class="${cls.join(" ")}"` : "";
      // W-114: a float's picture holds text, so it is sized in em to read at the text's size,
      // never wider than the screen.
      const style =
        block.widthEm !== undefined
          ? `width:${Math.round(block.widthEm * 100) / 100}em`
          : `width:${width}%`;
      let image = `<img src="${escapeXml(img.href)}" alt="${escapeXml(block.alt)}" style="${style}"${hintAttrs(block.hints)}/>`;
      // W-103: a link over the image wraps it.
      if (block.href) image = `<a href="${escapeXml(block.href)}">${image}</a>`;
      // W-92: a display equation is a picture with its printed number kept as text.
      if (block.float === "equation") {
        const no = block.number ? `<span class="eqno">(${escapeXml(block.number)})</span>` : "";
        // W-92 (changed in X4 round): the number follows the picture inline in the same block,
        // so it sits beside it (or under it when the picture is full width) on every reader;
        // first and floated right, readers without floats (CrossPoint) showed it above.
        // W-92 (changed in X4 round): a citation set after the maths follows as linked text.
        const tail = block.tail?.length ? ` ${renderInlines(block.tail, ctx)}` : "";
        return `<div${id} class="equation">${image}${tail}${no}</div>`;
      }
      return `<figure${id}${clsAttr}>${image}${caption}</figure>`;
    }
    case "table":
      return `<div${id} class="rows">${block.rows
        .map((row) => `<p>${escapeXml(row.join(" · "))}</p>`)
        .join("")}</div>`;
    case "contents":
      return renderContents(block, id, ctx);
    case "note": {
      const noteId = safeId(block.noteId);
      // W-75: the marker links back to the reference; further paragraphs follow in the aside.
      const more = (block.more ?? []).map((p) => `<p>${renderInlines(p, ctx)}</p>`).join("");
      return `<aside epub:type="footnote" role="doc-footnote" id="${noteId}"><p><a href="${escapeXml(anchorHref(`ref-${noteId}`, ctx))}">${escapeXml(block.marker)}</a> ${renderInlines(block.content, ctx)}</p>${more}</aside>`;
    }
    case "aside":
      return `<aside${id}>${renderBlocks(block.blocks, ctx)}</aside>`;
  }
}

/** W-102: the printed contents page as a titled, nested list of links; no page numbers. */
function renderContents(block: ContentsBlock, id: string, ctx: RenderContext): string {
  interface Node {
    html: string;
    children: Node[];
  }
  const root: Node[] = [];
  const stack: Array<{ level: number; nodes: Node[] }> = [{ level: 0, nodes: root }];
  for (const e of block.entries) {
    const level = Math.max(1, e.level ?? 1);
    // W-250: an entry with its own target writes its inner PDF links as text.
    const text = renderInlines(e.content, e.target ? { ...ctx, inLink: true } : ctx);
    // W-1142: a subtitle or the authors under the entry, on a line of their own after the link.
    // A space before the break keeps the two apart in the text a reader extracts (search, speech).
    const after = e.after?.length ? ` <br/>${renderInlines(e.after, ctx)}` : "";
    const node: Node = {
      html: (e.target ? `<a href="${escapeXml(e.target)}">${text}</a>` : text) + after,
      children: [],
    };
    while (stack.length > 1 && (stack.at(-1) as { level: number }).level >= level) stack.pop();
    const parent = stack.at(-1) as { level: number; nodes: Node[] };
    parent.nodes.push(node);
    stack.push({ level, nodes: node.children });
  }
  const list = (nodes: Node[]): string =>
    `<ol class="marked">${nodes
      .map((n) => `<li>${n.html}${n.children.length ? list(n.children) : ""}</li>`)
      .join("\n")}</ol>`;
  // W-1122 (changed in WP-BE): an unprinted title in the book's language.
  const title = escapeXml(block.title ?? contentsLabel(ctx.language));
  // W-500: the title takes the level of its place in the book's contents.
  const h = `h${Math.min(6, Math.max(1, block.level ?? 1))}`;
  return `<div${id} class="contents"><${h}>${title}</${h}>\n${list(root)}</div>`;
}

/**
 * W-1259 (new in WP-CQ): a heavy disc or a large square printed as a list marker, as the
 * bullet of the same shape that reads at body size. Most reader fonts lack the geometric
 * shapes, so the fallback font drew "●" as tall as a capital; "•", "◦" and "▪" are in nearly
 * every text font (or small in the fallback). The shape is kept: a disc stays a disc, a
 * square a square.
 */
const BODY_BULLET: Record<string, string> = {
  "●": "•",
  "⬤": "•",
  "⚫": "•",
  "⏺": "•",
  "○": "◦",
  "◯": "◦",
  "⚪": "◦",
  "■": "▪",
  "⬛": "▪",
  "□": "▫",
  "⬜": "▫",
};

export const bodyBullet = (marker: string): string => BODY_BULLET[marker] ?? marker;

/** Small bullets and marks about half an em wide; any other sign counts as wide. */
const NARROW_SIGN = /[•◦▪▫‣∙⁃\-*–·]/u;

/**
 * W-1258 (new in WP-CQ): how wide a marker is set, in em, from its characters, on the generous
 * side (reader fonts differ): narrow letters and stops 0.3, brackets 0.35, small letters,
 * digits and small bullets about 0.55, capitals 0.75, m, w, dashes and other signs 0.9–1.
 */
export function markerEm(marker: string): number {
  let w = 0;
  for (const ch of marker) {
    if (/[ijlIf.,:;'!|]/u.test(ch)) w += 0.3;
    else if (/[()[\]]/u.test(ch)) w += 0.35;
    else if (/[mwMW—]/u.test(ch)) w += 1;
    else if (/\p{Lu}/u.test(ch)) w += 0.75;
    else if (/[\p{Ll}\p{Nd}]/u.test(ch)) w += 0.55;
    else if (NARROW_SIGN.test(ch)) w += 0.5;
    else w += 0.9;
  }
  return w;
}

/** W-1258: the hanging indents the stylesheet has, in half ems (1 em to 4.5 em). */
export const HANG_MIN = 2;
export const HANG_MAX = 9;

/** W-1258: the list's hanging indent in half ems: its widest marker and a gap after it. */
export function hangOf(markers: string[]): number {
  const widest = Math.max(0, ...markers.map(markerEm));
  return Math.min(HANG_MAX, Math.max(HANG_MIN, Math.ceil((widest + 0.45) * 2)));
}

function renderList(list: ListBlock, id: string, ctx: RenderContext): string {
  const tag = list.ordered ? "ol" : "ul";
  const markers = list.items.map((item) => bodyBullet(item.marker));
  const items = list.items
    .map((item, i) => {
      const nested = item.children ? renderList(item.children, "", ctx) : "";
      // W-1258: the space after the marker sits inside its box, so the text still reads
      // "1. Text" to search and speech while the box sets where the text starts.
      const anchor = item.anchorId ? ` id="${safeId(item.anchorId)}"` : "";
      const mark = escapeXml(markers[i] as string);
      const label = item.markerHref ? `<a href="${escapeXml(item.markerHref)}">${mark}</a>` : mark;
      return `<li${anchor}><span class="lbl">${label} </span>${renderInlines(item.content, ctx)}${nested}</li>`;
    })
    .join("");
  // The printed marker is in the text (.lbl), so the reader's own bullets are switched off.
  // W-1258 (new in WP-CQ): every item hangs from its marker, so a wrapped line starts under
  // the text, not under the marker; the indent is the list's widest marker.
  return `<${tag}${id} class="marked hang hang-${hangOf(markers)}">${items}</${tag}>`;
}

/** W-1530: stack only intact, unlinked runs. Keep the base and both scripts in source order. */
function renderScriptStack(inlines: Inline[], start: number) {
  const base = inlines[start];
  const next = inlines[start + 1];
  if (
    base?.kind !== "text" ||
    base.href ||
    base.style?.sub ||
    base.style?.sup ||
    next?.kind !== "text" ||
    next.style?.scriptStack === undefined ||
    !next.style.sub
  )
    return;
  const letter = /\p{L}\p{M}*$/u.exec(base.text)?.[0];
  if (!letter) return;
  const id = next.style.scriptStack;
  let end = start + 1;
  let lower = "";
  let upper = "";
  while (end < inlines.length) {
    const part = inlines[end];
    if (part?.kind !== "text" || part.style?.scriptStack !== id) break;
    const { sub, sup, ...style } = part.style;
    if (part.href || Boolean(sub) === Boolean(sup) || (upper && sub)) return;
    const html = wrapStyle(escapeXml(part.text), style);
    if (sub) lower += html;
    else upper += html;
    end++;
  }
  if (!lower || !upper || inlines[end]?.kind === "noteref") return;
  const prefix = wrapStyle(escapeXml(base.text.slice(0, -letter.length)), base.style);
  const host = wrapStyle(escapeXml(letter), base.style);
  return {
    html:
      prefix +
      '<span class="math-stack">' +
      host +
      '<span class="math-levels"><sub>' +
      lower +
      "</sub><sup>" +
      upper +
      "</sup></span></span>",
    end,
  };
}

// W-130: a complete sequence of numbered lines inside one data cell.
// Keep line breaks if a marker is missing or looks like a decimal value.
/** W-1914: figures with signs (".79", "-5.87") that a right-to-left book would turn round. */
function isFigure(inner: string, ctx: RenderContext): boolean {
  if (!isRtlLanguage(ctx.language ?? "")) return false;
  const text = inner.replace(/<[^>]*>|&[a-z]+;/gu, " ").trim();
  return /\p{Nd}/u.test(text) && !/^\p{Nd}+$/u.test(text) && !/\p{L}/u.test(text);
}

function renderCell(content: Inline[], ctx: RenderContext): string {
  const plain = () => renderInlines(content, ctx);
  const first = content[0];
  if (first?.kind !== "text" || !/^1\.\s+\p{L}/u.test(first.text)) return plain();
  const items: Inline[][] = [];
  let item: Inline[] | undefined;
  for (const inline of content) {
    if (inline.kind === "break") {
      item = undefined;
    } else if (!item) {
      if (inline.kind !== "text") return plain();
      const marker = inline.text.match(/^(\d+)\.\s+(?=\p{L})/u);
      if (!marker || Number(marker[1]) !== items.length + 1) return plain();
      item = [{ ...inline, text: inline.text.slice(marker[0].length) }];
      items.push(item);
    } else item.push(inline);
  }
  if (!item || items.length < 3) return plain();
  return `<ol>${items.map((part) => `<li>${renderInlines(part, ctx)}</li>`).join("")}</ol>`;
}

/**
 * W-1914: a note's number after a number in a right-to-left sentence ("2017.^27"). A reader joins
 * the two into one number read from the left, so the note's is set apart. Without a point between
 * them and without a note, it may be a power ("10^2") and stays.
 */
function isNoteAfterNumber(inlines: Inline[], i: number, ctx: RenderContext): boolean {
  if (!isRtlLanguage(ctx.language ?? "")) return false;
  const inline = inlines[i] as Inline;
  const text =
    inline.kind === "noteref" ? inline.marker : inline.kind === "text" ? inline.text : "";
  if (!/^\s*\p{Nd}/u.test(text) || (inline.kind === "text" && !inline.style?.sup)) return false;
  let before = "";
  for (let k = i - 1; k >= 0 && !/\p{L}/u.test(before); k--) {
    const b = inlines[k] as Inline;
    if (b.kind === "text") before = b.text + before;
    else if (b.kind !== "page") break;
  }
  const letter = [...before].findLast((ch) => /\p{L}/u.test(ch)) ?? "";
  if (!/[\p{Script=Hebrew}\p{Script=Arabic}]/u.test(letter)) return false;
  return (inline.kind === "noteref" ? /\p{Nd}[.,:]?$/u : /\p{Nd}[.,:]$/u).test(before);
}

export function renderInlines(inlines: Inline[], ctx: RenderContext): string {
  let out = "";
  for (let i = 0; i < inlines.length; i++) {
    const inline = inlines[i] as Inline;
    const apart = isNoteAfterNumber(inlines, i, ctx) ? ' dir="rtl"' : "";
    switch (inline.kind) {
      case "text": {
        const stack = !ctx.inLink && renderScriptStack(inlines, i);
        if (stack) {
          out += stack.html;
          i = stack.end - 1;
          break;
        }
        let html = wrapStyle(inlinePictures(inline.text, ctx), inline.style);
        if (apart) html = html.replace("<sup>", `<sup${apart}>`);
        // An external address read from wrapped text can hold the line-break space; a URL never
        // has whitespace, so it is dropped (W-103; EPUBCheck RSC-020).
        if (inline.href && !ctx.inLink) {
          const href = /^[a-z][a-z\d+.-]*:/i.test(inline.href)
            ? inline.href.replace(/\s+/g, "")
            : inline.href;
          html = `<a href="${escapeXml(href)}">${html}</a>`;
        }
        out += html;
        break;
      }
      case "page":
        out += pageBreak(inline.pageIndex, inline.label);
        break;
      case "noteref": {
        const noteId = safeId(inline.noteId);
        // W-250: inside a link the marker keeps its id (the note's way back) but not its link.
        if (ctx.inLink) {
          out += `<span id="ref-${noteId}"><sup${apart}>${escapeXml(inline.marker)}</sup></span>`;
          break;
        }
        out += `<a epub:type="noteref" role="doc-noteref" id="ref-${noteId}" href="${escapeXml(anchorHref(noteId, ctx))}"><sup${apart}>${escapeXml(inline.marker)}</sup></a>`;
        break;
      }
      case "break":
        out += "<br/>";
        break;
      case "image": {
        const img = ctx.images[inline.imageId];
        if (img)
          out += `<img src="${escapeXml(img.href)}" alt="${escapeXml(inline.alt)}"${inline.photo ? ' data-kind="photo"' : ""}/>`;
        break;
      }
    }
  }
  return out;
}

/**
 * W-1782: running text with each picture mark drawn as its picture: set on the line at the
 * text's size, its foot as far under the baseline as the formula's. A mark whose picture was
 * not made is its alt text.
 */
function inlinePictures(text: string, ctx: RenderContext): string {
  if (!text.includes("\uFFF9")) return escapeXml(text);
  let out = "";
  let at = 0;
  for (const m of text.matchAll(PICTURE_MARK)) {
    out += escapeXml(text.slice(at, m.index));
    at = m.index + m[0].length;
    const id = m[1] as string;
    const alt = m[2] as string;
    const img = ctx.images[id];
    if (!img?.inline) {
      out += escapeXml(alt);
      continue;
    }
    const em = (n: number) => `${Math.round(n * 100) / 100}em`;
    out += `<img class="math-inline" src="${escapeXml(img.href)}" alt="${escapeXml(alt)}" style="width:${em(img.inline.widthEm)};vertical-align:${em(-img.inline.depthEm)}"/>`;
  }
  return out + escapeXml(text.slice(at));
}

function wrapStyle(html: string, style: InlineStyle | undefined): string {
  if (!style || html === "") return html;
  let out = html;
  if (style.keyboard) out = `<kbd>${out}</kbd>`;
  if (style.mono) out = `<code>${out}</code>`;
  if (style.smallCaps) out = `<span class="small-caps">${out}</span>`;
  if (style.italic) out = `<i>${out}</i>`;
  if (style.bold) out = `<b>${out}</b>`;
  if (style.struck) out = `<s>${out}</s>`;
  // W-1381: a script inside the script.
  if (style.inner) out = `<${style.inner}>${out}</${style.inner}>`;
  if (style.sup) out = `<sup>${out}</sup>`;
  if (style.sub) out = `<sub>${out}</sub>`;
  return out;
}

/**
 * W-107 (changed after KOReader review): the rejoined drop-cap letter gets a class, so the
 * stylesheet can show it a little larger; an opening quote before it stays outside.
 */
export function markDropcap(html: string): string {
  return html.replace(
    /^((?:<[^>]*>)*(?:[“‘"'«]|&quot;|&apos;)?)(\p{L})/u,
    '$1<span class="dropcap">$2</span>',
  );
}

/**
 * W-131: the hints on a picture (or a table read from text) for a later pass: data-kind,
 * data-text-pt (its text at print size), data-px-per-pt (its scale) and data-breaks (where a
 * display equation may be split, in image pixels).
 */
function hintAttrs(h: FigureBlock["hints"]): string {
  if (!h) return "";
  let out = "";
  if (h.kind) out += ` data-kind="${h.kind}"`;
  if (h.textPt) out += ` data-text-pt="${h.textPt}"`;
  if (h.pxPerPt) out += ` data-px-per-pt="${h.pxPerPt}"`;
  if (h.breaks?.length) out += ` data-breaks="${h.breaks.join(" ")}"`;
  return out;
}
