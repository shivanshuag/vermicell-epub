import { describe, expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import { cleanRuns } from "./s2-characters.ts";
import { buildLines } from "./s3-lines.ts";

const RTL = /[֐-ࣿ]/u;
/**
 * A printed row, from the left. A browser draws a right-to-left word letter by letter: each letter
 * is an item, 5 wide. "_" is a word space.
 */
function row(y: number, x: number, printed: string) {
  const items = [];
  for (const part of printed.match(/_|[֐-ࣿ]|[^_֐-ࣿ]+/gu) ?? []) {
    const width = part === "_" ? 4 : 5 * part.length;
    if (part !== "_") items.push(item(part, x, y, { dir: RTL.test(part) ? "rtl" : "ltr", width }));
    x += width;
  }
  return items;
}
const turned = (text: string) => [...text].reverse().join("");
const lines = (...rows: ReturnType<typeof row>[]) =>
  buildLines(cleanRuns(itemsPage(rows.flat())), 0).map((l) => `${l.dir} ${l.text}`);

describe("W-2130 rows of two directions", () => {
  const body = row(500, 60, turned("המשרד_פרסם_את_הדוח_השנתי_על_הביטוח"));

  it("reads a word right to left inside a line of another language", () => {
    expect(lines(row(100, 60, `The_word_${turned("שלום")}_means_peace`))).toEqual([
      "ltr The word שלום means peace",
    ]);
    expect(lines(row(100, 60, `The_words_${turned("שלום_עולם")}_are_a_greeting`))).toEqual([
      "ltr The words שלום עולם are a greeting",
    ]);
  });

  it("reads a line right to left on a right-to-left page, however long its foreign name", () => {
    const printed = `Quality_and_Safety_Division_${turned("אגף_איכות")}`;
    expect(lines(row(100, 60, printed), body)[0]).toBe("rtl אגף איכות Quality and Safety Division");
  });

  it("keeps a line of another language with one stray letter as it stands", () => {
    const printed = "The_forty_adviceة_offer_a_full_set_of_measures";
    expect(lines(row(100, 60, printed), body)[0]).toMatch(/^ltr The forty advice ?ة offer a full/);
  });

  it("keeps an address whole, with the words in it", () => {
    const address = `https://example.org/index?title=${turned("שלום")}&oldid=446`;
    const printed = `${address}_${turned("אוחזר_מתוך")}`;
    const read = "rtl אוחזר מתוך https://example.org/index?title=שלום&oldid=446";
    expect(lines(row(100, 60, printed), body)[0]).toBe(read);
    expect(lines(row(100, 60, printed)), "on a page of another language").toEqual([read]);
  });

  it("keeps a word set close to an address's end out of it", () => {
    const printed = `2015-07-20https://example.org/a.pdf${turned("שלום")}`;
    const read = "rtl שלום2015-07-20https://example.org/a.pdf";
    expect(lines(row(100, 60, printed), body)[0]).toBe(read);
  });

  it("keeps a list of notes drawn from its far end after its line", () => {
    const note = (text: string, x: number, width: number) =>
      item(text, x, 97, { size: 6, width, dir: "ltr" });
    const notes = [];
    for (let k = 0; k < 5; k++) {
      const x = 44 - 16 * k;
      notes.unshift(note("]", x, 3), note(String(24 + k), x + 3, 10), note("[", x + 13, 3));
    }
    const words = row(100, 60, turned("השנתי_על_הביטוח"));
    expect(lines(words, notes, body)[0]).toBe("rtl השנתי על הביטוח[24][25][26][27][28]");
  });

  it("leaves the end of a smaller line below a right-to-left one in its own line", () => {
    const small = (text: string, x: number, width: number) =>
      item(text, x, 101.5, { size: 7.5, width, dir: "ltr" });
    const read = lines(
      row(100, 170, turned("השנתי_על_הביטוח")),
      [small("Another report of the year", 40, 98), small("1986", 140, 13), small(").", 153, 4)],
      body,
    );
    expect(read.find((l) => l.includes("Another"))).toMatch(/of the year 1986/);
  });

  it("puts a letter raised with its vowel sign back on its word", () => {
    const word = row(100, 64, turned("نهائي"));
    const last = item("اً", 60, 97, { width: 4, dir: "rtl" });
    expect(lines(word, [last], body)[0]).toBe("rtl نهائياً");
  });

  it("parts two words by a narrow gap where their letters would join", () => {
    const pair = (first: string, gap: number) =>
      lines([
        item(first, 80, 100, { dir: "rtl", width: 14 }),
        item("الاطلاع", 80 - gap - 30, 100, { dir: "rtl", width: 30 }),
      ])[0];
    expect(pair("تم", 1.3)).toBe("rtl تم الاطلاع");
    expect(pair("تم", 0.3)).toBe("rtl تمالاطلاع");
    expect(pair("تر", 1.3), "a letter that never joins the next").toBe("rtl ترالاطلاع");
    const marked = (first: string, second: string) =>
      lines([
        item(first, 80, 100, { dir: "rtl", width: 14 }),
        item(second, 74.7, 100, { dir: "rtl", width: 4 }),
      ])[0];
    expect(marked("يوم", "اً"), "a last letter with its sign").toBe("rtl يوماً");
    expect(marked("نظَّ", "مه"), "a sign before the gap").toBe("rtl نظَّمه");
  });
});
