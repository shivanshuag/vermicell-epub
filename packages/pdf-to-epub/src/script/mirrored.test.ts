import { describe, expect, it } from "vitest";
import type { OutlineEntry } from "../types.ts";
import { readMirroredTitles } from "./mirrored.ts";

const entry = (title: string, children: OutlineEntry[] = []): OutlineEntry => ({ title, children });
const turned = (text: string) => [...text].reverse().join("");

describe("W-2133 bookmarks spelled backwards", () => {
  const page = ["עיקרי הדברים", "רקע כללי על הביטוח בישראל", "Annual report 2024"];

  it("reads a title from its right end when the book spells its words the other way", () => {
    const outline = [
      entry(turned("עיקרי הדברים"), [entry(`${turned("רקע כללי")} .1`)]),
      entry("Annual report"),
    ];
    expect(readMirroredTitles(outline, () => page)).toBe(2);
    expect(outline[0]?.title).toBe("עיקרי הדברים");
    expect(outline[0]?.children[0]?.title).toBe("1. רקע כללי");
    expect(outline[1]?.title).toBe("Annual report");
  });

  it("leaves a title the book spells the same way, or whose words it does not have", () => {
    const outline = [entry("רקע כללי"), entry("תוכן")];
    expect(readMirroredTitles(outline, () => page)).toBe(0);
    expect(outline.map((e) => e.title)).toEqual(["רקע כללי", "תוכן"]);
  });

  it("does not read the pages for an outline without right-to-left letters", () => {
    const pages = () => {
      throw new Error("read");
    };
    expect(readMirroredTitles([entry("Contents")], pages)).toBe(0);
  });
});
