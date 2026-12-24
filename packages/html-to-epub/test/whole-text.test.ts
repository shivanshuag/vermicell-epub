// The whole text and each part of it once: notes and references, sections named like furniture,
// tables in pop-ups, figures in buttons, folded boxes, text under figures, formula pictures,
// numbered remarks, headings with little under them, and blocks whose neighbours were kept.

import { describe, expect, it } from "vitest";
import { convertHtml } from "../src/index.ts";
import { article, picture } from "./helpers.ts";

const NOW = new Date("2026-01-01T00:00:00Z");
const para = (n: number, from = 1, more = "") =>
  Array.from(
    { length: n },
    (_, i) =>
      `<p>Paragraph ${i + from} of the article tells the reader something worth knowing about the subject at some length, so that it reads as running prose${more}.</p>`,
  ).join("");

async function convert(
  page: string,
  options: { size?: [number, number]; none?: boolean; limits?: Record<string, number> } = {},
) {
  const asked: string[] = [];
  const r = await convertHtml({
    html: `<html><head><title>A page</title></head><body>${page}</body></html>`,
    url: "https://journal.example/2026/a-paper",
    now: NOW,
    ...(options.limits ? { limits: options.limits } : {}),
    fetchImage: async (u) => {
      asked.push(u);
      if (options.none) return null;
      return picture(...(options.size ?? [800, 500]));
    },
  });
  if (!r.epub) throw new Error(`no epub: ${r.gaveUp?.message}`);
  const html = article(r.epub);
  const plain = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const cut = html.indexOf('id="notes"');
  return {
    html,
    plain,
    body: cut < 0 ? html : html.slice(0, cut),
    notes: cut < 0 ? "" : html.slice(cut),
    asked,
  };
}
const times = (text: string, what: string) => text.split(what).length - 1;
const page = (inner: string) => `<article><h1>A story</h1>${inner}</article>`;

describe("links to parts of a paper", () => {
  const paper = page(
    `${para(2)}<p>We prove this in Section <a href="#S2">2</a>, use Theorem <a href="#Thm1">1</a>, draw it in Fig. <a href="#F1">1</a>, sum it up in Table <a href="#T1">1</a> and solve (<a href="#E4">4</a>), as others did [<a href="#bib.bib1">1</a>]. The other work is older [<a href="#bib.bib2">2</a>, <a href="#bib.bib3">3</a>].</p>
    <section id="S2"><h2>2 Bounds for the walk</h2>${para(2, 3)}
    <div class="ltx_theorem ltx_theorem_theorem" id="Thm1"><h3>Theorem 1.</h3><p>Every bounded walk returns to its start sooner or later with probability one.</p></div>
    <figure id="F1"><img src="https://cdn.example/f1.png" alt=""><figcaption>Figure 1: The walk after a thousand steps on the grid.</figcaption></figure>
    <figure id="T1"><figcaption>Table 1: Steps and returns.</figcaption><table><tr><th>Steps</th><th>Returns</th></tr><tr><td>1000</td><td>31</td></tr></table></figure>
    <div class="ltx_equation" id="E4"><p>p = q + r holds in the limit (4)</p></div>${para(2, 5)}</section>
    <section class="ltx_bibliography"><h2>References</h2><ul><li id="bib.bib1" class="ltx_bibitem">[1] A. Writer. On walks and their returns. 2019.</li><li id="bib.bib2" class="ltx_bibitem">[2] B. Writer. On grids. 2009.</li><li id="bib.bib3" class="ltx_bibitem">[3] C. Writer. On steps. 1999.</li></ul></section>`,
  );
  it("leaves every section, theorem, figure, table and equation in the text, each once", async () => {
    const { body, plain } = await convert(paper);
    for (const part of [
      "Bounds for the walk",
      "Every bounded walk returns to its start",
      "The walk after a thousand steps on the grid",
      "Steps and returns",
      "holds in the limit",
      ...[1, 2, 3, 4, 5, 6].map((n) => `Paragraph ${n} of the article`),
    ]) {
      expect(times(plain, part), part).toBe(1);
      expect(body, part).toContain(part);
    }
    expect(times(plain, "On walks and their returns")).toBe(1);
  });

  it("still takes a note that holds a table or a picture", async () => {
    const { body, notes } = await convert(
      page(
        `${para(3)}<p>The counts are given apart.<sup id="fnref1"><a href="#fn1" class="footnote-ref">1</a></sup> They were made twice.</p>${para(2, 4)}
        <div class="footnotes"><ol><li id="fn1"><p>The counts by year, as printed:</p><table><tr><th>Year</th><th>Count</th></tr><tr><td>2019</td><td>4711</td></tr></table><p><a href="#fnref1">back</a></p></li></ol></div>`,
      ),
    );
    expect(notes).toContain("4711");
    expect(body).not.toContain("4711");
  });
});

