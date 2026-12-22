import { expect, it } from "vitest";
import { line, page, run } from "../../test/lines.ts";
import { referencePage } from "./s9-reference.ts";

function cards() {
  const images = [20, 200].map((y) => ({
    id: String(y),
    box: { x: 20, y, width: 350, height: 20 },
    pixelWidth: 700,
    pixelHeight: 40,
  }));
  const lines = images.flatMap(({ box }) => [
    line("Tools", 21, box.y + 35),
    ...[50, 70, 90, 110].map((dy) => {
      const y = dy + box.y;
      const key = run("Alt + H", 100, y);
      key.style.bold = true;
      const next = run("F2", 300, y);
      next.style.bold = true;
      return line("", 20, y, {
        runs: [run("S", 20, y), run("how", 25, y), key, run("Rename", 200, y), next],
      });
    }),
  ]);
  lines.push(line("- - - - -", 20, 180));
  return page(0, lines, { images });
}
it("pairs adjacent actions and keyboard inputs even when their columns share a line", () => {
  const p = cards();
  const result = referencePage(p);
  expect(result?.rule).toBe("W-1691");
  const blocks = result?.blocks.blocks;
  expect(blocks).toHaveLength(18);
  expect(blocks?.[1]).toMatchObject({
    content: [{ text: "Show " }, { text: "Alt + H", style: { keyboard: true } }],
  });
  expect(blocks?.[5]).toMatchObject({
    content: [{ text: "Rename " }, { text: "F2", style: { keyboard: true } }],
  });
  expect(p.lines.at(-1)?.furnitureRule).toBe("W-1691");
});
it("leaves unmatched text and dividers alone if the whole grid does not pair", () => {
  const p = cards();
  p.lines.push(line("Some extra material", 20, 350));
  expect(referencePage(p)).toBeUndefined();
  expect(p.lines.at(-2)?.furniture).toBeUndefined();
});
function form() {
  return page(
    0,
    [
      line("2.", 10, 30),
      line("Permission", 24, 30),
      line("Allow this", 30, 60),
      line("use", 30, 70),
      line("Code", 20, 100),
      line("–", 62, 114),
      line("Signature", 20, 155),
    ],
    {
      widgets: [
        { kind: "checkbox", box: { x: 16, y: 51, width: 10, height: 10 } },
        { kind: "text", box: { x: 20, y: 103, width: 40, height: 16 } },
        { kind: "text", box: { x: 70, y: 103, width: 50, height: 16 } },
        { kind: "signature", box: { x: 20, y: 160, width: 180, height: 20 } },
      ],
    },
  );
}
it("keeps continued options, code segments and signature spaces with their own labels", () => {
  const result = referencePage(form());
  expect(result?.rule).toBe("W-1690");
  expect(result?.blocks.blocks).toMatchObject([
    { content: [{ text: "2. Permission" }] },
    { content: [{ text: "Allow this use" }], fields: ["checkbox"] },
    { content: [{ text: "Code" }], fields: ["text", "–", "text"] },
    { content: [{ text: "Signature" }], fields: ["signature"] },
  ]);
});
it("requires printed labels for every control", () => {
  const p = form();
  p.widgets?.push({ kind: "signature", box: { x: 200, y: 400, width: 40, height: 50 } });
  expect(referencePage(p)).toBeUndefined();
});

it("leaves numbered calculation columns to table and heading detection", () => {
  const p = form();
  for (const y of [200, 220]) {
    const prompt = line("Deduction . . . .", 10, y);
    const number = line(String(y), 170, y);
    prompt.row = number.row = y;
    p.lines.push(prompt, number);
  }
  expect(referencePage(p)).toBeUndefined();
});
