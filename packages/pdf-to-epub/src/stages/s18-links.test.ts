// W-103 (link round): a citation link covers exactly the whole citation, on the right
// occurrence, however the run's glyph widths fall. Two-column papers had "[2<a>9],</a>",
// "(1<a>3)</a>" and "Aachen<a>,</a> Germany" before.

import { describe, expect, it } from "vitest";
import { line, run } from "../../test/lines.ts";
import { renderBlocks } from "../epub/xhtml.ts";
import type { Block, Inline, Line, ParagraphBlock } from "../types.ts";
import { anchorInBox, charWeight, placeLinks, snapAnchor } from "./s18-links.ts";

const para = (text: string): ParagraphBlock => ({
  kind: "paragraph",
  id: "a",
  pageIndex: 0,
  content: [{ kind: "text", text }],
  box: { x: 60, y: 140, width: 400, height: 40 },
});
const refs: Block = {
  kind: "paragraph",
  id: "r",
  pageIndex: 1,
  content: [{ kind: "text", text: "[29] A. Author." }],
  box: { x: 60, y: 100, width: 300, height: 12 },
};

/** A box over `from`…`to` (UTF-16, end exclusive) of a one-run line, by real proportional widths. */
function boxOver(l: Line, from: number, to: number, shift = 0) {
  const r = l.runs[0] as Line["runs"][number];
  // Glyph widths the PDF really has: digits 0.5 em, brackets and commas 0.3 em.
  const w = (c: string) => (/\d/.test(c) ? 5 : /[[\](),. ]/.test(c) ? 3 : 5.5);
  const xs = [...r.text].map(w);
  const at = (k: number) => r.x + xs.slice(0, k).reduce((a, b) => a + b, 0);
  return { x: at(from) + shift, y: 140, width: at(to) - at(from), height: 12 };
}

const linked = (content: Inline[]) =>
  content.filter((i) => i.kind === "text" && i.href).map((i) => (i as { text: string }).text);

function place(text: string, spans: Array<[number, number]>) {
  const r = run(text, 60, 150);
  // The run's real width, from the same proportional widths.
  const width = [...text].reduce(
    (a, c) => a + (/\d/.test(c) ? 5 : /[[\](),. ]/.test(c) ? 3 : 5.5),
    0,
  );
  const l = line(text, 60, 150, { runs: [{ ...r, width }], pageIndex: 0 });
  const out = placeLinks({
    blocks: [para(text), refs],
    pages: [
      {
        index: 0,
        lines: [l],
        links: spans.map(([a, b]) => ({ box: boxOver(l, a, b), target: { pageIndex: 1 } })),
      },
    ],
  });
  return linked((out.blocks[0] as ParagraphBlock).content);
}

describe("W-2572 printed DOI on a later page of a paragraph", () => {
  const printed = "https://doi.org/10.5678/New.Work";
  const wrong = "https://doi.org/10.1234/old-work";
  const text = `See ${printed}`;
  const width = [...text].reduce(
    (sum, c) => sum + (/\d/.test(c) ? 5 : /[[\](),. ]/.test(c) ? 3 : 5.5),
    0,
  );

  it.each([true, false])("checks later-page ambiguity (duplicate %s)", (duplicate) => {
    const first = line("First page.", 60, 150, { pageIndex: 0 });
    const second = line(text, 60, 150, {
      pageIndex: 1,
      runs: [{ ...run(text, 60, 150), width }],
    });
    const block: ParagraphBlock = {
      ...para("First page."),
      content: [
        { kind: "text", text: "First page. " },
        { kind: "page", pageIndex: 1, label: "2" },
        { kind: "text", text },
      ],
      lines: [first, second],
    };
    const result = placeLinks({
      blocks: [block],
      pages: [
        { index: 0, lines: [first], links: [] },
        {
          index: 1,
          lines: duplicate ? [second, line(printed, 60, 210, { pageIndex: 1 })] : [second],
          links: [{ box: boxOver(second, 4, text.length), url: wrong }],
        },
      ],
    });
    expect(result).toMatchObject({ addresses: 0, doiTargets: duplicate ? 0 : 1 });
    const content = (result.blocks[0] as ParagraphBlock).content;
    expect(content.find((part) => part.kind === "text" && part.href)).toMatchObject({
      text: printed,
      href: duplicate ? wrong : printed,
    });
  });
});

