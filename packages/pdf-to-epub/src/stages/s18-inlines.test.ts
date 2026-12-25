import { describe, expect, it } from "vitest";
import { textPara } from "../../test/stream.ts";
import { blockText, repairMarkPieces } from "./s18-inlines.ts";

describe("W-1480 unmapped pieces of combining signs", () => {
  it("keeps the sign, spaces and punctuation and records each piece on its page", () => {
    const block = textPara("की गति�, फिर ไป ที่� มา", 2);
    block.content.push({ kind: "page", pageIndex: 3, label: "4" }, { kind: "text", text: "שֵֽ� ֽי" });
    const drops = repairMarkPieces([block, textPara("की गति बढ़ी। ไป ที่ บ้าน")]);
    expect(blockText(block)).toBe("की गति, फिर ไป ที่ มาשֵֽי");
    expect(drops.map((d) => [d.rule, d.pageIndex, d.text])).toEqual([
      ["W-1480", 2, "�"],
      ["W-1480", 2, "�"],
      ["W-1480", 3, "� ֽ"],
    ]);
  });

  it("reads a space inside a word (W-2097) as the space it stands for", () => {
    const block = textPara("ชาลีจั\u1680นทร์� มา");
    expect(repairMarkPieces([block, textPara("ชาลีจั นทร์ มา")])).toHaveLength(1);
    expect(blockText(block)).toBe("ชาลีจั\u1680นทร์ มา");
  });

  it("keeps a possible lost consonant even with a matching prefix or another context", () => {
    // The last consonant of दिन or กิน may have no mapping.
    const text = "एक दि� और ไป กิ� มา";
    const damaged = textPara(text);
    const intact = textPara("एक दिन और ไป กิน มา उस दि เรา กิ มา");
    expect(repairMarkPieces([damaged, intact])).toEqual([]);
    expect(blockText(damaged)).toBe(text);
  });

  it("keeps ambiguous words and ignores boundaries inside a styled word", () => {
    const ambiguous = textPara("वह जा� रहा है");
    const split = textPara("अ");
    split.content.push({ kind: "text", style: { bold: true }, text: "की गति� बनी" });
    const intact = textPara("वह जा रहा है। वह जान गया। की गति बनी");
    expect(repairMarkPieces([ambiguous, split, intact])).toEqual([]);
    expect(blockText(ambiguous)).toBe("वह जा� रहा है");
    expect(blockText(split)).toBe("अकी गति� बनी");
  });

  it("preserves possible missing letters and unlike marks", () => {
    const text = "מַ� ֽי वह�. क्� בַ�ַ בַ� ַ. गति �. ที่�x é�.";
    const block = textPara(text);
    expect(repairMarkPieces([block])).toEqual([]);
    expect(blockText(block)).toBe(text);
  });
});
