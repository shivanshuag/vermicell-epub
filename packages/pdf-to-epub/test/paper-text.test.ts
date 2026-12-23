import { describe, expect, it } from "vitest";
import { makePdf, readPages, textWidth } from "./pdf.ts";
import { type RawPage, rawPdf } from "./raw-pdf.ts";

const text = (page?: { items: Array<{ text: string }> }) =>
  (page?.items ?? []).map((i) => i.text).join(" ");

describe("W-1784 text in the paper's colour", () => {
  it("drops a word filled white on bare paper", async () => {
    const pdf = await makePdf([
      {
        texts: [
          { text: "Seen words here", x: 40, y: 100 },
          { text: "hidden", x: 40, y: 140, grey: 1 },
        ],
      },
    ]);
    const [page] = await readPages(pdf);
    expect(text(page)).toContain("Seen words here");
    expect(text(page)).not.toContain("hidden");
  });

  it("keeps the inked digits drawn after a white full stop", async () => {
    const lead = "clusters (Pt";
    const x = 40 + (await textWidth(lead, 11));
    const dot = await textWidth(".", 8);
    const pdf = await makePdf([
      {
        texts: [
          { text: lead, x: 40, y: 100 },
          // The white stop on the line, the digits drawn from the same point a little lower.
          {
            text: ".",
            x,
            y: 100,
            size: 6,
            grey: 1,
            runs: [{ text: "13", dx: 0, dy: 1.5, size: 7.5 }],
          },
          { text: ") are", x: x + dot + (await textWidth("13", 8)), y: 100 },
        ],
      },
    ]);
    const [page] = await readPages(pdf);
    expect(text(page)).toContain("13");
    expect(text(page)).not.toContain(".13");
    // It stands where its ink does: lower than the line and at its own size, as a script.
    const digits = (page?.items ?? []).find((i) => i.text.includes("13"));
    expect(digits?.baseline).toBeCloseTo(101.5, 1);
    expect(digits?.size).toBeCloseTo(7.5, 1);
  });
});

/** White words at (40, 150) to (100, 162) in PDF space, on whatever the case paints first. */
const WHITE = "BT 1 g /F1 12 Tf 40 150 Td (Whitewords) Tj ET";
const black = "BT 0 g /F1 12 Tf 40 250 Td (Seen words) Tj ET";
const shading =
  "<< /ShadingType 2 /ColorSpace /DeviceGray /Coords [0 0 300 0] /Function << /FunctionType 2 /Domain [0 1] /C0 [0] /C1 [0.2] /N 1 >> >>";

const read = async (page: RawPage) => text((await readPages(rawPdf(page)))[0]);

describe("W-1784 keeps white text on any ground it cannot rule out", () => {
  it("drops white words on bare paper", async () => {
    const t = await read({ content: `${black} ${WHITE}` });
    expect(t).toContain("Seen words");
    expect(t).not.toContain("Whitewords");
  });

  it("keeps them on a shading that paints the page (sh with no clip)", async () => {
    const t = await read({
      content: `/Sh1 sh ${black} ${WHITE}`,
      resources: "/Shading << /Sh1 7 0 R >>",
      objects: [shading],
    });
    expect(t).toContain("Whitewords");
  });

  it("keeps them on a rectangle filled with a pattern", async () => {
    const t = await read({
      content: `/Pattern cs /P1 scn 20 130 260 50 re f ${black} ${WHITE}`,
      resources: "/Pattern << /P1 8 0 R >>",
      objects: [shading, "<< /PatternType 2 /Shading 7 0 R >>"],
    });
    expect(t).toContain("Whitewords");
  });

  it("keeps them on a path drawn inside a form XObject", async () => {
    const t = await read({
      content: `q 1 0 0 1 20 130 cm /Fm1 Do Q ${black} ${WHITE}`,
      resources: "/XObject << /Fm1 7 0 R >>",
      objects: [
        {
          dict: "/Type /XObject /Subtype /Form /BBox [0 0 260 50]",
          stream: "0 g 0 0 260 50 re f",
        },
      ],
    });
    expect(t).toContain("Whitewords");
  });

  it("keeps them on a wide stroked line (a table's header band)", async () => {
    const t = await read({ content: `${black} 0 G 70 w 30 180 m 200 180 l S ${WHITE}` });
    expect(t).toContain("Whitewords");
  });

  it("keeps them on a large fill clipped to a rectangle under a transform", async () => {
    const t = await read({
      content: `q 2 0 0 2 10 60 cm 0 0 130 50 re W n 0 g -100 -100 600 600 re f Q ${black} ${WHITE}`,
    });
    expect(t).toContain("Whitewords");
  });

  it("keeps them on a dark inline image", async () => {
    const t = await read({
      content: `q 260 0 0 50 20 130 cm BI /W 2 /H 2 /CS /G /BPC 8 /F /AHx ID 00000000> EI Q ${black} ${WHITE}`,
    });
    expect(t).toContain("Whitewords");
  });

  it("keeps them on an inline image mask painted in black", async () => {
    const t = await read({
      content: `q 0 g 260 0 0 50 20 130 cm BI /W 8 /H 1 /IM true /BPC 1 /F /AHx ID 00> EI Q ${black} ${WHITE}`,
    });
    expect(t).toContain("Whitewords");
  });

  it("keeps them on an image mask painted in black", async () => {
    const t = await read({
      content: `q 0 g 260 0 0 50 20 130 cm /Im1 Do Q ${black} ${WHITE}`,
      resources: "/XObject << /Im1 7 0 R >>",
      objects: [
        {
          dict: "/Type /XObject /Subtype /Image /Width 8 /Height 1 /ImageMask true /BitsPerComponent 1",
          stream: "\u0000",
        },
      ],
    });
    expect(t).toContain("Whitewords");
  });

  it("keeps them under an annotation's appearance", async () => {
    const t = await read({
      content: `${black} ${WHITE}`,
      annots: "7 0 R",
      objects: [
        "<< /Type /Annot /Subtype /Square /Rect [20 130 280 180] /AP << /N 8 0 R >> >>",
        { dict: "/Type /XObject /Subtype /Form /BBox [0 0 260 50]", stream: "0 g 0 0 260 50 re f" },
      ],
    });
    expect(t).toContain("Whitewords");
  });

  it("keeps a white digit on a dark circle from a symbol font", async () => {
    const t = await read({
      content: `${black} BT 0 g /F2 40 Tf 40 140 Td (l) Tj ET BT 1 g /F1 20 Tf 48 148 Td (7) Tj ET`,
    });
    expect(t).toContain("7");
  });

  it("keeps inked words drawn over white ones after a form that set another font", async () => {
    // The form's font ends with its Q: the inked run is in the page's font again.
    const t = await read({
      content: `${black} ${WHITE} q /Fm1 Do Q BT 0.2 g 40 150 Td (Whitewords) Tj ET`,
      resources: "/XObject << /Fm1 7 0 R >>",
      objects: [
        {
          dict: "/Type /XObject /Subtype /Form /BBox [0 0 1 1] /Resources << /Font << /F2 5 0 R >> >>",
          stream: "BT /F2 9 Tf ET",
        },
      ],
    });
    expect(t).toContain("Whitewords");
  });

  it("keeps them drawn under a blend mode that shows white on white", async () => {
    const t = await read({
      content: `${black} q /GS1 gs ${WHITE} Q`,
      resources: "/ExtGState << /GS1 << /BM /Difference >> >>",
    });
    expect(t).toContain("Whitewords");
  });
});
