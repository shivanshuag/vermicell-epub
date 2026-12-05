import { describe, expect, it } from "vitest";
import { narrowEpub } from "../src/index.ts";
import { makeEpub } from "./helpers.ts";

const wide = `<table id="t"><thead><tr><th>Step</th><th>Type</th><th>Communities</th><th>Intra-probability</th><th>Inter-probability</th></tr></thead><tbody><tr><td><p>One to sixteen</p></td><td>-</td><td>4</td><td>0.25</td><td>0.05</td></tr><tr><td><p>Seventeen</p></td><td>Event</td><td>4</td><td>0.15</td><td>0.05</td></tr></tbody></table>`;

describe("structure report", () => {
  it("is empty when no body changed, and the output is the same bytes every time", () => {
    const book = makeEpub({ chapters: ["<p>Plain text.</p>", "<p>More.</p>"] });
    const a = narrowEpub(book);
    expect(a.report.structure).toEqual([]);
    expect(narrowEpub(book).epub).toEqual(a.epub);
  });

  it("gives the same bytes for a rewritten book too", () => {
    const book = makeEpub({ chapters: ["<p>Before.</p>", wide] });
    expect(narrowEpub(book).epub).toEqual(narrowEpub(book).epub);
  });

  it("lists the changed document by spine place, with paths both ways", () => {
    const book = makeEpub({
      chapters: ["<p>Intro.</p>", `<div>a</div><p>Before.</p>${wide}<div>b</div><p>After.</p>`],
    });
    const { report } = narrowEpub(book);
    expect(report.structure).toHaveLength(1);
    const s = report.structure[0];
    expect(s?.fragment).toBe(2);
    expect(s?.path).toBe("OEBPS/ch2.xhtml");
    const to = new Map(s?.toNarrow.map((l) => [l.from, l]));
    // The table is replaced by a new block in the same place.
    expect(to.get("body/table")).toMatchObject({ to: "body/div[2]", kind: "gone" });
    // The div after it moved (one more div before it now), its content unchanged.
    expect(to.get("body/div[2]")).toMatchObject({ to: "body/div[3]", kind: "same" });
    // Paragraphs keep their paths: no link.
    expect(to.has("body/p[1]")).toBe(false);
    expect(to.has("body/p[2]")).toBe(false);
    // A cell's own paragraph moved into the row block, intact.
    const cellP = to.get("body/table/tbody/tr[1]/td[1]/p");
    expect(cellP?.kind).toBe("same");
    expect(cellP?.to.startsWith("body/div[2]/")).toBe(true);
    const back = new Map(s?.toStandard.map((l) => [l.from, l]));
    expect(back.get("body/div[2]")).toMatchObject({ to: "body/table", kind: "gone" });
    expect(back.get("body/div[3]")).toMatchObject({ to: "body/div[2]", kind: "same" });
    expect(back.get(cellP?.to as string)).toMatchObject({
      to: "body/table/tbody/tr[1]/td[1]/p",
      kind: "same",
    });
  });

  it("sends a cell without a paragraph of its own to the line that holds its text, both ways", () => {
    const book = makeEpub({ chapters: [`<p>Before.</p>${wide}`] });
    const s = narrowEpub(book).report.structure[0];
    const to = new Map(s?.toNarrow.map((l) => [l.from, l]));
    const cell = to.get("body/table/tbody/tr[2]/td[2]");
    expect(cell?.kind).toBe("gone");
    // Inside the table's block, not its start.
    expect(cell?.to.startsWith("body/div/")).toBe(true);
    const line = cell?.to as string;
    const back = new Map(s?.toStandard.map((l) => [l.from, l]));
    expect(back.get(line)).toMatchObject({ to: "body/table/tbody/tr[2]/td[2]", kind: "gone" });
    // Its row goes to the row's first content, not the table's start either.
    expect(to.get("body/table/tbody/tr[2]")?.to.startsWith("body/div/")).toBe(true);
  });

  it("leaves out documents changed only in attributes", () => {
    const book = makeEpub({ chapters: [`<div style="width: 2000px"><p>Wide box.</p></div>`] });
    const { report } = narrowEpub(book);
    expect(report.documentsChanged).toBe(1);
    expect(report.structure).toEqual([]);
  });
});
