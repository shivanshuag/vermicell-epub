import { expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import { cleanRuns } from "../stages/s2-characters.ts";
import { markInlinePictures } from "../stages/s3-inline-pictures.ts";
import { buildLines } from "../stages/s3-lines.ts";
import { keepUnreadFractions } from "./unread-fractions.ts";

function read(except = "") {
  const mark = (x: number, y: number) => ({ x, y, width: 4, height: 4, font: "math", marks: 2 });
  const ink = [
    mark(except === "not centred" ? 25 : 20, 90),
    { ...mark(25, 91), font: except === "mixed font" ? "body" : "math" },
    mark(31, 90),
    { ...mark(36, 91), marks: except === "different marks" ? 3 : 2 },
  ];
  if (except !== "one row") ink.push(mark(26, 101), mark(30, 102));
  const items = [
    item(
      except === "no punctuation" ? "Other text" : ". Other text",
      except === "gap" ? 50 : 40,
      except === "wrong line" ? 113 : 100,
    ),
  ];
  if (except === "text") items.unshift(item("a/b", 20, 100));
  const paths =
    except === "no bar"
      ? []
      : [{ box: { x: 20, y: 97, width: 20, height: 1 }, fill: true, stroke: false }];
  keepUnreadFractions(items, paths, ink);
  const lines = buildLines(cleanRuns(itemsPage(items)), 0);
  return { pictures: markInlinePictures(lines, 0, 0), lines };
}
it("keeps both rows of an unread fraction in the line before the period", () => {
  const { pictures, lines } = read();
  expect(pictures).toHaveLength(1);
  const picture = pictures[0] as (typeof pictures)[number];
  expect(picture.baseline).toBe(100);
  expect(picture.box.y).toBeLessThan(90);
  expect(picture.box.y + picture.box.height).toBeGreaterThan(106);
  expect(lines[0]?.text).toMatch(/^￹[^￻]+￻\. Other text$/u);
});
it.each([
  "one row",
  "no bar",
  "mixed font",
  "different marks",
  "no punctuation",
  "not centred",
  "wrong line",
  "text",
  "gap",
])("does not add a picture with %s", (reason) => {
  expect(read(reason).pictures).toHaveLength(0);
});