describe("W-103 citation links (link round)", () => {
  it("links the whole number in [29] and (13), not a character to the right", () => {
    const t = "as in dynamic networks [2, 29, 35]. Also (13) and [6, 22].";
    const span = (s: string) => {
      const i = t.indexOf(s);
      return [i, i + s.length] as [number, number];
    };
    expect(place(t, [span("29"), span("35"), span("13"), span("22")])).toEqual([
      "29",
      "35",
      "13",
      "22",
    ]);
  });
  it("finds the occurrence the link is on, not the first one in the block", () => {
    const t = "During COVID-19 the rate rose, Aachen, Germany [1].";
    const i = t.indexOf("[1]") + 1;
    expect(place(t, [[i, i + 1]])).toEqual(["1"]);
  });
  it("snaps to whole words and balanced brackets", () => {
    const s = "see [27], and 9], here";
    expect(s.slice(...(snapAnchor(s, 5, 9) as [number, number]))).toBe("[27]"); // "27]," takes its opener
    expect(s.slice(...(snapAnchor(s, 4, 7) as [number, number]))).toBe("[27]"); // "[27"
    expect(snapAnchor(s, 8, 9)).toBeUndefined(); // ","
    expect(s.slice(...(snapAnchor(s, 14, 17) as [number, number]))).toBe("9"); // "9],"
    const y = "in 1999 now";
    expect(y.slice(...(snapAnchor(y, 5, 7) as [number, number]))).toBe("1999"); // "99"
  });
  it("leaves outward-facing brackets with the surrounding text (W-1460)", () => {
    const snapped = (s: string, raw: string) => {
      const start = s.indexOf(raw);
      const span = snapAnchor(s, start, start + raw.length);
      return span && s.slice(...span);
    };
    expect(snapped("Fig. 3(c)", "3(")).toBe("3");
    expect(snapped("(year): Title", "): Title")).toBe("Title");
    expect(snapped("(term) [32]", ") [32")).toBe("[32]");
    expect(snapped("site (accessed today)", "site (")).toBe("site");
    expect(snapped("Fig. 3(c)", "3(c)")).toBe("3(c)");
    expect(snapped("(a)(b)", ")(")).toBeUndefined();
  });

  it.each([
    ["Fig.", "Table 4. Heights.", "Figure 3.", "#chart"],
    ["Fig.", "Fig. 4 Heights.", "Figure 3.", "#chart"],
    ["Fig.", "Figure 4. Heights.", "Fig. 3", "#chart"],
    ["Tab.", "Table 4. Heights.", "Table 3.", "#chart"],
    ["Fig.", "Figure 3. Heights.", "Figure 3.", "#panel"],
    ["Fig.", "Figure 4.1 Heights.", "Figure 3.", "#panel"],
    ["Fig.", "Figure 4b Heights.", "Figure 3.", "#panel"],
    ["Fig.", "Figure 4. Heights.", "Figure 3a.", "#panel"],
    ["Fig.", "Figure 4. Heights.", "Figure 5.", "#panel"],
    ["Fig.", "", "Figure 3.", "#panel"],
    ["Fig.", "Figure 4.", "Figure 3.", "#panel", true],
  ])(
    "redirects %s 3 from %s only with a matching attached caption (%s)",
    (kind, title, alternative, href, duplicate = false) => {
      const text = `${kind} 3`;
      const picture: Block = {
        kind: "figure",
        id: "panel",
        pageIndex: 1,
        imageId: "img",
        width: 1,
        alt: "",
        box: { x: 60, y: 340, width: 250, height: 80 },
        float: title.startsWith("Fig") ? "figure" : "table",
        caption: title ? [{ kind: "text", text: title }] : undefined,
      };
      const chart: Block = {
        ...picture,
        id: "chart",
        float: kind === "Fig." ? "figure" : "table",
        box: { x: 60, y: 70, width: 250, height: 100 },
        caption: [{ kind: "text", text: `${alternative} Results.` }],
      };
      const out = placeLinks({
        blocks: [para(text), chart, ...(duplicate ? [{ ...chart, id: "copy" }] : []), picture],
        pages: [
          {
            index: 0,
            lines: [line(text, 60, 150, { runs: [run(`${kind} `, 60, 150), run("3", 85, 150)] })],
            links: [
              { box: { x: 85, y: 140, width: 5, height: 12 }, target: { pageIndex: 1, y: 340 } },
            ],
          },
          { index: 1, lines: [], links: [] },
        ],
      });
      expect((out.blocks[0] as ParagraphBlock).content).toContainEqual({
        kind: "text",
        text: "3",
        href,
      });
    },
  );

  it("uses the figure number when a link overlaps a panel label (W-1460, W-1332)", () => {
    const text = "Fig. 1(c)";
    const runs = [run("Fig. ", 60, 150), run("1(", 85, 150), run("c)", 95, 150)];
    const fig: Block = {
      kind: "figure",
      pageIndex: 0,
      id: "fig",
      imageId: "img",
      width: 1,
      alt: "",
      caption: [{ kind: "text", text: "Figure 1. Results." }],
    };
    const out = placeLinks({
      blocks: [para(text), fig],
      pages: [
        {
          index: 0,
          lines: [line(text, 60, 150, { runs, pageIndex: 0 })],
          links: [
            { box: { x: 85, y: 140, width: 10, height: 12 }, target: { pageIndex: 0, y: 140 } },
          ],
        },
      ],
    });
    expect((out.blocks[0] as ParagraphBlock).content).toEqual([
      { kind: "text", text: "Fig. " },
      { kind: "text", text: "1", href: "#fig" },
      { kind: "text", text: "(c)" },
    ]);
  });

  it.each([
    ["Fig.", "table", "Table II. Measurements.", "#cap"],
    ["Table", "figure", "Fig. 2. Results.", "#cap"],
    ["Fig.", "figure", "", "#other"],
    ["Table", "table", "", "#other"],
  ] as const)("matches a separate %s caption beside a %s (W-1332)", (word, kind, title, href) => {
    const text = `${word} 2(a)`;
    const runs = [run(`${word} `, 60, 150), run("2(", 90, 150), run("a)", 100, 150)];
    const other: Block = {
      kind: "figure",
      float: kind,
      id: "other",
      pageIndex: 1,
      imageId: "img",
      width: 1,
      alt: "",
      caption: title ? [{ kind: "text", text: title }] : undefined,
    };
    const caption = { ...para(`${word} 2. Measurements.`), pageIndex: 1, id: "cap" };
    const out = placeLinks({
      blocks: [para(text), ...(word === "Fig." ? [other, caption] : [caption, other])],
      pages: [
        {
          index: 0,
          lines: [line(text, 60, 150, { runs, pageIndex: 0 })],
          links: [
            { box: { x: 90, y: 140, width: 10, height: 12 }, target: { pageIndex: 1, y: 140 } },
          ],
        },
      ],
    });
    expect((out.blocks[0] as ParagraphBlock).content).toEqual([
      { kind: "text", text: `${word} ` },
      { kind: "text", text: "2", href },
      { kind: "text", text: "(a)" },
    ]);
  });

  it.each([
    ["attached", "Figure 6. The result.", "pic"],
    ["other caption", "Figure 5. A different result.", "cap"],
    ["uncaptioned grid", "", "pic"],
  ])("keeps a figure link off the paragraph naming it (%s, W-1332)", (_, title, expected) => {
    const text = "Figure 6 shows the result.";
    const runs = [run("Figure ", 60, 150), run("6", 95, 150), run(" shows the result.", 100, 150)];
    const source = para(text);
    const picture: Block = {
      kind: "figure",
      id: "pic",
      pageIndex: 0,
      imageId: "img",
      width: 1,
      alt: "",
      float: title ? "figure" : "table",
      caption: title ? [{ kind: "text", text: title }] : undefined,
    };
    const caption = {
      ...para("Figure 6. The result."),
      id: "cap",
      box: { x: 60, y: 350, width: 200, height: 20 },
    };
    // A second mention earlier on the page must not hide the matching attached caption.
    const earlier: Block[] = title.startsWith("Figure 6")
      ? [
          { ...picture, id: "other", caption: [{ kind: "text", text: "Figure 4. Elsewhere." }] },
          {
            ...para("Figure 6 is discussed below."),
            id: "mention",
            box: { x: 60, y: 245, width: 200, height: 20 },
          },
        ]
      : [];
    const out = placeLinks({
      blocks: [source, ...earlier, picture, caption],
      pages: [
        {
          index: 0,
          lines: [line(text, 60, 150, { runs, pageIndex: 0 })],
          links: [
            { box: { x: 95, y: 140, width: 5, height: 12 }, target: { pageIndex: 0, y: 350 } },
          ],
        },
      ],
    });
    expect((out.blocks[0] as ParagraphBlock).content).toContainEqual({
      kind: "text",
      text: "6",
      href: `#${expected}`,
    });
  });

  it("completes overlapping citations only when the destinations agree (W-1460)", () => {
    // The first bracket in reading order is the rightmost glyph on the page.
    const text = "[2[]1";
    const runs = [
      run("[", 80, 150),
      run("2", 60, 150),
      run("[", 65, 150),
      run("]", 70, 150),
      run("1", 75, 150),
    ];
    const lines = [line(text, 60, 150, { runs, pageIndex: 0 })];
    const url = "https://example.org/notes";
    const linked = (other: string) => {
      const out = placeLinks({
        blocks: [para(text)],
        pages: [
          {
            index: 0,
            lines,
            links: [
              { box: { x: 60, y: 140, width: 10, height: 12 }, url },
              { box: { x: 70, y: 140, width: 15, height: 12 }, url: other },
            ],
          },
        ],
      });
      return (out.blocks[0] as ParagraphBlock).content
        .map((part) => (part.kind === "text" && part.href === url ? part.text : ""))
        .join("");
    };
    expect(linked(url)).toBe("2[]1");
    expect(linked("https://example.org/other")).toBe("2");
  });

  it("weights narrow and wide characters", () => {
    expect(charWeight(",")).toBeLessThan(charWeight("2"));
    expect(charWeight("W")).toBeGreaterThan(charWeight("i"));
    const l = line("ab [12] cd", 60, 150, { pageIndex: 0 });
    expect(anchorInBox([l], { x: 0, y: 0, width: 0, height: 0 })).toBeUndefined();
  });
});

