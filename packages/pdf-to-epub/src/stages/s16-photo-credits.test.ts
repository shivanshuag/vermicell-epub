import { describe, expect, it } from "vitest";
import { run } from "../../test/lines.ts";
import type { Block, FigureBlock, Line, RawImage, Run } from "../types.ts";
import { inlinesText } from "./s14-headings.ts";
import { placePhotoCredits } from "./s16-photo-credits.ts";

const turned = (text: string, x: number, from: number, angle = 90): Run =>
  run(text, x, from, { size: 7, angle, width: 4 * text.length } as Partial<Run>);
const figure = (id: string, x: number, y: number, width: number, height: number) =>
  ({
    kind: "figure",
    id,
    pageIndex: 0,
    box: { x, y, width, height },
    imageId: id,
    width: 1,
    alt: "",
  }) as FigureBlock;
const place = (blocks: Block[], rotated: Run[], floats: never[] = []) => {
  const r = placePhotoCredits(blocks, [{ index: 0, rotated, floats }]);
  return {
    captions: r.blocks.map((b) => (b.kind === "figure" && b.caption ? inlinesText(b.caption) : "")),
    drops: r.drops.map((d) => d.text),
  };
};
const pair = () => [figure("a", 50, 50, 200, 150), figure("b", 50, 300, 200, 150)];

describe("W-1775 photo credits printed up the side of a picture", () => {
  it("stand under the picture they are drawn on, both lines of them", () => {
    const r = place(pair(), [
      turned("Photo: Ann Example,", 235, 190),
      turned("Example Agency", 243, 190),
    ]);
    expect(r.captions).toEqual(["Photo: Ann Example, Example Agency", ""]);
  });
  it("read downwards, the next line goes to the left", () => {
    const r = place(pair(), [
      turned("Foto: Ann Example,", 243, 60, -90),
      turned("Beispielbild", 235, 60, -90),
    ]);
    expect(r.captions[0]).toBe("Foto: Ann Example, Beispielbild");
  });
  // Three photos side by side, each credit up its own photo's left edge.
  const row = (n: number) =>
    [0, 1, 2].slice(0, n).map((i) => figure(`p${i}`, 50 + 190 * i, 50, 178, 134 + 10 * i));
  const beside = (name: string, i: number) => turned(`© ${name} Example`, 47 + 190 * i, 170);
  it("between two photos, go to the one whose edge they are set on, in any order", () => {
    const credits = [beside("Ann", 0), beside("Ben", 1), beside("Cat", 2)];
    const names = ["© Ann Example", "© Ben Example", "© Cat Example"];
    for (const order of [credits, [...credits].reverse()])
      expect(place(row(3), order).captions).toEqual(names);
    expect(place(row(2), credits.slice(0, 2)).captions).toEqual(names.slice(0, 2));
  });
  it("one for two photos stands once, where it is printed", () => {
    expect(place(row(2), [beside("Ann", 1)]).captions).toEqual(["", "© Ann Example"]);
    expect(place(row(3), [beside("Ann", 0)]).captions).toEqual(["© Ann Example", "", ""]);
  });
  it("above its photo, goes to that photo and not to the one over it", () => {
    const pile = [figure("a", 50, 50, 200, 150), figure("b", 50, 260, 200, 150)];
    // Its middle stands 5 pt over the lower photo and 55 pt under the upper one.
    expect(place(pile, [turned("© A. Hill", 60, 273)]).captions).toEqual(["", "© A. Hill"]);
  });
  it("drawn on one photo, both stay there, a larger one behind it or not", () => {
    const row = [figure("a", 60, 50, 178, 134), figure("b", 50, 40, 400, 300)];
    const two = [turned("© Ben Example", 80, 180), turned("© Ann Example", 200, 180)];
    expect(place(row, two).captions).toEqual(["© Ben Example © Ann Example", ""]);
  });
  it("up the page's edge, stand under its last picture", () => {
    expect(place(pair(), [turned("© Ann Example", 560, 700)]).captions).toEqual([
      "",
      "© Ann Example",
    ]);
  });
  it("go to the ledger where no picture is, or no name", () => {
    expect(place([], [turned("Photo: Ann Example", 560, 700)]).drops).toEqual([
      "Photo: Ann Example",
    ]);
    expect(place(pair(), [turned("Photos:", 560, 700)]).drops).toEqual(["Photos:"]);
  });
  it("are no axis title or other turned text (should not fire)", () => {
    const r = place(pair(), [turned("Height (km)", 45, 190), turned("Image quality", 45, 440)]);
    expect(r).toEqual({ captions: ["", ""], drops: [] });
  });

  it("looks at each picture once, however many pages have a credit", () => {
    // Work that grows with the pages, not with their square.
    const reads = (count: number) => {
      let n = 0;
      const blocks = Array.from({ length: count }, (_, i) =>
        Object.defineProperty(figure(`f${i}`, 50, 50, 200, 150), "pageIndex", {
          enumerable: true,
          get: () => {
            n++;
            return i;
          },
        }),
      );
      const pages = blocks.map((_, i) => ({
        index: i,
        rotated: [turned("Photo: A. Hill", 245, 190)],
        floats: [],
      }));
      expect(placePhotoCredits(blocks, pages).placed).toBe(count);
      return n;
    };
    expect(reads(80)).toBeLessThan(2.5 * reads(40));
  });
});

