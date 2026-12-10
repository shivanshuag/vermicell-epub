// W-1230…W-1236: screenplays, end to end on synthetic typewritten PDFs, and the look-alikes
// that must not be taken for one (a code listing, a typewritten novel, a form).

import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { extractor, makePdf, type PageSpec, type TextSpec } from "../../test/pdf.ts";
import { convertPdf, type Inspected } from "../index.ts";
import { capitalsLine, cueName, scriptTitleText, transitionLine } from "./s9-screenplay.ts";

const SIZE = 12;
const PITCH = 12;
// The usual indents: action 1.5 in, dialogue 2.5 in, parentheticals 3.1 in, cues 3.5 in.
const A = 108;
const D = 180;
const P = 223;
const C = 252;

/** A page of typed rows: [x, text] or null for a blank line, from the top margin down. */
function typed(rows: Array<[number, string] | null>, extra: TextSpec[] = []): PageSpec {
  const texts: TextSpec[] = [];
  let y = 72;
  for (const r of rows) {
    if (r) texts.push({ text: r[1], x: r[0], y, size: SIZE, font: "Courier" });
    y += PITCH;
  }
  return { width: 612, height: 792, texts: [...texts, ...extra] };
}

const speech = (name: string, lines: string[], paren?: string): Array<[number, string] | null> => [
  [C, name],
  ...(paren ? ([[P, paren]] as Array<[number, string]>) : []),
  ...lines.map((l): [number, string] => [D, l]),
  null,
];

const action = (lines: string[]): Array<[number, string] | null> => [
  ...lines.map((l): [number, string] => [A, l]),
  null,
];

function slug(text: string): Array<[number, string] | null> {
  return [[A, text], null];
}

const numbers = (n: number, row: number): TextSpec[] => [
  { text: String(n), x: 54, y: 72 + row * PITCH, size: SIZE, font: "Courier" },
  { text: String(n), x: 530, y: 72 + row * PITCH, size: SIZE, font: "Courier" },
];

function scriptPdf() {
  const title = typed([
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    [256, "THE LONG ROAD"],
    null,
    null,
    [270, "written by"],
    null,
    [252, "A. N. Writer"],
  ]);
  const p1rows = [
    [A, "FADE IN:"],
    null,
    ...slug("EXT. COUNTRY ROAD - DAY"),
    ...action([
      "A dusty road runs between two fields. MARY, thirty, walks",
      "with a suitcase in one hand and a map in the other.",
    ]),
    ...speech(
      "MARY",
      ["Nobody said it would be this far.", "Nobody said anything at all."],
      "(to herself)",
    ),
    ...action(["A truck slows down beside her. TOM leans out of the window."]),
    ...speech("TOM", ["Need a ride to town? It is a long", "walk and the weather is turning."]),
    ...speech("MARY", ["I would rather walk, thank you."]),
    ...action(["Tom shrugs and drives on. Mary watches the truck go."]),
    ...speech("TOM (V.O.)", ["She always did things the hard way."]),
    ...speech("Tom Jr", ["Me too."]),
    ...action(["Mary Ellen", "walks on."]),
    [420, "CUT TO:"],
    null,
    ...slug("INT. ROADSIDE DINER - NIGHT"),
    ...action(["Mary sits at the counter with a cup of coffee."]),
    ...speech("WAITRESS", ["You look like you walked a long way."]),
    ...speech("MARY", [
      "I did. I walked from the coast and I",
      "would do it again tomorrow if I had",
    ]),
    [C, "(MORE)"],
  ] as Array<[number, string] | null>;
  const p1 = typed(p1rows, [
    ...numbers(1, 2),
    ...numbers(
      2,
      p1rows.findIndex((r) => r?.[1]?.startsWith("INT.")),
    ),
  ]);
  const p2rows = [
    [C, "MARY (CONT'D)"],
    [D, "to. Nothing out there scares me now."],
    null,
    ...action(["The waitress pours more coffee and says nothing."]),
    ...speech("WAITRESS", ["Pie is on the house tonight."]),
    ...speech("MARY", ["Then I will have two slices."]),
    ...action(["They both laugh. Outside, the rain begins."]),
    ...slug("EXT. DINER PARKING LOT - NIGHT"),
    ...action(["Tom's truck is parked under the only light."]),
    ...speech("TOM", ["Still walking?"]),
    ...speech("MARY", ["Still walking."]),
    [420, "FADE OUT."],
  ] as Array<[number, string] | null>;
  const p2 = typed(
    p2rows,
    numbers(
      3,
      p2rows.findIndex((r) => r?.[1]?.startsWith("EXT.")),
    ),
  );
  return makePdf([title, p1, p2], { title: "draft_final_v3.fdx" });
}