describe("W-103 whole words and full stops (check round)", () => {
  it("links the whole word a line-end hyphen joined", () => {
    const text = "as in Edit-";
    const r = run(text, 60, 150);
    const width = [...text].reduce((a, c) => a + (/[[\](),. ]/.test(c) ? 3 : 5.5), 0);
    const l = line(text, 60, 150, { runs: [{ ...r, width }], pageIndex: 0 });
    const out = placeLinks({
      blocks: [para("as in Editing models"), refs],
      pages: [
        {
          index: 0,
          lines: [l],
          links: [{ box: boxOver(l, 6, 10), target: { pageIndex: 1 } }],
        },
      ],
    });
    expect(linked((out.blocks[0] as ParagraphBlock).content)).toEqual(["Editing"]);
  });

  it("leaves a sentence's full stop out of the link, but keeps an abbreviation's", () => {
    const s = "see Attention is all you need. Next";
    const end = s.indexOf(".") + 1;
    expect(s.slice(...(snapAnchor(s, 4, end) as [number, number]))).toBe(
      "Attention is all you need",
    );
    const t = "in Smith et al. 2020";
    expect(t.slice(...(snapAnchor(t, 3, 15) as [number, number]))).toBe("Smith et al.");
  });
});

describe("W-103 links in a table written as text (changed in WP-K2)", () => {
  const noteLink = (y: number, marker = "*", x = 80) => {
    const id = "grid";
    const box = { x: 80, y: 100, width: 180, height: 120 };
    const cells = [120, 150].map((at) => ({
      ...line("42*", 100, at),
      float: id,
      furniture: "float" as const,
    }));
    const note = {
      ...line(`${marker} Estimated`, 80, 205),
      float: id,
      furniture: "float" as const,
    };
    const rows = cells.map((l) => [{ content: [{ kind: "text" as const, text: l.text }] }]);
    const figure: Block = {
      kind: "figure",
      id,
      pageIndex: 0,
      width: 1,
      imageId: "",
      alt: "",
      float: "table",
      box,
      grid: { head: 0, rows, notes: [{ kind: "text", text: note.text }] },
    };
    const link = { box: boxOver(cells[1] as Line, 2, 3), target: { pageIndex: 0, x, y } };
    const out = placeLinks({
      blocks: [figure],
      pages: [
        {
          index: 0,
          lines: [...cells, note],
          links: [link],
          textFloats: new Set([id]),
          floats: [
            {
              id,
              pageIndex: 0,
              kind: "table",
              text: "",
              box,
              grid: { head: 0, rows: cells.map((l) => [{ lines: [l] }]), notes: [note] },
            },
          ],
        },
      ],
    });
    expect(figure.grid?.rows.flat().flatMap((c) => linked(c.content))).toEqual([]);
    return renderBlocks(out.blocks, { images: {} });
  };
  it("links just the annotated mark to the note below its table", () => {
    const html = noteLink(197);
    expect(html).toContain('<td>42*</td></tr><tr><td>42<a href="#grid-note">*</a></td>');
    expect(html).toContain('id="grid-note"');
    expect(html.match(/<a /g)).toHaveLength(1);
  });
  it("keeps the self-link guard for a table top, another column or another mark", () => {
    for (const html of [noteLink(105), noteLink(197, "†"), noteLink(197, "*", 240)]) {
      expect(html).not.toContain("grid-note");
      expect(html).not.toContain("<a ");
    }
  });

  it("links a word in a table cell when its float is a text table", () => {
    const cell = line("Reference", 100, 150, { pageIndex: 0 });
    cell.furniture = "float";
    cell.float = "float-p1-1";
    const figure: Block = {
      kind: "figure",
      id: "t",
      pageIndex: 0,
      imageId: "",
      alt: "",
      grid: { head: 0, rows: [[{ content: [{ kind: "text", text: "Reference" }] }]] },
      box: { x: 90, y: 130, width: 200, height: 40 },
    } as Block;
    const link = { box: { x: 100, y: 140, width: 45, height: 12 }, url: "https://example.org/" };
    const run = (textFloats?: Set<string>) =>
      placeLinks({
        blocks: [figure],
        pages: [{ index: 0, lines: [cell], links: [link], textFloats }],
      });
    const out = run(new Set(["float-p1-1"]));
    const grid = (out.blocks[0] as Block & { kind: "figure" }).grid;
    expect(linked(grid?.rows[0]?.[0]?.content ?? [])).toEqual(["Reference"]);
    // A float drawn as a picture: its lines are not linked as text.
    const drawn = (run().blocks[0] as Block & { kind: "figure" }).grid;
    expect(linked(drawn?.rows[0]?.[0]?.content ?? [])).toEqual([]);
  });
});

