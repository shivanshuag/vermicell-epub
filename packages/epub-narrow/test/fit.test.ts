import { describe, expect, it } from "vitest";
import { fitTablesXhtml, newFitStats, SIX_INCH_CHARS } from "../src/fit.ts";
import { longestWord } from "../src/tables.ts";

const table = (head: string[], rows: string[][]) =>
  `<table><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`)
    .join("")}</tbody></table>`;

const fit = (xhtml: string) => {
  const stats = newFitStats();
  return { html: fitTablesXhtml(xhtml, SIX_INCH_CHARS, stats), stats };
};

describe("fit pass (6-inch screen)", () => {
  it("measures a 6-inch line at 52 characters", () => {
    expect(SIX_INCH_CHARS).toBe(52);
  });

  it("keeps a table that fits on one line per cell, only marking it", () => {
    const { html, stats } = fit(
      table(
        ["Moon", "Diameter", "Mass"],
        [
          ["Phobos", "22.2", "1.07"],
          ["Deimos", "12.6", "1.5"],
        ],
      ),
    );
    expect(stats).toMatchObject({ tables: 1, fit: 1, wrapped: 0, small: 0, rows: 0 });
    expect(html).toContain('<table class="fit"><thead>');
    expect(html).not.toContain("colgroup");
  });

  it("gives a photo in a cell half the line, and an icon its own small width", () => {
    const text = "homes on pillars, four floors, between tall and older trees";
    const places = (img: string) =>
      table(
        ["Place", "Description", "View"],
        [
          ["Stop 1", text, img],
          ["Stop 2", text, img],
        ],
      );
    const photo = fit(places('<img src="a.jpg" alt="" data-kind="photo"/>'));
    const widths = [...photo.html.matchAll(/width:([\d.]+)%/g)].map((m) => Number(m[1]));
    expect(widths[2]).toBeGreaterThan(30);
    const icon = fit(places('<img src="a.png" alt=""/>'));
    const small = [...icon.html.matchAll(/width:([\d.]+)%/g)].map((m) => Number(m[1]));
    expect(small[2]).toBeLessThan(20);
  });

  it("breaks Chinese and Japanese cell text anywhere, not as one long word", () => {
    // Five columns of unspaced text, each cell 14 characters: one "word" each, 70 in all.
    const cell = "及查詢平臺中央通訊社工會網站";
    const { stats } = fit(table(["甲", "乙", "丙", "丁", "戊"], [[cell, cell, cell, cell, cell]]));
    expect(stats).toMatchObject({ tables: 1, wrapped: 1, rows: 0 });
  });

  it("breaks Thai, Lao, Khmer and Burmese phrases between letters, never before a sign", () => {
    expect(longestWord("สถานเอกอัครราชทูต")).toBeLessThan(5);
    expect(longestWord("ที่")).toBe(3);
    const cell = "สาธารณรัฐเช็กและสาธารณรัฐเฮลเลนิก";
    const { stats } = fit(
      table(
        ["ก", "ข"],
        [
          [cell, cell],
          [cell, cell],
        ],
      ),
    );
    expect(stats).toMatchObject({ tables: 1, wrapped: 1, rows: 0 });
  });

  it("wraps a table that fits only with its cells wrapped, at set column widths", () => {
    const prose = "a longer sentence of ordinary words that has to wrap in its cell";
    const { html, stats } = fit(
      table(
        ["Name", "Notes"],
        [
          ["Phobos", prose],
          ["Deimos", prose],
        ],
      ),
    );
    expect(stats).toMatchObject({ tables: 1, wrapped: 1 });
    expect(html).toContain('<table class="fit fit-wrap"><colgroup>');
    const widths = [...html.matchAll(/width:([\d.]+)%/g)].map((m) => Number(m[1]));
    expect(widths).toHaveLength(2);
    // The prose column gets most of the room; the widths fill the line.
    expect(widths[1]).toBeGreaterThan(widths[0] as number);
    expect(widths.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 0);
  });

  it("sets a table of short cells smaller when that is enough", () => {
    const head = ["Model", "P", "R", "F1", "Acc", "AUC", "MAE", "RMSE", "Time"];
    const row = (m: string) => [
      m,
      "0.912",
      "0.887",
      "0.899",
      "0.934",
      "0.951",
      "0.121",
      "0.233",
      "12.4",
    ];
    const { html, stats } = fit(table(head, [row("Baseline"), row("Ours"), row("Ours+")]));
    expect(stats).toMatchObject({ tables: 1, small: 1, rows: 0 });
    expect(html).toContain('class="fit fit-small');
    expect(stats.details[0]).toMatchObject({ columns: 9, as: "small" });
  });

  it("writes a wide table of prose cells as row blocks with header labels", () => {
    // Table 1 of a review paper: eight columns, sentences in most cells.
    const head = [
      "",
      "Modality",
      "Physics",
      "Application",
      "Advantages",
      "Disadvantages",
      "Sensitivity",
      "Specificity",
    ];
    const r1 = [
      "Examinations",
      "SBE",
      "Self-physical examination for detecting breast lesions",
      "Prescreening",
      "Increases public awareness",
      "No effect on mortality of breast cancer",
      "12%–14%",
      "–",
    ];
    const r2 = [
      "",
      "CBE",
      "Clinical breast examination for detecting breast lesions",
      "Prescreening",
      "Reduced breast cancer mortality",
      "Does not permit one to determine malignancy with assurance",
      "40%–69%",
      "86%–99%",
    ];
    const { html, stats } = fit(table(head, [r1, r2]));
    expect(stats).toMatchObject({ tables: 1, rows: 1 });
    expect(html).not.toContain("<table");
    expect(html).toContain('<p class="narrow-lead"><b>Examinations</b></p>');
    expect(html).toContain('<b class="narrow-label">Advantages:</b> Increases public awareness');
    expect(html).toContain('<b class="narrow-label narrow-repeat">Specificity:</b> 86%–99%');
  });

  it("marks a spanning header's words as a copy from its second label on", () => {
    const sentence = "a long sentence of words that must wrap";
    const html = fit(
      `<table><thead><tr><th>Task type</th><th colspan="3">Individual contributor</th><th colspan="3">Manager</th></tr><tr><th></th>${["Alpha", "Beta", "Gamma", "Alpha", "Beta", "Gamma"].map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${[
        1, 2,
      ]
        .map(
          (i) =>
            `<tr><td>Row ${i} ${sentence}</td>${"<td>12.5% of all the tasks</td>".repeat(6)}</tr>`,
        )
        .join("")}</tbody></table>`,
    ).html;
    expect(html).toContain('<b class="narrow-label">Individual contributor Alpha:</b>');
    expect(html).toContain(
      '<b class="narrow-label"><span class="narrow-repeat">Individual contributor</span> Beta:</b>',
    );
  });

  it("wraps a too-wide table with one data row instead (nothing to label)", () => {
    const head = Array.from({ length: 10 }, (_, i) => `Heading number ${i}`);
    const { html, stats } = fit(table(head, [head.map(() => "an ordinary value")]));
    expect(stats).toMatchObject({ tables: 1, wide: 1 });
    expect(html).toContain('<table class="fit fit-wrap"><colgroup>');
  });

  it("leaves layout tables, markup it cannot read and text without tables alone", () => {
    const layout = "<table><tr><td><p>Only a column.</p></td></tr></table>";
    expect(fit(layout).html).toBe(layout);
    const broken = "<table><tr><td>open";
    expect(fit(broken).html).toBe(broken);
    expect(fit("<p>No tables &amp; no change.</p>").html).toBe("<p>No tables &amp; no change.</p>");
  });

  it("keeps the rest of the fragment byte for byte", () => {
    const before =
      '<p class="x">Before&#160;it.</p>\n<aside epub:type="footnote" id="n1"><p>N</p></aside>\n';
    const { html } = fit(`${before}${table(["A", "B"], [["1", "2"]])}`);
    expect(html.startsWith(before)).toBe(true);
  });
});

it("keeps scoped measurement rows associated with their labels in cards", () => {
  const value = "0.12345678901234567890123456789012345";
  const markup =
    '<figure data-kind="table"><table><thead><tr><th>Item</th><th>Mass</th><th>Speed</th></tr></thead><tbody>' +
    ["A", "B"]
      .map((id) => `<tr><th scope="row">${id}</th><td>${value}</td><td>${value}</td></tr>`)
      .join("") +
    "</tbody></table></figure>";
  const { html } = fit(markup);
  expect(html).toContain('role="table"');
  expect(html.match(/role="rowheader"/g)).toHaveLength(2);
  expect(html.match(/role="cell"/g)).toHaveLength(4);
  expect(html.match(/Speed:/g)).toHaveLength(2);
});

it("retains the two row labels and blank variable positions in paired measurement cards", () => {
  const value = "0.12345678901234567890123456789012345";
  const markup =
    '<figure data-kind="table"><table><thead><tr><th></th><th colspan="2">Inputs</th><th></th><th colspan="2">Results</th></tr><tr><th>Group</th><th>One</th><th>Two</th><th>Method</th><th>Early</th><th>Late</th></tr></thead><tbody>' +
    ["A", "B"]
      .map(
        (mode) =>
          `<tr><th scope="row">1</th><td>√</td><td></td><th scope="row">${mode}</th><td>${value}</td><td>${value}</td></tr>`,
      )
      .join("") +
    "</tbody></table></figure>";
  const { html } = fit(markup);
  expect(html.match(/role="rowheader"/g)).toHaveLength(4);
  expect(html.match(/role="cell"/g)).toHaveLength(8);
  expect(html.match(/Two:/g)).toHaveLength(2);
});
