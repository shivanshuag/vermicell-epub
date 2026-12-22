import { describe, expect, it } from "vitest";
import { line } from "../../test/lines.ts";
import type { Block, ParagraphBlock } from "../types.ts";
import { usableTitle } from "./metadata.ts";
import { moveLicenceNotes, panelColumns } from "./s16-title.ts";
import { placeLinks } from "./s18-links.ts";

const para = (
  id: string,
  pageIndex: number,
  x: number,
  y: number,
  text: string,
): ParagraphBlock => ({
  id,
  kind: "paragraph",
  pageIndex,
  content: [{ kind: "text", text }],
  box: { x, y, width: 100, height: 10 },
  lines: [line(text, x, y + 8, { pageIndex })],
  small: true,
});
describe("W-1660 links to and from list markers", () => {
  it("links a citation to its item across a page turn and keeps a marker off other digits", () => {
    const cited = line("2", 40, 70, { pageIndex: 2 });
    const source = line("2", 50, 150);
    const list: Block = {
      id: "refs",
      kind: "list",
      pageIndex: 1,
      ordered: true,
      items: [
        { marker: "1.", content: [{ kind: "text", text: "First" }] },
        { marker: "2.", content: [{ kind: "text", text: "Second" }], lines: [cited] },
      ],
    };
    const blocks = [para("from", 0, 50, 142, "2"), para("other", 2, 50, 12, "2"), list];
    const out = placeLinks({
      blocks,
      pages: [
        {
          index: 0,
          lines: [source],
          links: [{ box: source.box, target: { pageIndex: 2, y: cited.box.y } }],
        },
        { index: 2, lines: [cited], links: [{ box: cited.box, target: { pageIndex: 0, y: 142 } }] },
      ],
    });
    expect(out.blocks[0]).toMatchObject({ content: [{ href: "#refs-item-2" }] });
    expect(out.blocks[1]).toEqual(blocks[1]);
    expect(out.blocks[2]).toMatchObject({
      items: [{}, { anchorId: "refs-item-2", markerHref: "#from" }],
    });
  });
  it("takes a complete figure label to the right caption", () => {
    const source = line("Figure 1", 50, 150);
    const blocks: Block[] = [
      para("from", 0, 50, 142, "Figure 1"),
      para("wrong", 1, 50, 20, "Table 1"),
      {
        kind: "figure",
        id: "plot",
        imageId: "pic",
        width: 1,
        alt: "",
        pageIndex: 1,
        caption: [{ kind: "text", text: "Figure 1. Rainfall" }],
      },
    ];
    expect(
      placeLinks({
        blocks,
        pages: [
          {
            index: 0,
            lines: [source],
            links: [{ box: source.box, target: { pageIndex: 1, y: 20 } }],
          },
        ],
      }).blocks[0],
    ).toMatchObject({ content: [{ href: "#plot" }] });
  });
});
describe("W-1661 and W-1662 pictured panels", () => {
  it("does not turn a pictured table with two linked cells into a link panel", () => {
    const panelLines = ["First site", "Second site", "Third row", "Fourth row", "Fifth row"].map(
      (s, i) => ({
        ...line(s, 50, 100 + 20 * i),
        float: "box",
      }),
    );
    const links = panelLines
      .slice(0, 2)
      .map((l, i) => ({ box: l.box, url: `https://example.com/${i}` }));
    const out = placeLinks({
      blocks: [
        {
          id: "box",
          kind: "figure",
          float: "figure",
          imageId: "img",
          width: 1,
          alt: "",
          pageIndex: 0,
        },
      ],
      pages: [{ index: 0, lines: [], links, panelLines }],
    });
    expect(out.blocks[0]).not.toHaveProperty("caption");
  });
  it("does not promote pieces of a wrapped web address to named links", () => {
    const panelLines = ["First site", "Images (https://example.com/", "1)"].map((s, i) => ({
      ...line(s, 50, 100 + 20 * i),
      float: "box",
    }));
    const links = panelLines
      .slice(0, 2)
      .map((l, i) => ({ box: l.box, url: `https://example.com/${i}` }));
    const out = placeLinks({
      blocks: [
        {
          id: "box",
          kind: "figure",
          float: "figure",
          imageId: "img",
          width: 1,
          alt: "",
          pageIndex: 0,
        },
      ],
      pages: [{ index: 0, lines: [], links, panelLines }],
    });
    expect(out.blocks[0]).not.toHaveProperty("caption");
  });
  it("retains separate links and unlinked contact text", () => {
    const panelLines = ["First site", "Second site", "Contact"].map((s, i) => ({
      ...line(s, 50, 100 + 20 * i),
      float: "box",
    }));
    const links = panelLines
      .slice(0, 2)
      .map((l, i) => ({ box: l.box, url: `https://example.com/${i}` }));
    const out = placeLinks({
      blocks: [
        {
          id: "box",
          kind: "figure",
          float: "figure",
          imageId: "img",
          width: 1,
          alt: "",
          pageIndex: 0,
        },
      ],
      pages: [{ index: 0, lines: [], links, panelLines }],
    });
    expect(out.external).toBe(2);
    expect(out.blocks[0]).toMatchObject({
      caption: [
        { href: links[0]?.url },
        { kind: "break" },
        { href: links[1]?.url },
        { kind: "break" },
        { text: "Contact" },
      ],
    });
  });
  it("reads the two labelled columns in order under their title", () => {
    const blocks: Block[] = [
      { ...para("title", 0, 100, 10, "Title"), role: "title" },
      {
        id: "strip",
        kind: "figure",
        float: "figure",
        imageId: "strip",
        width: 1,
        alt: "",
        pageIndex: 0,
        box: { x: 0, y: 30, width: 300, height: 10 },
      },
      para("right", 0, 190, 50, "Right"),
      para("left", 0, 5, 60, "Left"),
      {
        id: "panel",
        kind: "figure",
        imageId: "panel",
        width: 1,
        alt: "",
        pageIndex: 0,
        box: { x: 160, y: 100, width: 120, height: 70 },
        caption: [{ kind: "text", text: "Site", href: "https://example.com" }],
      },
    ];
    const labels = [line("One", 45, 35), line("Two", 200, 35)].map((l) => ({
      ...l,
      float: "strip",
    }));
    expect(panelColumns(blocks, labels).map((b) => b.id)).toEqual([
      "title",
      "strip",
      "left",
      "strip-right",
      "right",
      "panel",
    ]);
    expect(panelColumns([...blocks, para("span", 0, 100, 80, "Across")], labels)).toHaveLength(6);
    expect(usableTitle("Présentation PowerPoint")).toBeUndefined();
  });
  it("finishes a narrow copyright sidebar before the article", () => {
    const blocks = [
      para("start", 0, 0, 600, "© Reuse,"),
      para("title", 0, 150, 20, "Article"),
      para("continue", 1, 0, 20, "and reproduction."),
      para("body", 1, 150, 20, "Body"),
    ];
    expect(moveLicenceNotes(blocks).map((b) => b.id)).toEqual([
      "start",
      "continue",
      "title",
      "body",
    ]);
  });
});

it("uses the name on the icon's row instead of its earlier occurrence", () => {
  const url = "https://example.com/0000-0000-0000-000X";
  const name = para("name", 0, 40, 130, "Ada Bell");
  const same = para("same", 0, 40, 10, "Ada Bell");
  const lines = name.lines ?? [];
  const out = placeLinks({
    blocks: [same, name],
    pages: [{ index: 0, lines, links: [{ url, box: { x: 79, y: 130, width: 10, height: 10 } }] }],
  });
  expect(out.blocks[0]).toEqual(same);
  expect(out.blocks[1]).toMatchObject({ content: [{ href: url }] });
});