it("targets the complete numbered display when the equation label is inside the link", () => {
  const text = "Eq. (6)";
  const l = line(text, 60, 150, { width: 30 });
  const equation: Block = {
    kind: "figure",
    id: "display",
    pageIndex: 1,
    float: "equation",
    number: "6",
    imageId: "img",
    alt: "",
    width: 1,
    box: { x: 65, y: 260, width: 300, height: 50 },
  };
  function target(destinations: Block[]) {
    const out = placeLinks({
      blocks: [para(text), refs, ...destinations],
      pages: [{ index: 0, lines: [l], links: [{ box: l.box, target: { pageIndex: 1, y: 100 } }] }],
    });
    const first = (out.blocks[0] as ParagraphBlock).content[0];
    return first?.kind === "text" ? first.href : undefined;
  }
  expect(target([equation])).toBe("#display");
  expect(target([equation, { ...equation, id: "duplicate" }])).toBe("#r");
});

describe("W-1930 a link lands on its own line's text", () => {
  // Two references on one page whose addresses begin alike; the first lost its context.
  const url = (n: number) => `https://doi.org/10.1000/paper${n}`;
  const entry = (n: number, y: number, text: string) => {
    const l = line(text, 60, y, { pageIndex: 0 });
    return {
      l,
      block: { ...para(text), id: `e${n}`, box: l.box, lines: [l] } as ParagraphBlock,
    };
  };
  const at = (l: Line, from: number, to: number) => ({
    x: l.box.x + from * 5,
    y: l.box.y,
    width: (to - from) * 5,
    height: l.box.height,
  });
  const hrefs = (b: Block) =>
    (b as ParagraphBlock).content.flatMap((i) =>
      i.kind === "text" && i.href ? [[i.text, i.href]] : [],
    );

  it("puts it in the entry on the link's line, not the first one that reads the same", () => {
    const one = entry(1, 150, `A. ${url(1)}`);
    const two = entry(2, 170, `Bb. ${url(1)}`);
    // The second entry's text differs from its line (its number went to the marker).
    two.block.content = [{ kind: "text", text: url(1) }];
    const out = placeLinks({
      blocks: [one.block, two.block],
      pages: [
        {
          index: 0,
          lines: [one.l, two.l],
          links: [{ box: at(two.l, 4, 4 + url(1).length), url: url(2) }],
        },
      ],
    });
    expect(hrefs(out.blocks[0] as Block)).toEqual([]);
    expect(hrefs(out.blocks[1] as Block)).toEqual([[url(1), url(2)]]);
  });

  it("drops a link whose own line's text does not hold it, rather than misplace it", () => {
    const one = entry(1, 150, `A. ${url(1)}`);
    const two = entry(2, 170, `Bb. ${url(1)}`);
    two.block.content = [{ kind: "text", text: "Bb." }];
    const out = placeLinks({
      blocks: [one.block, two.block],
      pages: [
        {
          index: 0,
          lines: [one.l, two.l],
          links: [{ box: at(two.l, 4, 4 + url(1).length), url: url(2) }],
        },
      ],
    });
    expect(out.blocks.flatMap(hrefs)).toEqual([]);
  });

  it("lets several rectangles over one address, each longer, make one link", () => {
    const one = entry(1, 150, `A. ${url(1)}`);
    const n = url(1).length;
    const out = placeLinks({
      blocks: [one.block],
      pages: [
        {
          index: 0,
          lines: [one.l],
          links: [8, 16, n].map((k) => ({ box: at(one.l, 3, 3 + k), url: url(1) })),
        },
      ],
    });
    expect(hrefs(out.blocks[0] as Block)).toEqual([[url(1), url(1)]]);
  });
});