describe("a list of references", () => {
  const refs = (cited: number[]) =>
    page(
      `${para(3)}<p>${cited.map((n) => `Others said so [<a href="#ref${n}">${n}</a>].`).join(" ")}</p>${para(2, 4)}<h2>References</h2><ol class="references">${[
        "Alder",
        "Birch",
        "Cedar",
        "Elder",
      ]
        .map(
          (name, i) =>
            `<li id="ref${i + 1}">${name} J. A study of trees in the city, 201${i}.</li>`,
        )
        .join("")}</ol>`,
    );
  it("is written whole, in the page's order, whatever the order of the citations", async () => {
    const { plain, notes } = await convert(refs([3, 1]));
    const at = ["Alder J.", "Birch J.", "Cedar J.", "Elder J."].map((n) => notes.indexOf(n));
    expect(at.every((n) => n >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    for (const n of ["Alder J.", "Birch J.", "Cedar J.", "Elder J."])
      expect(times(plain, n)).toBe(1);
  });

  it("prints an entry's number once", async () => {
    const { notes } = await convert(
      page(
        `${para(3)}<p>It was measured before <a href="#b44" class="ref">[44]</a> and after <a href="#b45" class="ref">[45]</a> <a href="#b46" class="ref">[46]</a>.</p>${para(2, 4)}<h2>References</h2><div class="biblio"><p id="b44"><span>[44]</span> Rowan K. A long record of rainfall at the coast, 2015.</p><p id="b45"><span>[45]</span> Sorrel L. Rain inland, 2016.</p><p id="b46"><span>[46]</span> Tansy M. Rain at sea, 2017.</p></div>`,
      ),
    );
    expect(notes).toContain("Rowan K.");
    expect(times(notes.replace(/<[^>]+>/g, " "), "44")).toBe(1);
  });
});

describe("sections named like furniture", () => {
  it("keeps one listed in the contents, one named by its own heading and one not printed", async () => {
    const { body } = await convert(
      page(
        `<div class="section toc-section"><h2>Methods</h2>${para(2)}</div>
        <section id="Related Work_a3"><h2>2. Related Work</h2>${para(2, 3)}</section>
        <div class="row hidden-print"><div><h2>Tips for the dough</h2><p>Rest the dough for a night in a cold place, and it will hold its shape when it is baked.</p></div></div>${para(2, 5)}`,
      ),
    );
    for (const t of ["Methods", "Related Work", "Tips for the dough", "Rest the dough for a night"])
      expect(body).toContain(t);
  });

  it("keeps a section of the contents that holds only a figure, or whose links name its files", async () => {
    const doi = (n: string) =>
      `<a href="https://doi.org/10.1/a.${n}">https://doi.org/10.1/a.${n}</a>`;
    const { body } = await convert(
      page(
        `${para(4)}<div class="section toc-section"><h2>List of symbols</h2><div class="figure"><div class="img-box"><a title="Click for larger image" href="/image?id=t2"><img src="/image?size=inline&amp;id=t2" alt="thumbnail"></a></div><div class="figure-inline-download">Download: <ul><li><a href="/image?download&amp;id=t2">PNG larger image</a></li></ul></div><p class="caption_object">${doi("t2")}</p></div></div>
        <div class="section toc-section"><h2>Supporting files</h2><div><h3><a href="/file?id=s1">S1 Table. </a>Checklist for reports of studies in groups.</h3><p>${doi("s0000001")}</p><p>(PDF)</p></div></div>`,
      ),
    );
    for (const t of ["List of symbols", "Supporting files", "Checklist for reports"])
      expect(body).toContain(t);
    expect(body).toMatch(/List of symbols<\/h2>\s*<figure/);
  });

  it("leaves out a contents list and cards of other articles in a box named like a section", async () => {
    const card = (n: number) =>
      `<figure><a href="/story-${n}"><img src="/p${n}.jpg" alt="A bridge"></a><figcaption><a href="/story-${n}">The other bridge that fell in storm ${n}</a></figcaption></figure>`;
    const { plain } = await convert(
      page(
        `<div class="toc-section"><h2>Inside this piece</h2><ul><li><a href="#a">How it began</a></li><li><a href="#b">How it went on</a></li></ul></div>${para(4)}
        <div class="toc-section"><h2>From our pages</h2>${card(1)}${card(2)}</div>${para(2, 5)}`,
      ),
    );
    for (const t of ["Inside this piece", "How it began", "From our pages", "The other bridge"])
      expect(plain).not.toContain(t);
  });

  it("leaves out the contents list, related stories, readers' comments and sign-up boxes", async () => {
    const { plain } = await convert(
      page(
        `<div class="toc"><h2>Inside this piece</h2><ul><li><a href="#a">How it began</a></li><li><a href="#b">How it went on</a></li></ul></div>${para(4)}
        <div class="related-stories"><h2>Related stories</h2><p><a href="/x">The other bridge that fell in the storm last year</a></p></div>
        <div class="hidden-print"><h2>Commentaires (13)</h2><p>I made this yesterday and it was good, thank you for writing it down for us.</p></div>
        <div class="no-print"><h2>Stay in touch</h2><p>Subscribe to our newsletter to read more stories like this one every week.</p></div>${para(2, 5)}`,
      ),
    );
    for (const t of [
      "Inside this piece",
      "The other bridge",
      "I made this yesterday",
      "Subscribe to our",
    ])
      expect(plain).not.toContain(t);
  });
});

describe("a table kept in a pop-up", () => {
  const box = (inner: string) =>
    `<div class="modal fade" id="tab1" role="dialog"><div class="modal-dialog"><div class="modal-header"><button>Close</button><span class="modal-title">Table 1. Yield by field</span></div><div class="modal-body">${inner}</div></div></div>`;
  const table =
    "<table><tr><th>Field</th><th>Yield</th></tr><tr><td>North</td><td>8.25 tonnes</td></tr></table>";
  it("goes where the page opens it", async () => {
    const { body } = await convert(
      page(
        `${para(3)}<div class="row"><a data-bs-toggle="modal" data-bs-target="#tab1"><div>Thumbnail</div></a><div>Table 1. Yield by field</div></div>${para(2, 4)}${box(table)}`,
      ),
    );
    expect(times(body, "8.25 tonnes")).toBe(1);
    expect(body.indexOf("8.25 tonnes")).toBeGreaterThan(body.indexOf("Paragraph 3 "));
    expect(body.indexOf("8.25 tonnes")).toBeLessThan(body.indexOf("Paragraph 4 "));
    expect(times(body, "Yield by field")).toBe(1);
    expect(body).not.toContain("Thumbnail");
  });
  it("stays out when nothing opens it, or when it is a form", async () => {
    const { plain } = await convert(
      page(
        `${para(5)}<a href="#tab2">Sign in</a>${box(table)}${box(`${table}<form><input name="mail"></form>`).replace("tab1", "tab2")}`,
      ),
    );
    expect(plain).not.toContain("8.25 tonnes");
  });
});

describe("a figure set in a button", () => {
  it("keeps the picture and its caption; a button's bare picture is an icon", async () => {
    const { body, asked } = await convert(
      page(
        `${para(3)}<button type="button" class="open"><figure><img src="https://cdn.example/map.png" alt=""><figcaption>Figure 2. Map of the wells along the river.</figcaption></figure></button>${para(2, 4)}<button type="button"><figure><img src="https://cdn.example/outline.png" alt=""></figure></button>${para(1, 6)}`,
      ),
    );
    expect(body).toContain("Map of the wells along the river");
    expect(asked).toContain("https://cdn.example/map.png");
    expect(asked).not.toContain("https://cdn.example/outline.png");
  });
});

describe("folded parts of the text", () => {
  const long =
    "The scale runs from calm to hurricane, and each of its thirteen steps is told by what the wind does to smoke, leaves, trees and roofs.";
  it("shows a titled box and the answers under questions that are buttons", async () => {
    const { body } = await convert(
      page(
        `${para(3)}<div class="collapsible" aria-hidden="true"><h3>What is the wind scale?</h3><p>${long}</p></div>${para(2, 4)}
        <div class="faq"><h3><button aria-controls="a1" aria-expanded="false">Does it hold at sea?</button></h3><div id="a1" hidden><p>It was made for sailors, who read it from the shape of the waves.</p></div></div>
        <div class="faq"><h3><button aria-controls="a2" aria-expanded="false">Who drew it up?</button></h3><div id="a2" hidden><p>An officer of the navy, on a long voyage two centuries ago.</p></div></div>${para(2, 6)}`,
      ),
    );
    for (const t of [
      "What is the wind scale?",
      "thirteen steps",
      "Does it hold at sea?",
      "made for sailors",
      "Who drew it up?",
      "officer of the navy",
    ])
      expect(times(body, t), t).toBe(1);
  });
  it("leaves hidden pitches, dialogs and second copies out", async () => {
    const { plain } = await convert(
      page(
        `${para(2)}<p>${long}</p>${para(2, 4)}<div class="mobile" aria-hidden="true"><h3>The scale</h3><p>${long}</p></div>
        <div aria-hidden="true"><h3>One more thing</h3><p>Subscribe to our newsletter and get stories like this one, picked by hand, in your mail every morning of the week.</p></div>
        <h3><button aria-controls="s1">Share</button></h3><div id="s1" hidden><p>Sign up to share this story with up to ten friends every month.</p></div>
        <div hidden><p>Your browser is no longer supported, please update it to go on reading.</p></div>`,
      ),
    );
    expect(times(plain, "thirteen steps")).toBe(1);
    for (const t of ["picked by hand", "up to ten friends", "no longer supported"])
      expect(plain).not.toContain(t);
  });
});

describe("text under a figure", () => {
  const figure = (more: string) =>
    page(
      `${para(3)}<figure><img src="https://cdn.example/graph.png" alt="A graph" aria-describedby="fig-1-desc"><figcaption>Fig. 1: Rain over ten years.</figcaption>${more}</figure>${para(3, 4)}`,
    );
  it("keeps a short description with the caption and a long one after the figure", async () => {
    const short = await convert(figure('<div id="fig-1-desc"><p>Each dot is one storm</p></div>'));
    expect(short.body).toMatch(/<figcaption>[^\n]*Rain over ten years[^\n]*Each dot is one storm/);
    const words = "Every bar gives the rain of one month at the gauge by the harbour. ".repeat(8);
    const long = await convert(figure(`<div id="fig-1-desc"><p>${words}</p></div>`));
    expect(long.body).toMatch(/<\/figure>\s*<p class="caption">Every bar gives/);
  });
  it("leaves out a video's length, a date line and what the caption says already", async () => {
    const { plain } = await convert(
      figure(
        "<span>02:41</span><p>Published 3 May 2026 at noon</p><p>Rain over ten years.</p><button>Open the picture in a new window now.</button>",
      ),
    );
    expect(plain).not.toContain("02:41");
    expect(plain).not.toContain("Published 3 May");
    expect(plain).not.toContain("new window");
    expect(times(plain, "Rain over ten years")).toBe(1);
  });
});

describe("a figure whose picture box holds only a link beside it", () => {
  it("keeps the picture with its caption", async () => {
    const { body, plain } = await convert(
      page(
        `${para(3)}<div class="c-section__figure"><figure><figcaption><b>Fig. 1</b></figcaption><div class="figure-content"><div class="figure-item"><picture><img src="https://cdn.example/plot.png" alt="A plot"></picture><div class="figure-link"><a href="/figures/1" rel="nofollow"><span>Full size image</span></a></div></div><div class="description"><p>Voltage over time at five rates of discharge.</p></div></div></figure></div>${para(3, 4)}`,
      ),
    );
    expect(body).toMatch(/<figure[^>]*><img [^>]+><figcaption>[^\n]*Fig\. 1/);
    expect(times(plain, "Voltage over time at five rates")).toBe(1);
    expect(plain).not.toContain("Full size image");
  });
});

describe("a box named a figure with a long description", () => {
  const words =
    'The upper line shows the count in spring and the lower line the count in autumn, each taken at the same bend of the river by two people who did not speak to each other until both had written down what they saw <img src="https://cdn.example/n.png" alt="n">. ';
  const box = (cls: string) =>
    page(
      `${para(3)}<div class="${cls}"><div class="img-box"><a href="/image?size=large"><img src="https://cdn.example/count.png" alt="thumbnail"></a></div><div class="inline-download">Download: <ul><li><a href="/image?size=large">larger image</a></li></ul></div><div class="figcaption"><span>Fig 1. </span> Counts of birds.</div><p>${words}</p></div>${para(3, 4)}`,
    );
  it("keeps the picture, its caption and the description, each once", async () => {
    const { body, plain } = await convert(box("figure"));
    expect(body).toMatch(/<figure[^>]*><img [^>]+><figcaption>Fig 1\. +Counts of birds/);
    expect(times(plain, "Counts of birds")).toBe(1);
    expect(times(plain, "did not speak to each other")).toBe(1);
    expect(plain).not.toContain("larger image");
  });
  it("leaves the text of a box not named so in its place", async () => {
    const { plain } = await convert(box("row"));
    expect(times(plain, "Counts of birds")).toBe(1);
    expect(times(plain, "did not speak to each other")).toBe(1);
  });
});

describe("formulas set as pictures", () => {
  const formula = (n: number, alt = "") =>
    `<span class="inline-formula"><img class="inline-graphic" src="https://cdn.example/e${n}.png" alt="${alt}"></span>`;
  it("keeps small ones in their sentences and drops small icons", async () => {
    const { body } = await convert(
      page(
        `${para(3)}<p>The chance of a miss ${formula(1)} and that of a false alarm ${formula(2)} set the limits of the method <img src="https://cdn.example/flag.png" alt="flag"> in use.</p>${para(2, 4)}`,
      ),
      { size: [20, 14] },
    );
    expect(times(body, "<img ")).toBe(2);
    expect(body).toMatch(/chance of a miss <img [^>]+>/);
    expect(body).not.toContain("flag");
  });
  it("does not count them among the pictures, and prints their words when they fail", async () => {
    const many = Array.from({ length: 5 }, (_, i) => formula(i, `x${i}`)).join(" and ");
    const text = page(
      `${para(3)}<p>We write ${many} for these.</p><figure><img src="https://cdn.example/photo.jpg" alt=""><figcaption>The gauge by the harbour.</figcaption></figure>${para(2, 4)}`,
    );
    const { asked } = await convert(text, { limits: { maxImages: 1 } });
    expect(asked).toHaveLength(6);
    const { plain } = await convert(text, { none: true });
    expect(plain).toMatch(/We write x0 and x1 and x2 and x3 and x4 for these/);
  });
});

describe("a numbered remark", () => {
  it("stays; a comment system named for remarks goes", async () => {
    const { body } = await convert(
      page(
        `${para(4)}<div class="theorem_remark"><h3>Remark 2.</h3><p>The bound is sharp when the walk has no drift, as the first example shows.</p></div>${para(3, 5)}<div class="remark42" id="remark42"><p>First! I liked this a lot and will read it again on the train home tonight.</p></div>`,
      ),
    );
    expect(body).toContain("The bound is sharp when the walk has no drift");
    expect(body).not.toContain("will read it again on the train");
  });
});

describe("headings with little under them", () => {
  it("keeps an h1 over an h2, a speaker's two lines in a row and the title over a video", async () => {
    const { body } = await convert(
      page(
        `${para(2)}<h1>What happened</h1><h2>Before the flood</h2>${para(2, 3)}
        <h3>So how did you get into this line of work?</h3>${para(1, 5)}<h3>That sounds hard to do.</h3><h3>Would you do it all again?</h3>${para(1, 6)}
        <h2>The talk itself</h2><figure><div><iframe title="The talk" src="https://www.youtube.com/embed/abc123"></iframe></div></figure><h2>The numbers</h2>${para(2, 7)}`,
      ),
    );
    for (const t of ["What happened", "That sounds hard to do.", "The talk itself"])
      expect(body, t).toMatch(new RegExp(`<h\\d[^>]*>${t}</h\\d>`));
    expect(body).toContain("abc123");
  });
  it("still drops the title of a list of links and of an empty part", async () => {
    const { plain } = await convert(
      page(
        `${para(3)}<h2>Latest updates</h2><ul class="related"><li><a href="/a">One more story</a></li></ul><h2>The numbers</h2>${para(2, 4)}<h2>See also</h2>`,
      ),
    );
    expect(plain).not.toContain("Latest updates");
    expect(plain).not.toContain("See also");
  });
});

describe("blocks whose neighbours were kept", () => {
  // Boxes of one block each, and among them a box of reviews that outweighs the text's own box.
  const block = (kind: string, inner: string) => `<div class="${kind}">${inner}</div>`;
  const p = (n: number) =>
    block("ParagraphBlock", para(1, n, ", and it goes on, with commas, for a while"));
  const review = (n: number) =>
    `<div class="review"><h2>Model ${n}</h2>${Array.from({ length: 9 }, (_, i) => `<p>Model ${n}, tried for week ${i}, was quiet, quick, easy to set up, cheap to run, and well made, though its dial, which is small, slips now and then, which is a pity, all told, for the price that is asked.</p>`).join("")}</div>`;
  const row = page(
    `<div class="grid"><div class="Story">${p(1)}${p(2)}${block("SlotBlock", review(1) + review(2) + review(3))}${p(3)}${block("HeadingBlock", "<h2>How to choose</h2>")}${p(4)}${p(5)}${block("ParagraphBlock", "<p>Ask yourself these things:</p>")}${block("ListBlock", "<ul><li>Is there a cable where the dial will go on the wall?</li><li>Who will use it, and how often in a week?</li></ul>")}${p(6)}${block("LinksBlock", '<ul><li><a href="/a">All our other tests of things for the home</a></li></ul>')}${p(7)}</div></div>`,
  );
  it("puts headings, lists and their lead-in lines back in their places, once", async () => {
    const { body, plain } = await convert(row);
    const order = [
      "Paragraph 3 ",
      "How to choose",
      "Paragraph 4 ",
      "Ask yourself these",
      "Is there a cable",
      "Paragraph 6 ",
    ];
    const at = order.map((t) => body.indexOf(t));
    expect(at.every((n) => n >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    for (const t of order) expect(times(plain, t), t).toBe(1);
    expect(plain).not.toContain("All our other tests");
  });

  it("puts back the opening paragraph beside the one long box that was kept", async () => {
    const long = Array.from(
      { length: 14 },
      (_, i) =>
        `<span>Item ${i} of the letter, which is long, has a good many commas, and tells of work, tools, and people, in that order.</span><br><br>`,
    ).join("");
    const { body } = await convert(
      `<div class="post"><h1>Letter 12</h1><div class="markup"><p><span>Welcome to the letter, which this week is shorter than usual, for my children are ill at home.</span><br><br><span>Here it is.</span></p><div class="widget"><form><input></form></div><p>${long}</p></div></div>`,
    );
    expect(times(body, "shorter than usual")).toBe(1);
    expect(body.indexOf("shorter than usual")).toBeLessThan(body.indexOf("Item 0 "));
  });

  it("puts back a report above the posts of a live page", async () => {
    const post = (n: number) =>
      `<article class="post"><h3>Post ${n}</h3><div class="article-body-text"><p>Post ${n}, sent from the ground, says that the wind is up, the crowd is loud, the keeper is limping, and that a change is near, or so it seems, from here, at least.</p><p>And ${n}, again, the ball is lost, found, kicked, held, and sent back, to cheers, whistles, and some rain, which does not stop, for now.</p></div></article>`;
    const { body } = await convert(
      `<main><article class="grid"><h1>The final</h1><div class="col summary"><div class="article-body-text"><p>The report opens with the goal that settled it in the last minute of a long and even game.</p><p>The keeper had saved twice before that, and nobody in the ground could say how he did it.</p><p>It was the first title for the club in thirty years, and the streets were full until morning.</p></div></div><div class="col posts"><div class="stream">${Array.from({ length: 14 }, (_, i) => post(i + 1)).join("")}</div></div></article></main>`,
    );
    for (const t of ["the goal that settled it", "had saved twice", "first title for the club"]) {
      expect(times(body, t), t).toBe(1);
      expect(body.indexOf(t)).toBeLessThan(body.indexOf("Post 1,"));
    }
  });
});
