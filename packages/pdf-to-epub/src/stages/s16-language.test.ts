import { describe, expect, it } from "vitest";
import type { Block } from "../types.ts";
import { bookLanguage, detectLanguage } from "./s16-language.ts";

const block = (kind: "paragraph" | "list", text: string) =>
  kind === "paragraph"
    ? ({ kind, content: [{ kind: "text", text }] } as unknown as Block)
    : ({ kind, items: [{ content: [{ kind: "text", text }] }] } as unknown as Block);
const para = (text: string) => block("paragraph", text);

const GERMAN =
  "Die Geschichte der Stadt ist auch eine Geschichte der Menschen, die in ihr gelebt haben und mit der Zeit nicht nur das Bild der Straßen, sondern auch das der Häuser verändert haben. ";
const FRENCH =
  "La ville est aussi une histoire des gens qui ont vécu dans ses rues et qui, avec le temps, ont changé non pas une fois mais plusieurs fois la forme de leurs maisons et de la place. ";
const SPANISH =
  "La historia de la ciudad es también una historia de los que han vivido en ella y que con el tiempo no han cambiado solo la forma de las calles sino también la de sus casas. ";

describe("W-2134 the language of a book", () => {
  it("tells Persian and Urdu from Arabic by the letters Arabic does not have", () => {
    expect(detectLanguage("این گزارش درباره پژوهش های تازه در ایران و جهان است").language).toBe(
      "fa",
    );
    expect(
      detectLanguage("یہ رپورٹ ملک کی معیشت کے بارے میں ہے اور اس میں ٹیکس بھی ہیں").language,
    ).toBe("ur");
    expect(detectLanguage("هذا التقرير عن الاقتصاد في العالم العربي خلال السنة").language).toBe(
      "ar",
    );
  });

  it("does not take Chinese that names Japanese songs for Japanese", () => {
    const chinese = "这是动画的主题曲，歌手的声音很好，我们的朋友都喜欢她的歌";
    expect(detectLanguage(`${chinese}「夜明けの歌」`).language).toBe("zh");
    expect(
      detectLanguage("死因究明等に係る人材の育成等、大学を通じた教育拠点の整備").language,
    ).toBe("ja");
  });

  it("knows Finnish by its endings and vowels, though it has few small words", () => {
    const verse =
      "Mieleni minun tekevi aivoni ajattelevi lähteäni laulamahan saa'ani sanelemahan sukuvirttä suoltamahan lajivirttä laulamahan. Sanat suussani sulavat puhe'et putoelevat kielelleni kerkiävät hampahilleni hajoovat. Veli kulta veikkoseni kaunis kasvinkumppalini ja lähe nyt kanssa laulamahan saa kera sanelemahan yhtehen yhyttyämme ";
    expect(detectLanguage(verse.repeat(3)).language).toBe("fi");
  });

  it("reads lists and tables too where the paragraphs are few", () => {
    const list = "大学を通じた教育拠点の整備のための取組について、その内容を説明する。".repeat(10);
    expect(bookLanguage([para("第一章"), block("list", list)]).language).toBe("ja");
    expect(bookLanguage([block("list", GERMAN.repeat(4))]).language).toBe("de");
  });

  it("gives a book in two languages the one most of it is in", () => {
    const some = (text: string, n: number) => Array.from({ length: n }, () => para(text.repeat(6)));
    expect(bookLanguage([...some(FRENCH, 4), ...some(GERMAN, 6)]).language).toBe("de");
    // A third each: no claim.
    expect(
      bookLanguage([...some(FRENCH, 3), ...some(GERMAN, 3), ...some(SPANISH, 3)]).language,
    ).toBeUndefined();
  });
});
