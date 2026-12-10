// A recipe's ingredients and steps are the page's point: a card whose class names read as
// furniture, an ingredients list of short linked lines, a tabbed ingredients panel set beside
// the method, and a gallery of step photos each with its own caption all stay.
import { describe, expect, it } from "vitest";
import { parseHtml } from "../src/dom.ts";
import { convertHtml } from "../src/index.ts";
import { shieldRecipes } from "../src/preclean.ts";
import { article } from "./helpers.ts";

const NOW = new Date("2026-12-01T12:00:00Z");
const words = (n: number, w = "simmer") =>
  Array.from({ length: n }, (_, i) => `${w}${i % 7}`).join(" ");
const convert = (html: string) =>
  convertHtml({ html, url: "https://food.example/stews/a-winter-stew", now: NOW });
const page = (body: string, head = "") =>
  `<html><head><title>A winter stew</title>${head}</head><body><header><nav><a href="/">Home</a></nav></header>${body}<footer><p>All rights reserved.</p></footer></body></html>`;
const para = (i: number) => `<p>Paragraph ${i}: ${words(45)}, as we always do, and then.</p>`;
const paras = (from: number, n: number) =>
  Array.from({ length: n }, (_, i) => para(from + i)).join("");
const ld = `<script type="application/ld+json">{"@context":"https://schema.org","@type":"Recipe","name":"A winter stew"}</script>`;
const items = (xs: string[], cls = "") => xs.map((x) => `<li${cls}>${x}</li>`).join("");
const shop = (x: string) => `<a href="https://shop.example/item?id=${x.length}">${x}</a>`;

describe("recipes", () => {
  it("keeps a recipe card with a header, meta and linked ingredients", async () => {
    const card = `<div class="recipe-card-container"><div class="recipe-card-header-container"><h2 class="recipe-card-name">A winter stew</h2><div class="recipe-card-summary">A warming pot of beans and roots for cold nights.</div></div>
      <div class="recipe-card-meta"><span>Serves 4</span> <span>Total time 2 hours</span></div>
      <div class="recipe-card-ingredients-container"><h3>Ingredients</h3><ul class="recipe-card-ingredients">${items(
        [
          `2 ${shop("carrots")}`,
          `1 ${shop("onion")}`,
          `3 ${shop("celery sticks")}`,
          `1 tin ${shop("white beans")}`,
        ],
        ' class="recipe-card-ingredient"',
      )}</ul></div>
      <div class="recipe-card-instructions-container"><h3>Instructions</h3><ol class="recipe-card-instructions">${items(
        ["Chop the vegetables.", "Soften them in oil.", "Add the beans and simmer."],
        ' class="recipe-card-instruction"',
      )}</ol></div></div>`;
    const html = page(
      `<main><article class="post"><h1>A winter stew</h1>${paras(1, 6)}${card}<div class="comments"><p>Great!</p></div></article></main>`,
      ld,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    expect(x).toContain("Paragraph 6");
    for (const t of ["carrots", "celery sticks", "white beans", "Soften them in oil"])
      expect(x).toContain(t);
    expect(x).toContain("A warming pot of beans");
    expect(x).toContain("Serves 4");
    expect(x).toMatch(/<h\d[^>]*>Ingredients<\/h\d>/);
  });

  it("puts back a tabbed ingredients panel set beside the method, before its heading", async () => {
    const panel = `<div class="tabbed-list recipe-ingredients-panel"><div class="tabbed-list-header"><h2><button type="button">Ingredients</button></h2><h2><button type="button">Nutrition</button></h2></div>
      <div class="tabbed-list-content"><section id="ingredients-list"><ul>${items([
        shop("sunflower oil"),
        `2 ${shop("red onions")}`,
        `a ${shop("bay leaf")}`,
        `400g ${shop("chopped tomatoes")}`,
      ])}</ul></section><ul class="nutrition-list">${items(["kcal 300", "fat 10g"])}</ul></div></div>`;
    const method = `<div class="method"><h2>Method</h2><ul>${[1, 2, 3, 4]
      .map((i) => `<li><h3>step ${i}</h3><p>Step ${i}: ${words(40, "stir")}, and so on.</p></li>`)
      .join("")}</ul></div>`;
    const html = page(
      `<main><div class="layout"><div class="layout-primary">${panel}${method}</div></div></main>`,
      ld,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    expect(x).toContain("Step 4");
    expect(x).toContain("red onions");
    expect(x).toContain("chopped tomatoes");
    expect(x).toMatch(/<h\d[^>]*>Ingredients<\/h\d>/);
    // Before the method's heading, not inside its first step.
    expect(x.indexOf("chopped tomatoes")).toBeLessThan(x.indexOf("Method"));
  });

  it("marks a list named for steps only on a page that declares a recipe", async () => {
    const body = (h: string) =>
      page(
        `<main><article><h1>A winter stew</h1>${paras(1, 6)}<div class="recipe-box"><ul class="steps">${items([shop("Overview"), shop("Next part")])}</ul></div></article></main>`,
        h,
      );
    const marked = async (h: string) => {
      const doc = await parseHtml(body(h));
      shieldRecipes(doc);
      return doc.querySelector("[data-h2e-recipe]") !== null;
    };
    expect(await marked("")).toBe(false);
    expect(await marked(ld)).toBe(true);
  });

  it("keeps each caption of a gallery of step photos", async () => {
    const fig = (i: number) =>
      `<figure class="wp-block-image"><img src="https://food.example/p${i}.jpg" width="600" height="900" alt="Step photo ${i}"><figcaption>Caption of step ${i}: ${words(12, "whisk")}.</figcaption></figure>`;
    const gallery = `<figure class="wp-block-gallery">${[1, 2, 3].map(fig).join("")}</figure>`;
    const html = page(
      `<main><article><h1>A winter stew</h1>${paras(1, 3)}${gallery}${paras(4, 3)}</article></main>`,
    );
    const x = article((await convert(html)).epub as Uint8Array);
    for (const i of [1, 2, 3]) expect(x).toContain(`Caption of step ${i}`);
  });
});
