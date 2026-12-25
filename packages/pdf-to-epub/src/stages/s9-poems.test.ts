import { describe, expect, it } from "vitest";
import { region, short, stack, stats } from "../../test/synthetic-lines.ts";
import { buildParagraphs, isPoemBook } from "./s9-paragraphs.ts";

const kinds = (lines: string[], poems = false) =>
  buildParagraphs(
    {
      pageIndex: 0,
      regions: [region(stack(lines.map((l) => short(l))))],
      notes: [],
      continuesNote: false,
    },
    { ...stats(), poems },
  ).map((p) => [p.kind, p.lines.length]);

describe("a poem whose lines begin with small letters (W-2128)", () => {
  const poem = [
    "mi ritrovai per una selva oscura,",
    "ché la diritta via era smarrita.",
    "Ahi quanto a dir qual era è cosa dura",
    "esta selva selvaggia e aspra e forte",
    "che nel pensier rinova la paura!",
    "Tant’ è amara che poco è più morte;",
    "ma per trattar del ben ch’i’ vi trovai,",
    "dirò de l’altre cose ch’i’ v’ho scorte.",
    "Io non so ben ridir com’ i’ v’intrai,",
    "tant’ era pien di sonno a quel punto",
    "che la verace via abbandonai.",
    "Ma poi ch’i’ fui al piè d’un colle giunto,",
    "là dove terminava quella valle",
    "che m’avea di paura il cor compunto,",
    "guardai in alto e vidi le sue spalle",
    "vestite già de’ raggi del pianeta",
    "che mena dritto altrui per ogne calle.",
  ];

  const free = [
    "the harbour,",
    "and the boats asleep in the harbour,",
    "and nobody",
    "to count them;",
    "a lamp on the wall that my father had painted,",
    "a rope,",
    "the smell of the tar;",
    "I came back",
    "when the summer was over, too late,",
    "with a letter",
    "and salt on my hands,",
    "to a door that was closed.",
  ];

  it("keeps its lines by itself when one edge does not explain them", () => {
    expect(kinds(free)).toEqual([["verse", free.length]]);
  });

  it("keeps its lines in a book of poems", () => {
    const got = kinds(poem, true);
    expect(got.every(([kind]) => kind === "verse")).toBe(true);
    expect(got.reduce((n, [, lines]) => n + (lines as number), 0)).toBe(poem.length);
  });

  it("does not take in a title or the pieces of a formula beside it", () => {
    const page = (after: string[]) =>
      buildParagraphs(
        {
          pageIndex: 0,
          regions: [
            region([
              ...stack(poem.map((l) => short(l))),
              ...stack(
                after.map((l) => short(l, { x: 120 })),
                { y: 400 },
              ),
            ]),
          ],
          notes: [],
          continuesNote: false,
        },
        { ...stats(), poems: true },
      )
        .filter((p) => p.kind === "verse")
        .reduce((n, p) => n + p.lines.length, 0);
    const title = ["TABLE OF ALL THE CHARACTERS IN THIS BOOK", "TAVOLA DEI CARATTERI"];
    expect(page(title)).toBe(poem.length);
    const formula = ["( , y, z, f x y, ( , y, z, w f x y, ( , y,", "x"];
    expect(page(formula)).toBe(poem.length);
  });

  it("is not seen in prose wrapped to a narrow measure", () => {
    const text = `${poem.join(" ")} ${poem.join(" ").toLowerCase()}`;
    const lines = [""];
    for (const w of text.split(" ")) {
      const last = lines.at(-1) as string;
      if (last && last.length + w.length + 1 > 34) lines.push(w);
      else lines[lines.length - 1] = last ? `${last} ${w}` : w;
    }
    expect(lines.length).toBeGreaterThan(12);
    expect(kinds(lines).some(([kind]) => kind === "verse")).toBe(false);
  });
});

describe("lists and captions (W-2128)", () => {
  it("are no poem, though their phrases end with their lines", () => {
    const names = ["the harbour,", "the old town,", "the bridge,", "the mill,", "the market,"];
    const items = names.flatMap((n, k) => [`${k + 1}. a walk to ${n}`, "and back by the river,"]);
    expect(kinds(items).some(([kind]) => kind === "verse")).toBe(false);
  });
});

describe("a book with many poems (W-2128)", () => {
  const stanza = [
    "bien molido y mal andante,",
    "a quien llevó en su caballo",
    "por el uno y",
    "por el otro sendero.",
  ];
  const layout = (lines: string[], pageIndex: number) => ({
    pageIndex,
    regions: [region(stack(lines.map((l) => short(l))))],
    columns: 1,
    gutters: [],
  });
  const verse = Array.from({ length: 5 }, () => [
    "he sang,",
    "to the end of the long summer road,",
    "a song",
    "without words;",
  ]).flat();
  const prose = stack(
    Array.from({ length: 12 }, () => "the text runs on, line after line, to the edge"),
  ).map((l) => l.text);

  it("is told by its pages", () => {
    const pages = Array.from({ length: 8 }, (_, i) => layout(verse, i));
    expect(isPoemBook(pages, stats())).toBe(true);
    expect(isPoemBook(pages.slice(1), stats())).toBe(false);
    expect(
      isPoemBook(
        Array.from({ length: 20 }, (_, i) => layout(prose, i)),
        stats(),
      ),
    ).toBe(false);
  });

  it("needs fewer lines for a poem", () => {
    const kindsIn = (poems: boolean) =>
      buildParagraphs(
        { ...layout(stanza, 0), notes: [], continuesNote: false },
        { ...stats(), poems },
      ).map((p) => p.kind);
    expect(kindsIn(true)).toEqual(["verse"]);
    expect(kindsIn(false)).not.toContain("verse");
  });
});
