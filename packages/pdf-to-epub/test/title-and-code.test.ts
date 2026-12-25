import { describe, expect, it } from "vitest";
import { readPages } from "./pdf.ts";
import { rawPdf } from "./raw-pdf.ts";

// Advance widths of Helvetica, in thousandths of the size.
const WIDTHS: Record<string, number> = {
  T: 611,
  h: 556,
  e: 556,
  " ": 278,
  A: 667,
  r: 333,
  t: 278,
  o: 556,
  f: 278,
  W: 944,
  a: 556,
};
const show = (text: string, x: number, y: number) =>
  `1 0 0 1 ${x.toFixed(3)} ${y} Tm (${text.replace(/[()\\]/g, "\\$&")}) Tj`;

/** A title drawn letter by letter, each `gap` em after the one before. */
function title(text: string, y: number, size = 20, gap = 0.12) {
  let x = 30;
  const out = [`/F1 ${size} Tf`];
  for (const c of text) {
    out.push(show(c, x, y));
    x += ((WIDTHS[c] ?? 0) / 1000 + gap) * size;
  }
  return out;
}

/** A listing in Courier (5 wide at this size) on columns 6.1 wide, each word amid its columns. */
function listing(lines: string[], y: number) {
  const out = [`/F3 ${5 / 0.6} Tf`];
  lines.forEach((line, n) => {
    let col = 0;
    for (const word of line.match(/\s+|\w+|./g) ?? []) {
      const free = (word.length * 1.1) / (word.length + 1);
      if (word.trim())
        [...word].forEach((c, i) => {
          out.push(show(c, 30 + col * 6.1 + free + i * (5 + free), y - n * 12));
        });
      col += word.length;
    }
  });
  return out;
}

describe("a title of letters set apart and a listing on a grid, on one page", () => {
  const code = ["import openai", "reply = openai.chat(text)", "print(reply.first, end)"];
  const read = async (parts: string[][]) => {
    const pdf = rawPdf({
      content: ["BT", ...parts.flat(), "ET"].join("\n"),
      resources: "/XObject << >>",
      objects: ["<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>"],
    });
    // (the helper has two fonts; the listing's is object 7)
    const own = Buffer.from(pdf).toString("latin1").replace("/F2 5 0 R", "/F3 7 0 R");
    const pages = await readPages(new Uint8Array(Buffer.from(own, "latin1")));
    const lines = new Map<number, string>();
    for (const it of pages[0]?.items ?? [])
      lines.set(Math.round(it.y), (lines.get(Math.round(it.y)) ?? "") + it.text);
    return [...lines.values()].map((t) => t.trim()).filter(Boolean);
  };

  it("reads each as it does alone, in either order", async () => {
    const t = title("The Art of War", 260);
    const c = listing(code, 200);
    expect(await read([t])).toEqual(["The Art of War"]);
    const alone = await read([c]);
    expect(alone).toEqual(code);
    expect(await read([t, c])).toEqual(["The Art of War", ...alone]);
    expect(await read([c, t])).toEqual([...alone, "The Art of War"]);
  });
});