describe("W-1932 a destination lands on the entry its height names", () => {
  const words = "as shown [7].";
  const width = [...words].reduce(
    (a, c) => a + (/\d/.test(c) ? 5 : /[[\]. ]/.test(c) ? 3 : 5.5),
    0,
  );
  const source = line(words, 60, 150, { width });
  const link = (y: number) => ({
    box: boxOver(source, 10, 11),
    target: { pageIndex: 1, x: 60, y },
  });
  const cite = { ...para("as shown [7]."), box: source.box, lines: [source] } as ParagraphBlock;
  const go = (blocks: Block[], y: number) => {
    const out = placeLinks({
      blocks: [cite, ...blocks],
      pages: [{ index: 0, lines: [source], links: [link(y)] }],
    });
    const hit = (out.blocks[0] as ParagraphBlock).content.find((i) => i.kind === "text" && i.href);
    return { href: hit?.kind === "text" ? hit.href : undefined, blocks: out.blocks };
  };

  it("tells apart the entries cut from one paragraph, which keep its box", () => {
    const box = { x: 60, y: 92, width: 300, height: 60 };
    const cut = [100, 120, 140].map((y, k): Block => {
      const l = line(`Author ${k}. Title.`, 60, y, { pageIndex: 1 });
      return { ...para(l.text), id: `c${k}`, pageIndex: 1, box, lines: [l] };
    });
    expect(go(cut, 130).href).toBe("#c2");
  });

  it("goes to the item of a list, not to the whole list", () => {
    const items = [100, 120, 140].map((y, k) => {
      const text = `Author ${k}. Title.`;
      return {
        marker: `${k + 5}.`,
        content: [{ kind: "text", text }] as Inline[],
        lines: [line(text, 75, y, { pageIndex: 1 })],
      };
    });
    const list: Block = {
      kind: "list",
      id: "l",
      pageIndex: 1,
      ordered: true,
      items,
      box: { x: 60, y: 92, width: 300, height: 60 },
    } as Block;
    const out = go([list], 130);
    expect(out.href).toBe("#l-item-3");
    const placed = out.blocks[1];
    expect(placed?.kind === "list" && placed.items[2]?.anchorId).toBe("l-item-3");
    // Set nearer the entry above, it still goes to the item that prints the link's number.
    expect(go([list], 125).href).toBe("#l-item-3");
  });
});

describe("W-2092 a heading beside the entry a link names", () => {
  const cited = "as shown [117].";
  const source = line(cited, 60, 150);
  const at = cited.indexOf("[117]") * 5;
  const cite = { ...para(cited), box: source.box, lines: [source] } as ParagraphBlock;
  // The last entry of a list begun on the page before, then a heading.
  const list = {
    kind: "list",
    id: "l",
    pageIndex: 0,
    ordered: true,
    items: [
      { marker: "[116]", content: [], lines: [line("Earlier entry.", 75, 700)] },
      {
        marker: "[117]",
        content: [{ kind: "text", text: "Yuan. Codes." }],
        lines: [line("Yuan. Codes.", 75, 80, { pageIndex: 1 })],
      },
    ],
  } as unknown as Block;
  const heading = (text: string): Block =>
    ({
      kind: "heading",
      id: "h",
      pageIndex: 1,
      level: 1,
      content: [{ kind: "text", text }],
      box: { x: 60, y: 110, width: 200, height: 14 },
    }) as unknown as Block;
  const go = (text: string, x = 75) => {
    const link = {
      box: { ...source.box, x: source.box.x + at, width: 25 },
      target: { pageIndex: 1, x, y: 74 },
    };
    const out = placeLinks({
      blocks: [cite, list, heading(text)],
      pages: [{ index: 0, lines: [source], links: [link] }],
    });
    const hit = (out.blocks[0] as ParagraphBlock).content.find((i) => i.kind === "text" && i.href);
    return hit?.kind === "text" ? hit.href : undefined;
  };

  it("goes to the entry, not to the heading under it", () => {
    expect(go("A Circuit notation")).toBe("#l-item-2");
  });

  it("goes to an entry set in from the margin the link leads to", () => {
    expect(go("References", 45)).toBe("#l-item-2");
    expect(go("References", 20)).toBe("#h");
  });

  it("stays on a heading that the link names", () => {
    expect(go("117 Circuit notation")).toBe("#h");
  });
});