describe("W-1852 credits known by their shape, and credits with no picture", () => {
  const words = (id: string, pageIndex: number, text: string): Block => ({
    kind: "paragraph",
    id,
    pageIndex,
    box: { x: 50, y: 100, width: 300, height: 40 },
    content: [{ kind: "text", text }],
  });
  const photo = { id: "raw", box: { x: 0, y: 0, width: 420, height: 595 } } as RawImage;
  const pageOf = (index: number, rotated: Run[], images: RawImage[] = []) => ({
    index,
    rotated,
    floats: [],
    images,
    width: 420,
  });
  const texts = (blocks: Block[]) =>
    blocks.map((b) => (b.kind === "paragraph" ? inlinesText(b.content) : b.kind));

  it("a small line of a word, a colon and a name at a picture's edge, in any language", () => {
    for (const text of ["Visualisierung: hafen", "Rendu : Agence Exemple", "Фото: Иван Пример"]) {
      const r = placePhotoCredits(
        [figure("a", 50, 50, 200, 150)],
        [pageOf(0, [turned(text, 247, 190)], [photo])],
        10,
      );
      expect((r.blocks[0] as FigureBlock).caption).toEqual([{ kind: "text", text }]);
    }
  });
  it("not a licence line, an address, a line as large as the text, or one on every page", () => {
    const over = (text: string, extra: Partial<Run> = {}, pages = 1) =>
      placePhotoCredits(
        [],
        Array.from({ length: pages }, (_, i) =>
          pageOf(i, [{ ...turned(text, 412, 400), ...extra }], [photo]),
        ),
        10,
      ).blocks.length;
    expect(over("Rendering: Ann Example")).toBe(1);
    expect(over("Downloaded from: www.example.org")).toBe(0);
    expect(over("Licence: valid until 2031")).toBe(0);
    expect(over("Rendering: Ann Example", { size: 10 })).toBe(0);
    expect(over("Rendering: Ann Example", {}, 3)).toBe(0);
  });
  it("not a chapter's title or running head up the side of a page, in one run or more", () => {
    const text = "Round cities: flows of goods";
    const title = { ...words("h", 0, text), kind: "heading", level: 1 } as Block;
    const head = { text: text.toUpperCase(), furniture: "header" } as unknown as Line;
    const p = pageOf(1, [turned(text, 412, 400)], [photo]);
    const pic = () => ({ ...figure("a", 50, 50, 200, 150), pageIndex: 1 });
    const captions = (blocks: Block[], pages: Parameters<typeof placePhotoCredits>[1]) =>
      placePhotoCredits(blocks, pages, 10).blocks.flatMap((b) =>
        b.kind === "figure" && b.caption ? [inlinesText(b.caption)] : [],
      );
    expect(captions([pic()], [p])).toEqual([text]);
    expect(captions([title, pic()], [p])).toEqual([]);
    expect(captions([pic()], [{ ...pageOf(0, []), lines: [head] }, p])).toEqual([]);
    const two = () => {
      const runs = [turned("Round cities: ", 412, 400), turned("flows of goods", 412, 340)];
      (runs[1] as Run).baseline = 400 - (runs[0] as Run).width;
      return runs;
    };
    expect(captions([pic()], [pageOf(1, two(), [photo])])).toEqual([text]);
    expect(
      captions(
        [pic()],
        [1, 2, 3].map((i) => pageOf(i, two(), [photo])),
      ),
    ).toEqual([]);
  });
  it("W-2206: a running line's words at a picture's side, inside the page, are its credit", () => {
    const text = "Rendering: the harbour team";
    const foot = { text, furniture: "running-head" } as unknown as Line;
    const at = (x: number) =>
      placePhotoCredits(
        [{ ...figure("a", 50, 50, 200, 150), pageIndex: 1 }],
        [{ ...pageOf(0, []), lines: [foot] }, pageOf(1, [turned(text, x, 190)], [photo])],
        10,
      ).blocks[0] as FigureBlock;
    expect(at(247).caption).toEqual([{ kind: "text", text }]);
    // up the edge of the page it is the running line
    expect(at(412).caption).toBeUndefined();
  });
  it("with no picture in the book, is a line after the page's text and its sentence", () => {
    const blocks = [
      words("p1", 0, "The harbour was built by hand and"),
      words("p2", 1, "finished in a year."),
      words("p3", 1, "Then the ships came."),
    ];
    const r = placePhotoCredits(blocks, [pageOf(0, [turned("Photo: Ann Example", 412, 500)])], 10);
    expect(texts(r.blocks)).toEqual([
      "The harbour was built by hand and",
      "finished in a year.",
      "Photo: Ann Example",
      "Then the ships came.",
    ]);
    expect(r.drops).toEqual([]);
    expect(r.runs.size).toBe(1);
  });
  it("W-2025: never between the halves of a sentence, but after the facing page's caption", () => {
    const cut = {
      ...words("p1", 0, "Umkreisen sie sich, laufen Wellen durch die"),
      lines: [0, 1].map((i) => ({
        pageIndex: 0,
        size: 10,
        box: { x: 50, y: 100 + 12 * i, width: 300, height: 10 },
      })),
    } as unknown as Block;
    const head = { ...words("h", 1, "Aus der Forschung"), kind: "heading", level: 3 } as Block;
    const blocks = [
      cut,
      head,
      words("p2", 1, "Zwei Sterne umkreisen sich (Mitte)."),
      words("p3", 2, "Raumzeit fort."),
    ];
    const r = placePhotoCredits(blocks, [pageOf(0, [turned("Bild: Ann Example", 412, 500)])], 10);
    expect(r.blocks.map((b) => (b.id.startsWith("credit") ? "credit" : b.id))).toEqual([
      "p1",
      "h",
      "p2",
      "credit",
      "p3",
    ]);
  });
  it("W-2029: a letter-spaced credit is read in words, and an ordinary one keeps its spaces", () => {
    const set = (parts: Array<[string, number]>) => {
      let along = 400;
      const runs = parts.map(([text, gap]) => {
        along -= gap * 7;
        const r = turned(text, 412, along);
        along -= r.width;
        return r;
      });
      const r = placePhotoCredits([], [pageOf(0, runs, [photo])], 10);
      return texts(r.blocks)[0];
    };
    const spaced: Array<[string, number]> = [
      ["Fo", 0],
      ["t", 0.16],
      ["o:", 0.16],
      ["An", 0.42],
    ];
    spaced.push(["n", 0.16], ["E", 0.42], ["xa", 0.17], ["mple", 0.16]);
    expect(set(spaced)).toBe("Foto: Ann Example");
    const words: Array<[string, number]> = [
      ["Photo:", 0],
      ["Ann", 0.2],
      ["Example", 0.2],
    ];
    words.push(["for", 0.2], ["Example", 0.2], ["Agency", 0.3]);
    expect(set(words)).toBe("Photo: Ann Example for Example Agency");
  });
  it("a credit set in several runs accounts for each of them", () => {
    const runs = [turned("Photo: Ann ", 247, 190), turned("Example", 247, 140)];
    const width = (runs[0] as Run).width;
    (runs[1] as Run).baseline = 190 - width;
    const r = placePhotoCredits([figure("a", 50, 50, 200, 150)], [pageOf(0, runs, [photo])], 10);
    expect((r.blocks[0] as FigureBlock).caption).toEqual([
      { kind: "text", text: "Photo: Ann Example" },
    ]);
    expect(r.runs.size).toBe(2);
  });
});
