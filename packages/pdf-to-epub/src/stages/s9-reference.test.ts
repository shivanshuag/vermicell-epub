import { expect, it } from "vitest";
import { line, page } from "../../test/lines.ts";
import { referencePage } from "./s9-reference.ts";

function splitForm(full = false, divider = true) {
  const rule = (x: number, y: number, width: number, height = 0) => ({
    box: { x, y, width, height },
    stroke: true,
    fill: false,
  });
  return page(
    0,
    [
      line("1a Select", 30, 50),
      line("2 Exemption", 310, 50),
      line("First", 40, 74),
      line("Code", 310, 74),
      line("1b Select", 30, 112),
      line("(Conditional)", 310, 112),
      line("Second", 40, 136),
      line("3 Next", 30, 170),
    ],
    {
      paths: [
        rule(20, 20, 380),
        rule(20, 90, 260),
        rule(280, 90, 20),
        rule(20, 150, 250),
        rule(270, 150, 130),
        ...(divider ? [rule(300, 20, 0, 130)] : []),
        ...(full ? [rule(300, 90, 100)] : []),
      ],
      widgets: [
        { kind: "checkbox", box: { x: 26, y: 65, width: 10, height: 10 } },
        { kind: "text", box: { x: 335, y: 65, width: 50, height: 10 } },
        { kind: "checkbox", box: { x: 26, y: 127, width: 10, height: 10 } },
        { kind: "text", box: { x: 66, y: 161, width: 85, height: 10 } },
      ],
    },
  );
}
const text = (p: ReturnType<typeof splitForm>) =>
  referencePage(p)?.blocks.blocks.map((b) => b.lines?.map((l) => l.text).join(" "));
it("reads through a partial divider before the neighboring field and its qualification (W-1690)", () => {
  const p = splitForm();
  expect(text(p)).toEqual([
    "1a Select",
    "First",
    "1b Select",
    "Second",
    "2 Exemption",
    "Code",
    "(Conditional)",
    "3 Next",
  ]);
  expect(referencePage(p)?.blocks.blocks[5]).toMatchObject({ fields: ["text"] });
});
it("keeps row order across a complete divider or an unconfirmed side column", () => {
  for (const p of [splitForm(true), splitForm(false, false)])
    expect(text(p)?.slice(0, 4)).toEqual(["1a Select", "First", "2 Exemption", "Code"]);
});