describe("W-1935 a link in a note stays in the note", () => {
  const url = "https://law.example/acts/8";
  const body = line("The Shore Act 2018 set a duty on the towns.37", 60, 100);
  const foot = line("37 Shore Act 2018, s86", 60, 700);
  const note: Block = {
    kind: "note",
    id: "fn-1",
    noteId: "fn-1",
    pageIndex: 0,
    marker: "37",
    content: [{ kind: "text", text: "Shore Act 2018, s86" }],
    lines: [foot],
  };
  const text: ParagraphBlock = { ...para(body.text), box: body.box, lines: [body] };
  const go = (l: Line, words: string) => {
    const from = l.text.indexOf(words);
    const box = { ...l.box, x: l.box.x + from * 5, width: words.length * 5 };
    const link = { box, url };
    const out = placeLinks({
      blocks: [text, note],
      pages: [{ index: 0, lines: [body, foot], links: [link] }],
    });
    return out.blocks.map((b) =>
      b.kind === "paragraph" || b.kind === "note"
        ? b.content.flatMap((i) => (i.kind === "text" && i.href ? [i.text] : []))
        : [],
    );
  };

  it("links the note's words, not the same words in the text above", () => {
    expect(go(foot, "Shore Act 2018")).toEqual([[], ["Shore Act 2018"]]);
  });

  it("leaves the note alone when the link lies in the text", () => {
    expect(go(body, "Shore Act 2018")).toEqual([["Shore Act 2018"], []]);
  });
});

describe("W-1930 links whose place is easily missed", () => {
  const over = (l: Line, words: string) => {
    const from = l.text.indexOf(words);
    return { ...l.box, x: l.box.x + from * 5, width: words.length * 5 };
  };

  it("finds the words in a run-in heading cut from the line's paragraph", () => {
    const l = line("S1 Fig. Runs. Plots of each run", 60, 100);
    const text = (t: string): Inline[] => [{ kind: "text", text: t }];
    const heading = {
      kind: "heading",
      id: "h",
      pageIndex: 0,
      level: 2,
      content: text("S1 Fig. Runs."),
    };
    const rest = { ...para("Plots of each run"), box: l.box, lines: [l] };
    const out = placeLinks({
      blocks: [heading as Block, rest],
      pages: [
        { index: 0, lines: [l], links: [{ box: over(l, "S1 Fig"), url: "https://a.example/s1" }] },
      ],
    });
    const h = out.blocks[0];
    expect(h?.kind === "heading" && linked(h.content)).toEqual(["S1 Fig"]);
  });

  it("keeps a second link on one address off a title that reads the same", () => {
    const url = "https://a.example/on-the-shore";
    const title = line("Lee, A. On the shore. Available at", 60, 100);
    const address = line(url, 60, 112);
    const block = { ...para(`${title.text} ${url}`), box: title.box, lines: [title, address] };
    const out = placeLinks({
      blocks: [block],
      pages: [
        {
          index: 0,
          lines: [title, address],
          links: [
            { box: address.box, url },
            { box: { ...over(address, "on-the-shore"), height: address.box.height * 2 }, url },
          ],
        },
      ],
    });
    expect(linked((out.blocks[0] as ParagraphBlock).content)).toEqual([url]);
  });

  // A title set over two lines, each its own row, and the citation that repeats it in one piece.
  const rows = [line("Tides of the long", 60, 100), line("northern shore", 60, 124)];
  const cited = "Lee A (2018) Tides of the long northern shore.";
  const beside = line(cited, 60, 300);
  const verse = {
    kind: "verse",
    id: "t",
    pageIndex: 0,
    rows: rows.map((r) => [{ kind: "text", text: r.text }]),
    lines: rows,
  } as unknown as Block;
  const title = (blocks: Block[]) => {
    const box = { x: 60, y: rows[0]?.box.y ?? 0, width: 200, height: 24 + 12 };
    return placeLinks({
      blocks,
      pages: [
        { index: 0, lines: [...rows, beside], links: [{ box, url: "https://a.example/full" }] },
      ],
    }).blocks.map((b) => (b.kind === "paragraph" ? linked(b.content) : []));
  };
  const citation = (id: string) => ({ ...para(cited), id, box: beside.box, lines: [beside] });

  it("keeps the link of long words that no single row holds, where they stand once", () => {
    expect(title([verse, citation("c1")])).toEqual([[], ["Tides of the long northern shore"]]);
  });

  it("drops it where those words stand twice", () => {
    expect(title([verse, citation("c1"), citation("c2")])).toEqual([[], [], []]);
  });

  it("puts a note's number on the number, not inside a longer one", () => {
    // The numbers stand in the margin as lines of their own: "6", then "7".
    const six = line("6", 60, 100);
    const seven = line("7", 60, 112);
    const text = "Cole, B. Tides. https://a.example/5679";
    const own = line(text, 80, 112);
    const block = { ...para(`${text} 7 Dunn, C.`), box: own.box, lines: [own, seven] };
    const out = placeLinks({
      blocks: [block],
      pages: [
        {
          index: 0,
          lines: [six, seven, own],
          links: [{ box: seven.box, url: "https://a.example/back" }],
        },
      ],
    });
    const content = (out.blocks[0] as ParagraphBlock).content;
    expect(linked(content)).toEqual(["7"]);
    expect(content[0]).toEqual({ kind: "text", text: `${text} ` });
  });
});

