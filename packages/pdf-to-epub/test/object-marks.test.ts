import { describe, expect, it } from "vitest";
import { withoutObjectMarks } from "../src/extract/pdfjs.ts";
import { readPages } from "./pdf.ts";
import { rawPdf } from "./raw-pdf.ts";

// Codes 1 to 3 of the font: "a", "b" and the object replacement character.
const TO_UNICODE = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap
/CMapName /X def /CMapType 2 def
1 begincodespacerange <00> <FF> endcodespacerange
3 beginbfchar <01> <0061> <02> <0062> <03> <FFFC> endbfchar
endcmap end end`;
const FONT =
  "<< /Type /Font /Subtype /TrueType /BaseFont /Helvetica /FirstChar 1 /LastChar 3" +
  " /Widths [500 500 0] /ToUnicode 9 0 R >>";

describe("W-2036 the document's own object marks", () => {
  it("leaves them out of the text and keeps the words round them", async () => {
    const [page] = await readPages(
      rawPdf({
        content: "/Fm Do",
        resources: "/XObject << /Fm 7 0 R >>",
        objects: [
          {
            dict: "/Type /XObject /Subtype /Form /BBox [0 0 300 300] /Resources << /Font << /F9 8 0 R >> >>",
            stream: "BT /F9 12 Tf 40 200 Td <01020103> Tj ET BT /F9 12 Tf 40 150 Td <0302> Tj ET",
          },
          FONT,
          { dict: "", stream: TO_UNICODE },
        ],
      }),
    );
    expect((page?.items ?? []).map((i) => i.text)).toEqual(["aba", "b"]);
  });

  it("leaves other text as it is", () => {
    expect(withoutObjectMarks("￼One ￼two�")).toBe("One two�");
  });
});