async function convert(pdf: Uint8Array) {
  let ledger: Inspected["ledger"] | undefined;
  const result = await convertPdf(pdf, {
    extractor,
    inspect: (name: keyof Inspected, value: unknown) => {
      if (name === "ledger") ledger = value as Inspected["ledger"];
    },
  } as Parameters<typeof convertPdf>[1]);
  const zip = result.epub ? unzipSync(result.epub) : {};
  const xhtml = Object.entries(zip)
    .filter(([n]) => /ch\d+\.xhtml$/.test(n))
    .map(([, d]) => strFromU8(d))
    .join("\n");
  const css = zip["OEBPS/style.css"] ? strFromU8(zip["OEBPS/style.css"]) : "";
  return { result, xhtml, css, ledger: ledger ?? [] };
}

describe("W-1230…W-1236 screenplays", () => {
  it("lays a typed script out by its indents", async () => {
    const { result, xhtml, css, ledger } = await convert(await scriptPdf());
    expect(result.gaveUp).toBeUndefined();
    expect(result.report.rules["W-1230"]).toBe(3);
    // Scene headings are headings (under the title), with their numbers gone to the ledger.
    expect(xhtml).toMatch(/<h2 id="[^"]+" class="script-slug">EXT\. COUNTRY ROAD - DAY<\/h2>/);
    expect(xhtml).toMatch(/<h2 id="[^"]+" class="script-slug">INT\. ROADSIDE DINER - NIGHT<\/h2>/);
    expect(xhtml).not.toMatch(/>\s*1\s*</);
    expect(ledger.filter((d) => d.rule === "W-1232").map((d) => d.text.trim())).toContain("2");
    // Cue, parenthetical and dialogue each in their own paragraph, the dialogue reflowed.
    expect(xhtml).toMatch(/class="script-cue">MARY<\/p>/);
    expect(xhtml).toMatch(/class="script-paren">\(to herself\)<\/p>/);
    expect(xhtml).toContain(
      'class="script-dialogue">Nobody said it would be this far. Nobody said anything at all.</p>',
    );
    expect(xhtml).toMatch(/class="script-action">A dusty road runs between two fields\. MARY/);
    expect(xhtml).toMatch(/class="script-trans">CUT TO:<\/p>/);
    // A cue typed in mixed case is a cue; a name on the action indent is action.
    expect(xhtml).toMatch(/class="script-cue">Tom Jr<\/p>/);
    expect(xhtml).toMatch(/class="script-action">Mary Ellen walks on\.<\/p>/);
    // The speech broken by the page reads as one; (MORE) and the repeated cue are in the ledger.
    expect(xhtml).not.toContain("(MORE)");
    expect(xhtml).not.toContain("CONT'D");
    expect(xhtml).toMatch(
      /if I had <span[^>]*pagebreak[^>]*\/>to\. Nothing out there scares me now\./,
    );
    const breaks = ledger.filter((d) => d.rule === "W-1233").map((d) => d.text.trim());
    expect(breaks).toEqual(expect.arrayContaining(["(MORE)", "MARY (CONT'D)"]));
    // The title page: the title is the book's title, centred.
    expect(xhtml).toMatch(/<h1 id="[^"]+" class="script-title">THE LONG ROAD<\/h1>/);
    expect(result.report.metadata.title?.value).toBe("THE LONG ROAD");
    // The look is written only for script books; nothing is set as code.
    expect(css).toContain("p.script-cue");
    expect(xhtml).not.toContain("<pre");
  });

  it("leaves a code listing alone", async () => {
    const rows: Array<[number, string] | null> = [];
    for (let i = 0; i < 50; i++) {
      const depth = [0, 1, 2, 2, 3, 2, 1, 0][i % 8] as number;
      const code = [
        "function update(state, event) {",
        "if (event.kind === 'KEY') {",
        "const next = { ...state };",
        "next.count += 1;",
        "LOG('KEY PRESSED');",
        "return next;",
        "}",
        "}",
      ][i % 8] as string;
      rows.push([72 + depth * 28.8, code]);
    }
    const pdf = await makePdf([typed(rows.slice(0, 50)), typed(rows.slice(0, 50))]);
    const { result, css } = await convert(pdf);
    expect(result.report.rules["W-1230"]).toBeUndefined();
    expect(css).not.toContain("script-cue");
  });

  it("leaves a typewritten novel alone", async () => {
    const rows: Array<[number, string] | null> = [[252, "CHAPTER ONE"], null];
    for (let i = 0; i < 24; i++) {
      rows.push([i % 4 === 0 ? 108 : 72, "The rain had not stopped for three days, and the river"]);
      if (i % 6 === 5) rows.push([108, '"MARY," he called. "COME HERE."']);
    }
    const pdf = await makePdf([typed(rows), typed(rows), typed(rows)]);
    const { result } = await convert(pdf);
    expect(result.report.rules["W-1230"]).toBeUndefined();
  });

  it("leaves a typed form alone", async () => {
    const rows: Array<[number, string] | null> = [];
    for (let i = 0; i < 20; i++) {
      rows.push([72, `${i + 1}. NAME OF APPLICANT`]);
      rows.push([300, "SIGNATURE"]);
      rows.push([108, "Write in capitals in the box below"]);
      rows.push(null);
    }
    const pdf = await makePdf([typed(rows.slice(0, 52)), typed(rows.slice(0, 52))]);
    const { result } = await convert(pdf);
    expect(result.report.rules["W-1230"]).toBeUndefined();
  });

  it("finds a script written without scene headings by its cues on every page", async () => {
    // Each page says other things (repeated lines would be running heads).
    const page = (k: number) =>
      typed([
        ...action([`The set is dark. Voices come and go, overlapping, take ${k}.`]),
        ...speech(`VOICE ${k}`, [`We are coming to the end of part ${k}.`]),
        ...speech("CANDY", [
          `I started getting dry eyes on day ${k}.`,
          `From nowhere, ${k} times.`,
        ]),
        ...action([`A man crosses the stage with ${k} coils of cable.`]),
        ...speech(`AD ${k}`, [`Sorry, they need to check light ${k}.`]),
        ...speech("CANDY", [`Like there was grit in them, ${k} grains.`], `(laughing ${k})`),
        ...speech("JAY", [`I love you all, ${k} times over.`]),
      ]);
    const title = typed([null, null, null, null, null, null, null, null, [266, "THE SET"]]);
    const { result, xhtml } = await convert(await makePdf([title, page(1), page(2), page(3)]));
    expect(result.report.rules["W-1230"]).toBe(4);
    expect(xhtml).toMatch(/class="script-cue">CANDY<\/p>/);
    expect(result.report.metadata.title?.value).toBe("THE SET");
  });

  it("needs scene headings when the cues are few", async () => {
    // Two speeches a page, no scene heading: a typed report quoting people, not a script.
    const page = (k: number) =>
      typed([
        ...action([`The committee met on day ${k} and heard the witnesses in turn.`]),
        ...speech(`WITNESS ${k}`, [`I saw nothing of the kind on day ${k}.`]),
        ...action([`The chair asked for the record to show answer ${k} and moved on.`]),
        ...speech("CHAIR", [`Noted. Witness ${k + 1}, please.`]),
        ...action([`The meeting went on until ${k} in the evening, with a short break.`]),
        ...action([`Its minutes were circulated ${k} weeks later to all the members.`]),
      ]);
    const { result } = await convert(await makePdf([page(1), page(2), page(3), page(4)]));
    expect(result.report.rules["W-1230"]).toBeUndefined();
  });

  it("takes the title page's title, keeps its other lines as text and draws no cover", async () => {
    const title: PageSpec = {
      width: 612,
      height: 792,
      texts: [
        { text: "BLUE draft 5.31.22", x: 400, y: 72, size: SIZE, font: "Courier" },
        { text: "The Long Road", x: 259, y: 300, size: SIZE, font: "Courier" },
        { text: "Episode 2:", x: 270, y: 324, size: SIZE, font: "Courier" },
        { text: "by", x: 299, y: 360, size: SIZE, font: "Courier" },
        { text: "A. N. Writer", x: 263, y: 384, size: SIZE, font: "Courier" },
        { text: "Copyright 2022 Long Road Pictures", x: 72, y: 700, size: SIZE, font: "Courier" },
      ],
    };
    const base = await scriptPdf();
    const { PDFDocument } = await import("pdf-lib");
    const doc = await PDFDocument.load(base);
    const front = await PDFDocument.load(await makePdf([title]));
    const [page] = await doc.copyPages(front, [0]);
    doc.removePage(0);
    if (page) doc.insertPage(0, page);
    doc.setTitle("The Long Road - Final Shooting Script (v3.fdx");
    const { result, xhtml } = await convert(await doc.save());
    expect(result.report.metadata.title?.value).toBe("The Long Road – Episode 2");
    expect(xhtml).toMatch(/<h1 id="[^"]+" class="script-title">The Long Road<\/h1>/);
    // Nothing on the title page is lost: the draft line in small type, the credits centred.
    expect(xhtml).toMatch(/class="script-title-small">BLUE draft 5\.31\.22<\/p>/);
    expect(xhtml).toMatch(/class="script-title">A\. N\. Writer<\/p>/);
    expect(xhtml).toMatch(/class="script-title-small">Copyright 2022/);
    // No picture of the typed page as the cover.
    expect(result.report.warnings.join(" ")).not.toContain("cover-none");
    expect(xhtml).not.toMatch(/<img/);
  });

  it("keeps an omitted scene as a line of the text, not a heading", async () => {
    const rows = [
      ...slug("EXT. COUNTRY ROAD - DAY"),
      ...action(["A dusty road runs between two fields. MARY walks on."]),
      ...speech("MARY", ["Nobody said it would be this far."]),
      ...speech("TOM", ["Need a ride to town?"]),
      ...speech("MARY", ["I would rather walk."]),
      [A, "OMITTED"],
      null,
      ...slug("INT. ROADSIDE DINER - NIGHT"),
      ...speech("WAITRESS", ["You look like you walked a long way."]),
      ...speech("MARY", ["I did."]),
      ...speech("TOM", ["Still walking?"]),
    ] as Array<[number, string] | null>;
    const at = rows.findIndex((r) => r?.[1] === "OMITTED");
    const { result, xhtml } = await convert(
      await makePdf([typed(rows, numbers(7, at)), typed(rows)]),
    );
    expect(result.report.rules["W-1230"]).toBe(2);
    expect(xhtml).toMatch(/class="script-omit">OMITTED<\/p>/);
    expect(xhtml).not.toMatch(/<h\d[^>]*>OMITTED/);
  });

  it("cuts a PDF title short of its draft words", () => {
    expect(scriptTitleText("Go - Final Shooting Script")).toEqual({ title: "Go", clean: false });
    expect(scriptTitleText("Jay Kelly Screenplay").title).toBe("Jay Kelly");
    expect(scriptTitleText("A STUDY IN PINK MASTERgreen22.04.10 Script").title).toBe(
      "A STUDY IN PINK",
    );
    expect(scriptTitleText("LOM Episode 1 Final - non-shooting format .fdr Script").title).toBe(
      "LOM Episode 1",
    );
    expect(scriptTitleText("SHOW - EP 1 BLUE AMENDS - 19.01.23 WHITE VERSION").title).toBe(
      "SHOW - EP 1",
    );
    expect(scriptTitleText("WHITE draft 5.31.22").title).toBeUndefined();
    expect(scriptTitleText("HAPPY DAYS. EPISODE ONE. BY A WRITER").title).toBe(
      "HAPPY DAYS. EPISODE ONE",
    );
    // Titles that only look like drafts stay whole.
    expect(scriptTitleText("Green Book")).toEqual({ title: "Green Book", clean: true });
    expect(scriptTitleText("The Pink Panther").clean).toBe(true);
    expect(scriptTitleText("Stand by Me").clean).toBe(true);
  });

  it("reads cues and transitions", () => {
    expect(capitalsLine("EDWARD (V.O.)")).toBe(true);
    expect(capitalsLine("JOE (cont'd)")).toBe(true);
    expect(capitalsLine("Joe walks in.")).toBe(false);
    expect(transitionLine("CUT TO:")).toBe(true);
    expect(transitionLine("SMASH CUT TO BLACK.")).toBe(true);
    expect(transitionLine("FADE IN:")).toBe(true);
    expect(transitionLine("CUTTING ROOM FLOOR")).toBe(false);
    expect(cueName("EDWARD (V.O.) (cont'd)")).toBe("EDWARD");
  });
});