describe("W-2027 a link and an inline picture's mark", () => {
  const mark = "\uFFF9m9-1\uFFFA3 x\uFFFB";
  const words = "the goal ";
  const place = (from: number, to: number, content = `${words}${mark} holds`) => {
    const l = line(content, 60, 150, {
      pageIndex: 0,
      runs: [
        { ...run(words, 60, 150), width: 45 },
        { ...run(mark, 105, 150), width: 20, gapBefore: "none" },
        { ...run(" holds", 125, 150), width: 30, gapBefore: "none" },
      ],
    });
    const box = { x: from, y: 140, width: to - from, height: 12 };
    const out = placeLinks({
      blocks: [para(content), refs],
      pages: [{ index: 0, lines: [l], links: [{ box, target: { pageIndex: 1 } }] }],
    });
    return linked((out.blocks[0] as ParagraphBlock).content);
  };
  it("takes the picture whole when it covers it, or leaves it", () => {
    expect(place(105, 125)).toEqual([mark]);
    expect(place(105, 122)).toEqual([mark]);
    expect(place(105, 109)).toEqual([]);
    expect(place(122, 155)).toEqual(["holds"]);
  });
  it("never lands on the words inside a mark", () => {
    const l = line("3", 60, 150, { pageIndex: 0 });
    const out = placeLinks({
      blocks: [para(`goal ${mark}`), refs],
      pages: [{ index: 0, lines: [l], links: [{ box: l.box, target: { pageIndex: 1 } }] }],
    });
    expect(linked((out.blocks[0] as ParagraphBlock).content)).toEqual([]);
  });
});

describe("W-2076 a link on a number before a hyphen read from its outline", () => {
  const place = (readHyphen: boolean) => {
    const text = "Figure 4-3 reveals that the models fall short";
    const l = { ...line(text, 60, 150, { pageIndex: 0 }), ...(readHyphen ? { readHyphen } : {}) };
    // the rectangle ends with the 4
    const box = { x: 60, y: 140, width: 42, height: 12 };
    const out = placeLinks({
      blocks: [{ ...para(text), lines: [l] } as Block, refs],
      pages: [{ index: 0, lines: [l], links: [{ box, target: { pageIndex: 1 } }] }],
    });
    return linked((out.blocks[0] as ParagraphBlock).content);
  };
  it("ends at the hyphen, as at the comma that stood for it", () => {
    expect(place(true)).toEqual(["Figure 4"]);
  });
  it("is left as it was where the hyphen was the file's own", () => {
    expect(place(false)).toEqual([]);
  });
});

describe("W-1905 a link over a list item's number and words", () => {
  it("is on the item's words, the number being its marker", () => {
    const text = "III. Of the talk";
    const l = line(text, 60, 150, { pageIndex: 0 });
    const item = {
      marker: "III.",
      content: [{ kind: "text", text: "Of the talk they had" }],
      lines: [l],
    };
    const list = { kind: "list", id: "a", pageIndex: 0, ordered: true, items: [item], lines: [l] };
    const place = (block: unknown) =>
      placeLinks({
        blocks: [block as Block, refs],
        pages: [{ index: 0, lines: [l], links: [{ box: l.box, target: { pageIndex: 1 } }] }],
      }).blocks[0];
    const hrefs = (b: unknown) =>
      linked((b as { items: Array<{ content: Inline[] }> }).items[0]?.content ?? []);
    expect(hrefs(place(list))).toEqual(["Of the talk"]);
    // Another item's number is not taken off.
    expect(hrefs(place({ ...list, items: [{ ...item, marker: "IV." }] }))).toEqual([]);
  });
});

describe("W-1908 a figure named with its panels", () => {
  const go = (caption: string) => {
    const text = "are quite small Fig. 2(b)";
    const l = line(text, 60, 150, { pageIndex: 0 });
    const from = text.indexOf("Fig");
    const r = run(text, 60, 150);
    const box = { ...l.box, x: r.x + (r.width * from) / text.length };
    const figure: Block = {
      kind: "figure",
      id: "f",
      pageIndex: 1,
      box: { x: 60, y: 300, width: 300, height: 200 },
      caption: [{ kind: "text", text: caption }],
    } as unknown as Block;
    const out = placeLinks({
      blocks: [para(text), refs, figure],
      pages: [
        { index: 0, lines: [l], links: [{ box, target: { pageIndex: 1, y: 100 } }] },
        { index: 1, lines: [], links: [] },
      ],
    });
    return (out.blocks[0] as ParagraphBlock).content.flatMap((i) =>
      i.kind === "text" && i.href ? [i.href] : [],
    );
  };
  it("goes to the figure of that number, not to the paragraph near its destination", () => {
    expect(go("Figure 2. Two networks.")).toEqual(["#f"]);
    expect(go("Figure 3. Two networks.")).toEqual(["#r"]);
  });
});

