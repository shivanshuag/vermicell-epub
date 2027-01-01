// Test helper: a one-page PDF written by hand, for drawing operators pdf-lib does not offer
// (shadings, patterns, inline images, image masks, blend modes, annotation appearances).
// Objects 1–5 are the catalog, the page tree, the page, Helvetica (/F1) and ZapfDingbats (/F2);
// the page's content is object 6 and `objects` follow from 7.

export interface RawPage {
  /** The page's content stream. */
  content: string;
  /** Replacement font dictionary for /F1. */
  font?: string;
  /** More entries for the page's /Resources dictionary (after /Font). */
  resources?: string;
  /** Objects 7, 8, …: a dictionary, or a dictionary and its stream data. */
  objects?: Array<string | { dict: string; stream: string }>;
  /** The page's /Annots array entries, e.g. "9 0 R". */
  annots?: string;
}

const stream = (dict: string, data: string) =>
  `<< ${dict} /Length ${data.length} >>\nstream\n${data}\nendstream`;

export function rawPdf(page: RawPage): Uint8Array {
  const bodies = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 6 0 R` +
      ` /Resources << /Font << /F1 4 0 R /F2 5 0 R >> ${page.resources ?? ""} >>` +
      `${page.annots ? ` /Annots [${page.annots}]` : ""} >>`,
    page.font ?? "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /ZapfDingbats >>",
    stream("", page.content),
    ...(page.objects ?? []).map((o) => (typeof o === "string" ? o : stream(o.dict, o.stream))),
  ];
  let out = "%PDF-1.7\n";
  const offsets: number[] = [];
  bodies.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${bodies.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${bodies.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, "latin1"));
}
