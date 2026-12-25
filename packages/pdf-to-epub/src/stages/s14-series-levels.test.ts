import { describe, expect, it } from "vitest";
import type { Block, HeadingBlock } from "../types.ts";
import { evenSeries } from "./s14-series-levels.ts";

/** The levels after, of headings given as [level, title]. */
const even = (...heads: Array<[number, string]>) => {
  const blocks = heads.map(
    ([level, text], i): Block => ({
      kind: "heading",
      id: `h${i}`,
      pageIndex: i,
      box: { x: 0, y: 0, width: 1, height: 1 },
      level,
      content: [{ kind: "text", text }],
      navLabel: text,
      chapterStart: false,
      source: "style",
    }),
  );
  evenSeries(blocks, () => {});
  return blocks.map((b) => (b as HeadingBlock).level).join("");
};

describe("titles of one series (W-2190)", () => {
  it("stand on one level, and their sections move with them", () => {
    expect(
      even(
        [1, "Chapter One – Introduction"],
        [2, "Aims"],
        [2, "Chapter Two – Literature"],
        [3, "Surveys"],
        [1, "Chapter Three – Methods"],
        [2, "Interviews"],
        [1, "Chapter Four – Results"],
      ),
    ).toBe("1212121");
  });

  it("go up to the highest one, unless a part of the book holds them", () => {
    const [two, three, four] = ["Chapter 2", "Chapter 3", "Chapter 4"];
    expect(even([1, "Chapter 1"], [2, two], [2, three], [2, four])).toBe("1111");
    expect(
      even([1, "Part One"], [1, "Chapter 1"], [2, two], [1, "Part Two"], [2, three], [2, four]),
    ).toBe("122122");
  });

  it("are told from the numbers of an inner series", () => {
    expect(
      even(
        [1, "I. Persons"],
        [1, "II. Things"],
        [2, "I. Of Land"],
        [2, "II. Of Ships"],
        [1, "III. Actions"],
        [1, "IV. Courts"],
      ),
    ).toBe("112211");
  });

  it("are told from the parts of one of them, numbered without a title", () => {
    const later = ["II. The League", "III. A Case", "IV. The Valley", "V. The Pips"];
    expect(
      even(
        [1, "I. A Scandal"],
        [1, "II."],
        [1, "III."],
        ...later.map((t): [number, string] => [2, t]),
      ),
    ).toBe("1221111");
  });

  it("count a number without a title that fills a gap", () => {
    expect(
      even(
        [1, "I. Success"],
        [1, "II."],
        [1, "III. Rouge et Noir"],
        [1, "IV. Rouge Gagne"],
        [1, "V."],
        [1, "VI."],
        [1, "VII. Almost!"],
      ),
    ).toBe("1111111");
  });

  it("go on when a chapter in parts names itself again", () => {
    expect(
      even(
        [2, "Chapter VI: Judges"],
        [2, "Chapter VII: Politics"],
        [1, "Chapter VIII: The Constitution"],
        [2, "Part I"],
        [1, "Chapter VIII: The Constitution"],
        [2, "Part II"],
        [1, "Chapter IX: The People"],
      ),
    ).toBe("1112121");
  });

  it("stay as they are when only three", () => {
    expect(even([1, "Chapter 1"], [2, "Chapter 2"], [1, "Chapter 3"])).toBe("121");
  });
});

describe("a series inside a chapter of another one (W-2191)", () => {
  const chapters = (inner: Array<[number, string]>, k = 2) => {
    const all: Array<[number, string]> = [1, 2, 3, 4].map((n) => [1, `${"I".repeat(n)}. Title`]);
    all[3] = [1, "IV. Title"];
    all.splice(k, 0, ...inner);
    return even(...all);
  };

  it("stands one level below", () => {
    expect(
      chapters([
        [1, "A. Data"],
        [2, "Sources"],
        [1, "B. Model"],
      ]),
    ).toBe("1123211");
  });

  it("ends with the chapter, and a lone section goes with the others", () => {
    expect(
      even(
        [1, "I. Introduction"],
        [1, "II. Background"],
        [1, "A. Sparsity"],
        [1, "B. Execution"],
        [2, "III. Architecture"],
        [1, "A. Overview"],
        [2, "IV. Details"],
        [1, "A. Banks"],
        [2, "Prefetch"],
        [1, "B. Decoder"],
        [2, "V. Experiments"],
        [3, "Workload"],
        [3, "C. Area"],
        [3, "D. Energy"],
        [2, "VI. Conclusion"],
      ),
    ).toBe("112212123212221");
  });

  it("stays when another title closed the chapter, or no chapter follows", () => {
    expect(
      chapters([
        [1, "References"],
        [1, "A. Proofs"],
        [1, "B. Tables"],
      ]),
    ).toBe("1111111");
    expect(
      chapters(
        [
          [1, "A. Proofs"],
          [1, "B. Tables"],
        ],
        4,
      ),
    ).toBe("111111");
  });
});