describe("W-1332 second endpoint of a figure range", () => {
  it.each([
    ["Figures 1–", "Figure 3. Result.", "#pic"],
    ["Tabs. 1 – ", "Table 3. Result.", "#pic"],
    ["Eq. 1–", "Figure 3. Result.", "#other"],
    ["Figure 1–", "Figure 3. Result.", "#other"],
    ["Figures 1–", "Table 3. Result.", "#other"],
    ["Figures 1–", "Figure 30. Result.", "#other"],
    ["Figures 1–", "Figure 3.1. Result.", "#other"],
    ["Tables 1-", "Table 3. Result.", "#other"],
  ])("checks %s against %s", (before, title, href) => {
    const text = `${before}3`;
    const picture: Block = {
      kind: "figure",
      id: "pic",
      pageIndex: 1,
      imageId: "img",
      width: 1,
      alt: "",
      float: title.startsWith("Table") ? "table" : "figure",
      caption: [{ kind: "text", text: title }],
      box: { x: 45, y: 50, width: 200, height: 100 },
    };
    const other = {
      ...para("Next section"),
      id: "other",
      pageIndex: 1,
      box: { x: 45, y: 205, width: 230, height: 18 },
    };
    const l = line(text, 60, 150, {
      runs: [run(before, 60, 150, { width: 65 }), run("3", 125, 150)],
    });
    const out = placeLinks({
      blocks: [para(text), picture, other],
      pages: [
        {
          index: 0,
          lines: [l],
          links: [
            { box: { x: 125, y: 140, width: 5, height: 12 }, target: { pageIndex: 1, y: 212 } },
          ],
        },
      ],
    });
    expect((out.blocks[0] as ParagraphBlock).content.at(-1)).toMatchObject({
      text: before.endsWith("-") ? "1-3" : "3",
      href,
    });
  });
  it("does not invent a link on an unannotated endpoint beside a different numbered figure", () => {
    const text = "Figures 1–3";
    const l = line(text, 60, 150, {
      runs: [run("Figures ", 60, 150, { width: 40 }), run("1", 100, 150), run("–3", 105, 150)],
    });
    const picture: Block = {
      kind: "figure",
      id: "pic",
      pageIndex: 1,
      imageId: "img",
      width: 1,
      alt: "",
      float: "figure",
      caption: [{ kind: "text", text: "Figure 1. Start." }],
      box: { x: 45, y: 50, width: 200, height: 100 },
    };
    const out = placeLinks({
      blocks: [para(text), picture],
      pages: [
        {
          index: 0,
          lines: [l],
          links: [
            { box: { x: 100, y: 140, width: 5, height: 12 }, target: { pageIndex: 1, y: 55 } },
          ],
        },
      ],
    });
    const inline = (out.blocks[0] as ParagraphBlock).content;
    expect(linked(inline)).toEqual(["1"]);
    expect(inline.at(-1)).toMatchObject({ text: "–3" });
  });
});

it("routes a plural figure label and its first number together to the caption", () => {
  const text = "Figs. 6, 7";
  const picture: Block = {
    kind: "figure",
    id: "plot",
    pageIndex: 0,
    imageId: "img",
    width: 1,
    alt: "",
    float: "figure",
    caption: [{ kind: "text", text: "Figure 6. Data." }],
  };
  const out = placeLinks({
    blocks: [para(text), picture],
    pages: [
      {
        index: 0,
        lines: [line(text, 60, 150)],
        links: [
          { box: { x: 60, y: 140, width: 35, height: 12 }, target: { pageIndex: 0, y: 150 } },
        ],
      },
    ],
  });
  expect((out.blocks[0] as ParagraphBlock).content).toContainEqual({
    kind: "text",
    text: "Figs. 6",
    href: "#plot",
  });
});

it.each(["4.2", "4.20", "4.2a"])(
  "resolves a dotted self-reference only to an exact caption %s",
  (label) => {
    const l = line("See Figure 4.2", 60, 150, {
      runs: [run("See Figure ", 60, 150, { width: 50 }), run("4.2", 110, 150, { width: 15 })],
    });
    const pic: Block = {
      kind: "figure",
      id: "pic",
      pageIndex: 0,
      imageId: "img",
      width: 1,
      alt: "",
      float: "figure",
      caption: [{ kind: "text", text: `Figure ${label}. Diagram` }],
      box: { x: 45, y: 15, width: 200, height: 75 },
    };
    const out = placeLinks({
      blocks: [pic, para("See Figure 4.2")],
      pages: [
        {
          index: 0,
          lines: [l],
          links: [
            { box: { x: 110, y: 140, width: 15, height: 12 }, target: { pageIndex: 0, y: 172 } },
          ],
        },
      ],
    });
    expect(
      (out.blocks[1] as ParagraphBlock).content.some((i) => i.kind === "text" && i.href === "#pic"),
    ).toBe(label === "4.2");
  },
);
