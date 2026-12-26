// Test helper: PDFs whose table of characters is wrong in ways the test chooses, around a real
// font. Every glyph keeps its drawing; only what the file says about it changes.

/** What the reader needs of a TrueType font: its characters' glyphs and their widths. */
export interface TrueType {
  bytes: Uint8Array;
  glyph(ch: string): number;
  width(glyph: number): number;
}

export function trueType(bytes: Uint8Array): TrueType {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tables = new Map<string, number>();
  for (let i = 0; i < v.getUint16(4); i++) {
    const at = 12 + 16 * i;
    tables.set(String.fromCharCode(...bytes.subarray(at, at + 4)), v.getUint32(at + 8));
  }
  const table = (tag: string) => tables.get(tag) as number;
  const em = v.getUint16(table("head") + 18);
  const metrics = v.getUint16(table("hhea") + 34);
  const cmap = table("cmap");
  let format4 = 0;
  for (let i = 0; i < v.getUint16(cmap + 2); i++) {
    const at = cmap + v.getUint32(cmap + 4 + 8 * i + 4);
    if (v.getUint16(at) === 4) format4 = at;
  }
  return {
    bytes,
    glyph(ch) {
      const code = ch.codePointAt(0) as number;
      const n = v.getUint16(format4 + 6);
      for (let i = 0; i < n; i += 2) {
        if (v.getUint16(format4 + 14 + i) < code) continue;
        const start = v.getUint16(format4 + 16 + n + i);
        if (start > code) return 0;
        const delta = v.getUint16(format4 + 16 + 2 * n + i);
        const at = format4 + 16 + 3 * n + i;
        const range = v.getUint16(at);
        const glyph = range ? v.getUint16(at + range + 2 * (code - start)) : code;
        return glyph && (glyph + delta) & 0xffff;
      }
      return 0;
    },
    width: (glyph) =>
      Math.round((1000 * v.getUint16(table("hmtx") + 4 * Math.min(glyph, metrics - 1))) / em),
  };
}

export interface NamedText {
  font: TrueType;
  /** The page's lines. */
  lines: string[];
  /** What the file says a character is: undefined leaves it out of the table. */
  named?: (ch: string) => string | undefined;
  /** The width the file gives a character (thousandths of an em); its place on the page stays. */
  width?: (ch: string, real: number) => number;
  /** An accented letter drawn as a letter and an accent of its own, in this order. */
  apart?: (
    ch: string,
  ) => { letter: string; accent: string; first: "letter" | "accent" } | undefined;
  /** The whole table of characters left out. */
  noTable?: boolean;
  name?: string;
  size?: number;
}

const hex = (n: number, digits = 4) => n.toString(16).padStart(digits, "0");
const utf16 = (s: string) => [...Array(s.length).keys()].map((i) => hex(s.charCodeAt(i))).join("");

/** A one-page PDF of the lines in a composite font, each glyph set at its real place. */
export function namedPdf(text: NamedText): Uint8Array {
  const { font, lines, size = 12 } = text;
  const chars = [
    ...new Set(
      [...lines.join("")].flatMap((ch) => {
        const two = text.apart?.(ch);
        return two ? [two.letter, two.accent] : [ch];
      }),
    ),
  ];
  const said = (ch: string) =>
    text.width?.(ch, font.width(font.glyph(ch))) ?? font.width(font.glyph(ch));
  const content = [`BT /F1 ${size} Tf ${size * 1.6} TL 40 ${760} Td`];
  for (const line of lines) {
    const parts = [...line].map((ch) => {
      const two = text.apart?.(ch);
      if (two) {
        const [letter, accent] = [two.letter, two.accent].map((c) => font.glyph(c)) as [
          number,
          number,
        ];
        const wide = font.width(letter);
        // the accent's middle over the letter's
        const at = (wide - font.width(accent)) / 2;
        const past = wide - at - font.width(accent);
        return two.first === "letter"
          ? `<${hex(letter)}> ${wide - at} <${hex(accent)}> ${-past}`
          : `${-at} <${hex(accent)}> ${at + font.width(accent)} <${hex(letter)}>`;
      }
      const move = said(ch) - font.width(font.glyph(ch));
      return `<${hex(font.glyph(ch))}>${move ? ` ${move}` : ""}`;
    });
    content.push(`[${parts.join(" ")}] TJ T*`);
  }
  content.push("ET");
  const table = chars
    .map((ch) => [font.glyph(ch), (text.named ?? ((c: string) => c))(ch)] as const)
    .filter((e): e is readonly [number, string] => e[1] !== undefined)
    .map(([glyph, to]) => `<${hex(glyph)}> <${utf16(to)}>`);
  const blocks: string[] = [];
  for (let i = 0; i < table.length; i += 100) {
    const part = table.slice(i, i + 100);
    blocks.push(`${part.length} beginbfchar\n${part.join("\n")}\nendbfchar`);
  }
  const cmap =
    "/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /T def /CMapType 2 def\n" +
    `1 begincodespacerange <0000> <ffff> endcodespacerange\n${blocks.join("\n")}\nendcmap end end`;
  const name = `ABCDEF+${text.name ?? "Test"}`;
  const widths = chars.map((ch) => `${font.glyph(ch)} [${said(ch)}]`).join(" ");
  const bytes = (s: string) => new TextEncoder().encode(s);
  const stream = (dict: string, data: Uint8Array) => [
    bytes(`<< ${dict} /Length ${data.length} >>\nstream\n`),
    data,
    bytes("\nendstream"),
  ];
  const objects: Uint8Array[][] = [
    [bytes("<< /Type /Catalog /Pages 2 0 R >>")],
    [bytes("<< /Type /Pages /Kids [3 0 R] /Count 1 >>")],
    [
      bytes(
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 800] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
      ),
    ],
    stream("", bytes(content.join("\n"))),
    [
      bytes(
        `<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [6 0 R]${text.noTable ? "" : " /ToUnicode 9 0 R"} >>`,
      ),
    ],
    [
      bytes(
        `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 7 0 R /CIDToGIDMap /Identity /W [${widths}] >>`,
      ),
    ],
    [
      bytes(
        `<< /Type /FontDescriptor /FontName /${name} /Flags 4 /FontBBox [-200 -300 1200 1000] /ItalicAngle 0 /Ascent 900 /Descent -220 /CapHeight 720 /StemV 80 /FontFile2 8 0 R >>`,
      ),
    ],
    stream(`/Length1 ${font.bytes.length}`, font.bytes),
    stream("", bytes(cmap)),
  ];
  const out: Uint8Array[] = [bytes("%PDF-1.7\n")];
  const offsets: number[] = [];
  const size0 = () => out.reduce((n, b) => n + b.length, 0);
  objects.forEach((parts, i) => {
    offsets.push(size0());
    out.push(bytes(`${i + 1} 0 obj\n`), ...parts, bytes("\nendobj\n"));
  });
  const xref = size0();
  out.push(
    bytes(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`,
    ),
  );
  return new Uint8Array(Buffer.concat(out));
}
