// Pieces of an article that an earlier rule, made for another page, lost, moved or said twice.
import { describe, expect, it } from "vitest";
import { convertHtml } from "../src/index.ts";
import { captionLines } from "../src/sanitize.ts";
import { article, picture } from "./helpers.ts";

const words = (n: number, w = "harbour") =>
  Array.from({ length: n }, (_, i) => `${w}${i % 7}`).join(" ");
const convert = async (html: string) => {
  const r = await convertHtml({
    html,
    url: "https://news.example/2026/a-quiet-harbour",
    now: new Date("2026-12-01T12:00:00Z"),
    fetchImage: async (u) => (u.includes("/e") ? picture(80, 24) : picture(400, 300)),
  });
  return article(r.epub as Uint8Array);
};
const para = (i: number) => `<p>Paragraph ${i}: ${words(45)}, as we always do, and then.</p>`;
const paras = (from: number, n: number) =>
  Array.from({ length: n }, (_, i) => para(from + i)).join("");
const page = (inner: string) =>
  `<html><head><title>A quiet harbour | The Example News</title></head><body><main><article><h1>A quiet harbour</h1>${inner}</article></main></body></html>`;
const plain = (x: string) => x.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");

describe("pieces that a rule for another page took", () => {
  it("keeps a number whose unit is written for the eye and for the ear", async () => {
    const x = await convert(
      page(
        `${paras(1, 4)}<div><span>Cooking time: </span><span class="time"><span>15<span class="sr-only"> minutes</span></span> <span aria-hidden="true">min</span></span></div>${paras(5, 2)}`,
      ),
    );
    expect(plain(x)).toContain("Cooking time: 15 min");
  });

  it("keeps a sign in an element of its own between two numbers near the top", async () => {
    const x = await convert(
      page(`<p>The pier (89<span>–</span>90 metres) is closed.</p>${paras(1, 5)}`),
    );
    expect(plain(x)).toContain("(89–90 metres)");
  });

  it("keeps a heading named by its own word over a short sentence", async () => {
    const x = await convert(
      page(
        `${paras(1, 5)}<h2 id="community">Community</h2><p>We welcome questions, ideas and help from everyone who sails here.</p><ul><li><a href="/a">Ask</a></li><li><a href="/b">Read the guide</a></li></ul>`,
      ),
    );
    expect(x).toMatch(/<h2[^>]*>Community<\/h2>/);
  });

  it("says the paragraphs of a list once when they also stood loose", async () => {
    const say = (k: string, n: number) => `<p>For ${k}, ${words(n, k)}, and then.</p>`;
    const item = (k: string, i: number, n: number) =>
      `<li>${i % 2 ? `<p><b>Title ${k}</b></p>` : ""}${Array.from({ length: n }, (_, j) => say(`${k}${j}`, 78)).join("\n")}</li>`;
    const list = (k: string, n: number, each: number) =>
      Array.from({ length: n }, (_, i) => item(`${k}${i}`, i, each)).join("\n");
    const fog = ["foga", "fogb"].map((k) => `<li><b>Title ${k}</b>${say(k, 78)}</li>`).join("");
    const html = `<html><head><title>When to sail</title></head><body><p>The harbour does not compete with the river. It is old.</p><ul>${list("sun", 6, 2)}</ul><ul>${fog}</ul><ol>${list("ice", 4, 1)}</ol></body></html>`;
    const x = plain(await convert(html));
    for (const k of ["sun00", "sun51", "foga", "fogb", "ice00", "ice30"])
      expect(x.split(`For ${k},`)).toHaveLength(2);
  });

  it("writes sub-notes once, after the note they belong to", async () => {
    const ref = (n: number, l: string) =>
      `<sup class="reference"><a href="#cite_note-${n}">[${l}]</a></sup>`;
    const x = await convert(
      page(
        `${paras(1, 3)}<p>The quay is old${ref(1, "1")} and long${ref(3, "2.1")} and low${ref(4, "2.2")}, and ${words(30)}.</p>${paras(4, 2)}<h2>References</h2><ol class="references"><li id="cite_note-1">Harbour office, 1901.</li><li id="cite_note-2">A. Mason: The Quays.<ol><li id="cite_note-3">Page 112.</li><li id="cite_note-4">Page 38.</li></ol></li><li id="cite_note-5">Uncited.</li></ol>`,
      ),
    );
    const notes = plain(x.slice(x.indexOf('class="notes"')));
    expect(notes.match(/Page 112/g)).toHaveLength(1);
    expect(notes).toMatch(
      /1 Harbour.*2 A\. Mason: The Quays\. 2\.1 Page 112\. 2\.2 Page 38\. 3 Uncited/,
    );
  });

  it("leaves a formula picture in its caption's sentence", async () => {
    const x = await convert(
      page(
        `${paras(1, 4)}<figure><img src="/photo.jpg" alt="The pier"><figcaption>Growth of <span class="inline-formula"><img src="/e1.png" alt=""></span> over ten years.</figcaption></figure>${paras(5, 2)}`,
      ),
    );
    const figure = /<figure[\s\S]*?<\/figure>/.exec(x)?.[0] ?? "";
    expect(figure.match(/<img/g)).toHaveLength(2);
    expect(figure).toMatch(/Growth of <img[^>]*> over/);
  });

  it("makes a line that is the picture's description its caption on a whole page", async () => {
    const line = "The mayor meets the crew on the pier on Monday. | Ann Mason / The Example News";
    const x = await convert(
      page(
        `${paras(1, 2)}<div><img src="/photo.jpg" alt="${line}"></div><p>${line}</p>${paras(3, 3)}`,
      ),
    );
    expect(x).toMatch(/<figcaption>The mayor meets the crew[^<]*<\/figcaption><\/figure>/);
    expect(x.split("<p>The mayor meets")).toHaveLength(1);
  });

  it("makes the picture's description under it the caption", () => {
    const fig = (alt: string, line: string) =>
      captionLines(`<figure><img src="a.png" alt="${alt}"/></figure>\n<p>${line}</p>`);
    expect(fig("The pier at dawn", "The <i>pier</i> at dawn (Photo: A. Mason)")).toBe(
      '<figure><img src="a.png" alt="The pier at dawn"/><figcaption>The <i>pier</i> at dawn (Photo: A. Mason)</figcaption></figure>',
    );
    for (const [alt, line] of [
      ["Harbour", "Harbour"],
      ["The pier", `The pier ${words(30)}`],
      ["The pier at dawn", "The pier at dawning"],
    ])
      expect(fig(alt as string, line as string)).not.toContain("figcaption");
  });
});