// W-1240…W-1243: scripts set at one speech indent (sitcoms, post-production scripts), in a
// proportional face, with double-spaced speeches, inline cues or a side column of timecodes.
type Row = [number, string, TextSpec["font"]?] | null;

/** A page of rows `step` apart, from the top margin down; null is a blank line. */
function rowsPage(rows: Row[], step: number, font: TextSpec["font"] = "TimesRoman"): PageSpec {
  const texts: TextSpec[] = [];
  let y = 72;
  for (const r of rows) {
    if (r) texts.push({ text: r[1], x: r[0], y, size: SIZE, font: r[2] ?? font });
    y += step;
  }
  return { width: 612, height: 792, texts };
}

describe("W-1240…W-1243 one-indent scripts", () => {
  it("lays out a sitcom whose cues sit over double-spaced speeches at one indent", async () => {
    const S = 180;
    const A = 220;
    const said = (name: string, a: string, b: string): Row[] => [
      [S, `${name}:`, "TimesRomanBold"],
      [S, a],
      null,
      [S, b],
      null,
    ];
    const page = (k: number): Row[] => [
      [A, `INT. PUB - DAY ${k}`],
      null,
      [A, `JONNY SITS AT THE BAR WITH PINT ${k}.`],
      // Pages differ in length (lines repeated at one place on each page are running heads).
      ...Array.from({ length: k }, (): Row => [A, `HE WAITS FOR ROUND ${k}.`]),
      null,
      ...said("JONNY", `Gaz, where were you on day ${k}?`, "Nobody has seen you all week."),
      ...said("GAZ", `I was at work until ${k} o'clock.`, "Some of us have jobs, Jonny."),
      ...said("JANET", `Leave him alone, it is round ${k}.`, "He bought the last one too."),
      [A, `GAZ LOOKS AT HIS GLASS FOR ${k} SECONDS.`],
      null,
      ...said("JONNY", `Go on then, pint ${k + 1}.`, "You know you want to."),
      ...said("GAZ", `Fine. Pint ${k + 1} is on me.`, "But only the one, mind."),
      ...said("JANET", `And one for me, that makes ${k + 2}.`, "Large, thank you."),
      // (a line on every page at one place would be a watermark)
      ...(k === 2 ? ([[440, "CUT TO:"]] as Row[]) : []),
    ];
    const pages = [1, 2, 3].map((k) => rowsPage(page(k), 13.5));
    // A revision mark in the right margin of one action line.
    pages[1]?.texts?.push({ text: "*", x: 540, y: 72 + 3 * 13.5, size: SIZE, font: "TimesRoman" });
    const { result, xhtml } = await convert(await makePdf(pages));
    expect(result.report.rules["W-1241"]).toBe(3);
    expect(result.report.rules["W-1240"]).toBe(3);
    expect(xhtml).toMatch(/class="script-slug">INT\. PUB - DAY 2</);
    expect(xhtml).toMatch(/class="script-cue">JONNY:<\/p>/);
    // The double-spaced speech is one paragraph.
    expect(xhtml).toContain(
      'class="script-dialogue">Gaz, where were you on day 2? Nobody has seen you all week.</p>',
    );
    expect(xhtml).toMatch(/class="script-action">JONNY SITS AT THE BAR WITH PINT 2\. HE WAITS/);
    expect(xhtml).toMatch(/class="script-trans">CUT TO:<\/p>/);
    expect(xhtml).not.toMatch(/>\s*\*\s*</);
  });

  it("reads a cue set before its speech on the same line", async () => {
    const X = 72;
    const T = 160;
    const page = (k: number): PageSpec => {
      const texts: TextSpec[] = [];
      let y = 72;
      const put = (x: number, text: string) =>
        texts.push({ text, x, y, size: SIZE, font: "TimesRoman" });
      const speechAt = (name: string, a: string, b: string) => {
        put(X, `${name}:`);
        put(T, a);
        y += 14;
        put(X, b);
        y += 28;
      };
      put(X, `INT. KITCHEN - NIGHT ${k}`);
      y += 28;
      put(X, `THEY ARE WASHING UP AFTER DINNER ${k}.`);
      y += 28 + 14 * k;
      speechAt("DOROTHY", `What is on tonight, love? Channel ${k}?`, "Nothing much at all, I bet.");
      speechAt("GARY", `I can't tell, the screen is ${k} inches.`, "It is far too small to see.");
      speechAt("DOROTHY", `We said we would never do this, ${k} times.`, "Never watch it in bed.");
      put(X, `GARY HESITATES FOR ${k} SECONDS.`);
      y += 28;
      speechAt("GARY", `Close the door on your way out, ${k}.`, "Quietly, if you would.");
      return { width: 612, height: 792, texts };
    };
    const { result, xhtml } = await convert(await makePdf([page(1), page(2), page(3)]));
    expect(result.report.rules["W-1241"]).toBe(3);
    expect(xhtml).toMatch(/class="script-cue">DOROTHY:<\/p>/);
    expect(xhtml).toContain(
      'class="script-dialogue">What is on tonight, love? Channel 2? Nothing much at all, I bet.</p>',
    );
    expect(xhtml).toMatch(/class="script-action">GARY HESITATES FOR 2 SECONDS\.<\/p>/);
  });

  it("sets a side column's notes apart and its timecodes in the margin", async () => {
    const L = 54;
    const S = 230;
    const page = (k: number): Row[] => [
      [L, `10:0${k}:00`],
      [S, `INT. SITTING ROOM - NIGHT ${k}`],
      null,
      [L, `MUSIC IN – SONG ${k}`],
      [S, `GRANDDAD IS ASLEEP IN CHAIR ${k}.`],
      ...Array.from({ length: k }, (): Row => [S, `THE TELLY IS ON CHANNEL ${k}.`]),
      null,
      [S, "AGNES:"],
      [S, `Wake up, it is ${k} o'clock.`],
      null,
      [S, "GRANDDAD:"],
      [S, `I was resting my eyes for ${k} minutes.`],
      null,
      [L, `MUSIC OUT – SONG ${k}`],
      [S, "AGNES:"],
      [S, `Resting them for ${k} hours more like.`],
      null,
      [S, "DERMOT:"],
      [S, `Leave him, Mammy, it is day ${k}.`],
      null,
      [S, "AGNES:"],
      [S, `Don't you start, son number ${k}.`],
      null,
      [S, "DERMOT:"],
      [S, `Fine, ${k} it is.`],
      null,
      [S, "GRANDDAD:"],
      [S, `Can I go back to sleep for ${k} more?`],
    ];
    const pages = [1, 2, 3].map((k) => rowsPage(page(k), 12, "Courier"));
    const { result, xhtml, ledger } = await convert(await makePdf(pages));
    expect(result.report.rules["W-1241"]).toBe(3);
    expect(result.report.rules["W-1243"]).toBeGreaterThan(0);
    expect(xhtml).toMatch(/class="script-note">MUSIC IN – SONG 2<\/p>/);
    expect(xhtml).toMatch(/class="script-cue">GRANDDAD:<\/p>/);
    expect(xhtml).toMatch(/class="script-dialogue">I was resting my eyes for 2 minutes\.<\/p>/);
    expect(xhtml).not.toContain("10:02:00");
    expect(ledger.filter((d) => d.rule === "W-1232").map((d) => d.text.trim())).toContain(
      "10:02:00",
    );
  });

  it("leaves an interview transcript and a manual's notes alone", async () => {
    const transcript = (k: number): Row[] => {
      const rows: Row[] = [];
      for (let i = 0; i < 8; i++) {
        rows.push([72, i % 2 ? "SMITH:" : "INTERVIEWER:"], [72, `Answer ${k}.${i} about the war.`]);
        rows.push(null);
      }
      return rows;
    };
    const manual = (k: number): Row[] => {
      const rows: Row[] = [];
      for (let i = 0; i < 8; i++) {
        rows.push([72, `Step ${k}.${i}: turn the valve to the left and wait.`], null);
        rows.push([108, i % 2 ? "WARNING:" : "NOTE:"], [108, `Do not open panel ${i} hot.`], null);
      }
      return rows;
    };
    for (const page of [transcript, manual]) {
      const pages = [1, 2, 3].map((k) => rowsPage(page(k), 13.5));
      const { result, css } = await convert(await makePdf(pages));
      expect(result.gaveUp).toBeUndefined();
      expect(result.report.rules["W-1230"]).toBeUndefined();
      expect(css).not.toContain("script-cue");
    }
  });
});
