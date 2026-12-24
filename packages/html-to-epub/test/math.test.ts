// Formulas as text that keeps their grouping (W-1816), formulas a script draws (W-1817), display
// formulas inside a sentence (W-1818) and lists of descriptions with no term (W-1819).

import { describe, expect, it } from "vitest";
import { all, parseHtml, textOf } from "../src/dom.ts";
import { markFormulas, mathLine, TEX_MARK, texLine } from "../src/math.ts";
import { sanitise } from "../src/sanitize.ts";

const tex = (s: string) => texLine(s);
const mathml = async (s: string) => {
  const doc = await parseHtml(`<body><math>${s}</math></body>`);
  return mathLine(all(doc, "math")[0] as Element);
};
const body = async (html: string) => {
  const doc = await parseHtml(`<body>${html}</body>`);
  markFormulas(doc);
  return sanitise(doc.body, { title: "", notes: new Map() }).body;
};

describe("a formula as a line of text", () => {
  it.each([
    ["\\frac{a}{b}", "a/b"],
    ["\\frac{a}{bc}", "a/(bc)"],
    ["\\frac{a+b}{c}", "(a + b)/c"],
    ["\\frac{ab}{c}", "ab/c"],
    ["\\frac{a}{b}c", "(a/b)c"],
    ["c\\frac{a}{b}", "c(a/b)"],
    ["x = \\frac{a}{b} + 1", "x = a/b + 1"],
    ["1/\\frac{a}{b}", "1/(a/b)"],
    ["\\frac{\\frac{a}{b}}{c}", "(a/b)/c"],
    ["\\left(\\frac{a}{b}\\right)^2", "(a/b)<sup>2</sup>"],
    ["{\\frac{a}{b}}^2", "(a/b)<sup>2</sup>"],
    ["\\frac{(x-m)^2}{2s^2}", "(x − m)<sup>2</sup>/(2s<sup>2</sup>)"],
    ["\\frac{\\log n}{n}", "(log n)/n"],
    ["\\log\\frac{a}{b}", "log (a/b)"],
    ["\\frac{dy}{dx}", "dy/dx"],
    ["\\frac{x}{dy}", "x/(dy)"],
    ["1\\frac{1}{2}", "1 1/2"],
  ])("%s", (s, line) => expect(tex(s)).toBe(line));

  it.each([
    ["\\sqrt{x}", "√x"],
    ["\\sqrt{x+1}", "√(x + 1)"],
    ["\\sqrt{x}y", "√(x)y"],
    ["\\sqrt{2x}", "√(2x)"],
    ["\\frac{1}{\\sqrt{2x}}", "1/√(2x)"],
    ["\\sqrt[3]{x}", "<sup>3</sup>√x"],
    ["a\\sqrt[3]{x}", "a(<sup>3</sup>√x)"],
  ])("%s", (s, line) => expect(tex(s)).toBe(line));

  it.each([
    ["x^{a+b}", "x<sup>a+b</sup>"],
    ["x^{a^2}", "x<sup>a²</sup>"],
    ["x^{a^n}", "x<sup>a^n</sup>"],
    ["x^{a^{n+1}}", "x<sup>a^(n+1)</sup>"],
    ["a_{i_1}", "a<sub>i_1</sub>"],
    ["x_i^2", "x<sub>i</sub><sup>2</sup>"],
    ["f'(x)", "f′(x)"],
    ["\\sum_{i=1}^n x_i", "∑<sub>i=1</sub><sup>n</sup> x<sub>i</sub>"],
    ["\\lim_{n\\to\\infty} a_n", "lim<sub>n→∞</sub> a<sub>n</sub>"],
    ["\\binom{n}{k}", "(n choose k)"],
    ["\\hat{x}_1 - \\bar y", "x̂<sub>1</sub> − ȳ"],
    ["\\mathbb{R}^n", "ℝ<sup>n</sup>"],
    ["a < b", "a &lt; b"],
    [
      "\\begin{align} a &= b, & c &= d \\\\ e &= f, & g &= h \\end{align}",
      "a = b,\u2003c = d<br/>e = f,\u2003g = h",
    ],
    ["\\mathbf{x}_k = \\mathbf{\\hat F}x", "<b>x</b><sub>k</sub> = <b>F̂</b>x"],
    ["x := \\frac{a}{b}.", "x := a/b."],
    ["\\tag{1} a = b.", "a = b. (1)"],
    ["\\begin{align}\\tag{1} a &= b \\\\ c &= d\\end{align}", "a = b (1)<br/>c = d"],
    ["-x", "−x"],
    ["\\begin{aligned} a &= b \\\\ &= c \\end{aligned}", "a = b<br/>= c"],
    ["\\begin{array}{rcl} a & = & b \\\\ c & = & d \\end{array}", "a = b<br/>c = d"],
  ])("%s", (s, line) => expect(tex(s)).toBe(line));

  it("sets a remark beside a line apart, and words from the signs beside them", async () => {
    const td = (x: string) => `<mtd>${x}</mtd>`;
    const line = (r: string) =>
      `<mtr>${td("<mi>x</mi>")}${td("<mo>=</mo>")}${td(`<mi>y</mi><mtext>on </mtext><mi>A</mi>`)}${td(r)}</mtr>`;
    const m = `<math display="block"><mtable>${line("<mtext>(so far)</mtext>")}${line("")}</mtable></math>`;
    expect(await body(`<p>So</p>${m}`)).toContain("x = y on A\u2003(so far)<br/>x = y on A</p>");
  });

  it("refuses what a line would say wrongly", () => {
    for (const s of [
      "\\begin{pmatrix} f(a, b) & c \\\\ d & e \\end{pmatrix}",
      "\\begin{pmatrix} a & \\\\ c & d \\end{pmatrix}",
      "\\begin{array}{cc} a & b \\\\ c & d \\end{array}",
      "f(x) = \\begin{cases} 1 & 2 \\\\ 0 & 3 \\end{cases}",
      "x^{\\begin{cases} 1 & x > 0 \\\\ 0 & x < 0 \\end{cases}}",
      "\\stackrel{a}{b}",
      "\\underbrace{a+b}_{c}",
      "\\overrightarrow{AB}",
      "e^{\\widehat{f'}}",
      "\\unknown{x}",
      "\\frac{a}",
      "{a",
      "",
    ])
      expect(tex(s), s).toBeUndefined();
  });

  it("writes a matrix, cases, labels and wide accents on the line", () => {
    for (const [s, line] of [
      ["\\begin{pmatrix} a & b \\\\ c & -d \\end{pmatrix}", "(a, b; c, −d)"],
      ["J\\begin{pmatrix} x \\\\ y \\end{pmatrix}", "J (x; y)"],
      ["\\left[\\begin{array}{cc} a & b \\\\ c & d \\end{array}\\right]", "[a, b; c, d]"],
      [
        "f(x) = \\begin{cases} 1, & x > 0, \\\\ 0, & \\text{otherwise.} \\end{cases}",
        "f(x) = {1, x &gt; 0; 0 otherwise}",
      ],
      [
        "\\left\\{\\begin{array}{rcl} a & = & b, \\\\ c & = & d. \\end{array}\\right.",
        "{a = b; c = d}",
      ],
      ["A \\xrightarrow[n]{f} B", "A →<sub>n</sub><sup>f</sup> B"],
      ["a \\stackrel{\\text{def}}{=} b", "a =<sup>def</sup> b"],
      ["\\stackrel{\\rightharpoonup}{r}", "r⃗"],
      ["\\underbrace{a+b}_{\\text{the sum}} = c", "(a + b) [the sum] = c"],
      ["\\overline{AB}", "(AB)¯"],
      ["\\overline{g(x)}^2", "((g(x))¯)<sup>2</sup>"],
      ["\\widehat{f'}(x)", "(f′)<sup>∧</sup>(x)"],
      ["x \\in \\R", "x ∈ ℝ"],
    ] as const)
      expect(tex(s), s).toBe(line);
  });

  it("reads MathML as it reads TeX", async () => {
    expect(
      await mathml(
        "<mfrac><mi>a</mi><mrow><mi>b</mi><mo>&InvisibleTimes;</mo><mi>c</mi></mrow></mfrac>",
      ),
    ).toBe("a/(bc)");
    expect(await mathml("<msqrt><mi>x</mi><mo>+</mo><mn>1</mn></msqrt>")).toBe("√(x + 1)");
    expect(await mathml("<msup><mi>x</mi><mrow><mi>a</mi><mo>+</mo><mi>b</mi></mrow></msup>")).toBe(
      "x<sup>a+b</sup>",
    );
    expect(
      await mathml(
        "<munderover><mo>∑</mo><mrow><mi>i</mi><mo>=</mo><mn>1</mn></mrow><mi>n</mi></munderover><msub><mi>x</mi><mi>i</mi></msub>",
      ),
    ).toBe("∑<sub>i=1</sub><sup>n</sup> x<sub>i</sub>");
    expect(
      await mathml(
        "<mrow><mo>(</mo><mtable><mtr><mtd><mi>a</mi></mtd></mtr><mtr><mtd><mi>b</mi></mtd></mtr></mtable><mo>)</mo></mrow>",
      ),
    ).toBe("(a; b)");
    const cell = (s: string) => `<mtd>${s}</mtd>`;
    expect(
      await mathml(
        `<mfenced separators="" open="{" close=""><mtable><mtr>${cell("<mn>1</mn><mo>,</mo>")}${cell("<mi>x</mi><mo>≥</mo><mn>0</mn>")}</mtr><mtr>${cell("<mn>2</mn><mo>,</mo>")}${cell("<mi>x</mi><mo>&lt;</mo><mn>0</mn>")}</mtr></mtable></mfenced><mo>.</mo>`,
      ),
    ).toBe("{1, x ≥ 0; 2, x &lt; 0}.");
    expect(
      await mathml('<mover accent="true"><mi mathvariant="bold-italic">w</mi><mo>¯</mo></mover>'),
    ).toBe("<b>w̄</b>");
    // A name that the page has slanted stays so; one letter, or an upright name, is plain.
    expect(await mathml("<mi>𝑡</mi><mo>=</mo><mi>𝑙𝑒𝑛𝑔𝑡ℎ</mi><mo>/</mo><mi>max</mi>")).toBe(
      "t = <i>length</i>/max",
    );
    expect(await mathml('<mi mathvariant="italic">top</mi><mo>+</mo><mi>low</mi>')).toBe(
      "<i>top</i> + low",
    );
    expect(tex("\\mathit{diff}(x) + \\mathit{a} + \\textit{high}")).toBe(
      "<i>diff</i>(x) + a + <i>high</i>",
    );
    expect(await mathml("<mi>X</mi><mover><mo>→</mo><mi>d</mi></mover><mi>Y</mi>")).toBe(
      "X →<sup>d</sup> Y",
    );
  });
});

describe("formulas in the text of a page", () => {
  const script = '<script src="https://cdn.example/mathjax/tex.js"></script>';

  it("writes a wiki's picture of a formula as text, or keeps the picture", async () => {
    const img = (alt: string) =>
      `<img class="mwe-math-fallback-image-inline" src="https://wiki.example/math/render/svg/a" alt="{\\displaystyle ${alt}}">`;
    expect(await body(`<p>So ${img("\\frac{a}{bc}")} is small.</p>`)).toContain(
      "<p>So a/(bc) is small.</p>",
    );
    const doc = await parseHtml(
      `<body><p>So ${img("\\begin{pmatrix}a\\\\b\\end{pmatrix}")} is a column.</p></body>`,
    );
    const s = sanitise(doc.body, { title: "", notes: new Map() });
    expect(s.images).toHaveLength(1);
    expect(s.images[0]).toMatchObject({ formula: true });
    expect(s.images[0]?.alt).toContain("pmatrix");
  });

  it("keeps the TeX of a formula with no safe line", async () => {
    const m =
      '<math alttext="\\begin{matrix}a&b\\\\c&d\\end{matrix}"><mtable><mtr><mtd><mi>a</mi></mtd></mtr></mtable><mi>x</mi></math>';
    expect(await body(`<p>The column ${m} is short.</p>`)).toContain("\\begin{matrix}");
  });

  it("writes TeX the page draws by a script, over line breaks too", async () => {
    expect(await body(`${script}<p>Take \\(x^{a+b}\\) and $$\\frac{a+b}<br>{c}$$ now.</p>`)).toBe(
      '<p>Take x<sup>a+b</sup> and</p>\n<p class="formula">(a + b)/c</p>\n<p class="goes-on">now.</p>\n',
    );
    // The stop belongs to the formula's line; what follows is the same paragraph.
    expect(await body(`${script}<p>So \\[a=b\\], <b>Where</b> a is small.</p>`)).toBe(
      '<p>So</p>\n<p class="formula">a = b,</p>\n<p class="goes-on"><b>Where</b> a is small.</p>\n',
    );
    // A cell keeps its line, and so does a page whose settings set "$$" in the line.
    expect(
      await body(`${script}<table><tr><td>a $$x$$ b</td><td>c</td></tr></table>`),
    ).not.toContain("formula");
    const inline = "<script>MathJax = { tex: { inlineMath: [['$$', '$$']] } };</script>";
    expect(await body(`${inline}${script}<p>Take $$x$$ now.</p>`)).toBe("<p>Take x now.</p>\n");
  });

  it("reads a formula with character references in it", async () => {
    expect(await body(`${script}<p>Let \\(a&gt;0\\), $$x &#8211; y &lt; 1$$ and more.</p>`)).toBe(
      '<p>Let a &gt; 0,</p>\n<p class="formula">x − y &lt; 1</p>\n<p class="goes-on">and more.</p>\n',
    );
  });

  it("leaves dollars, code and pages that draw no formulas alone", async () => {
    const p = "<p>From $5 to $10, or \\(x^2\\) as typed.</p>";
    expect(await body(p)).toContain("$5 to $10, or \\(x^2\\) as typed.");
    const drawn = await body(`${script}<p>From $5 to $10 in <code>\\(x^2\\)</code>.</p>`);
    expect(drawn).toContain("$5 to $10 in <code>\\(x^2\\)</code>");
  });

  it("reads $ … $ where the page's settings say so", async () => {
    const set = `<script>MathJax = { tex: { inlineMath: [['$', '$']] } };</script>${script}`;
    expect(await body(`${set}<p>Let $x^2$ cost $5 or $6 each.</p>`)).toBe(
      "<p>Let x<sup>2</sup> cost $5 or $6 each.</p>\n",
    );
  });

  it("prints a formula drawn by a script once", async () => {
    const katex =
      '<span class="katex"><span class="katex-mathml"><math><semantics><msup><mi>x</mi><mn>2</mn></msup><annotation encoding="application/x-tex">x^2</annotation></semantics></math></span><span class="katex-html" aria-hidden="true">x2</span></span>';
    expect(await body(`<p>So ${katex} grows.</p>`)).toBe("<p>So x<sup>2</sup> grows.</p>\n");
    const old =
      '<span class="MathJax_Preview">x2</span><span class="MathJax">x2</span><script type="math/tex">x^2</script>';
    expect(await body(`<p>So ${old} grows.</p>`)).toBe("<p>So x<sup>2</sup> grows.</p>\n");
  });

  it("marks TeX without changing the words Readability sees", async () => {
    const doc = await parseHtml(`<body>${script}<p>Take \\(x\\) and \\[y\\] now.</p></body>`);
    markFormulas(doc);
    expect(all(doc, `[${TEX_MARK}]`)).toHaveLength(2);
    expect(textOf(doc.querySelector("p"))).toBe("Take \\(x\\) and \\[y\\] now.");
  });
});

describe("display formulas and the sentence round them", () => {
  const m = '<math display="block"><mi>a</mi><mo>=</mo><mi>b</mi></math>';

  it("does not indent the rest of the sentence as a new paragraph", async () => {
    const out = await body(`<p>We have</p>${m}<p>where b is small.</p><p>Then we stop.</p>`);
    expect(out).toContain('<p class="formula">a = b</p>\n<p class="goes-on">where b is small.</p>');
    expect(out).toContain("<p>Then we stop.</p>");
  });

  it("leaves a small letter after ordinary text and a capital after a formula alone", async () => {
    const out = await body(`<p>One.</p><p>iPhones sell.</p>${m}<p>Next we go on.</p>`);
    expect(out).toContain("<p>iPhones sell.</p>");
    expect(out).toContain("<p>Next we go on.</p>");
  });

  it("goes on in a note too", async () => {
    const note = `<p>We have</p>${m}<p>where b is small.</p>`;
    const doc = await parseHtml(`<body><div>${note}</div></body>`);
    const main = await parseHtml('<body><p>Text<a data-h2e-noteref="n1">1</a>.</p></body>');
    const content = doc.querySelector("div") as Element;
    const s = sanitise(main.body, {
      title: "",
      notes: new Map([["n1", { key: "n1", label: "1", content }]]),
    });
    expect(s.notes).toContain('<p class="goes-on">where b is small.</p>');
  });

  it("sets formulas aligned by a table on lines, with their numbers", async () => {
    const inline = "<math><mi>a</mi><mo>=</mo><mi>b</mi></math>";
    const table = (cls: string) =>
      `<table class="${cls}"><tr><td></td><td>${inline}</td><td>(2)</td></tr></table>`;
    expect(await body(`<p>So</p>${table("eqn_table")}<p>as said.</p>`)).toBe(
      '<p>So</p>\n<p class="formula">a = b (2)</p>\n<p class="goes-on">as said.</p>\n',
    );
    expect(await body(`<p>So</p>${table("data")}<p>as said.</p>`)).toContain("<table");
    // A name that says how the table stands is no name for equations, nor has a table of
    // equations a head.
    for (const cls of ["x_tabular x_align_middle", "table align-center"])
      expect(await body(`<p>So</p>${table(cls)}<p>as said.</p>`)).toContain("<table");
    const head = table("equation").replace("<tr>", "<tr><th>n</th><th>x</th><th>y</th></tr><tr>");
    expect(await body(`<p>So</p>${head}<p>as said.</p>`)).toContain("<table");
  });
});

describe("a list of descriptions with no term", () => {
  it("is an indented block", async () => {
    expect(await body("<p>He said:</p><dl><dd>One line.</dd><dd>Two lines.</dd></dl>")).toBe(
      '<p>He said:</p>\n<div class="indented">\n<p>One line.</p>\n<p>Two lines.</p>\n</div>\n',
    );
  });
  it("is a formula when it holds one, and a list when it has terms", async () => {
    const out = await body("<p>So</p><dl><dd><math><mi>x</mi></math></dd></dl>");
    expect(out).toContain('<p class="formula">x</p>');
    expect(out).not.toContain("indented");
    expect(await body("<dl><dt>Cat</dt><dd>An animal.</dd></dl>")).toContain("<dt>Cat</dt>");
  });
});

describe("what stands beside a formula", () => {
  const drawn = '<script src="mathjax.js"></script>';

  it("reads the words between two displays as words", async () => {
    const out = await body(
      `${drawn}<p>One, $$ a = b, $$ so we get $$<br>c = \\alpha<br>+ 1, $$ which leads to<br>$$ d<br>= e. $$</p>`,
    );
    expect(out).toContain("which leads to");
    expect(out).toContain("c = α + 1,");
    expect(out).toContain("d = e.");
    expect(out).not.toContain("$$");
  });

  it("keeps a joining word apart from the formulas beside it, and an index as it is", async () => {
    const x = "<mi>x</mi>";
    expect(await mathml(`${x}<mtext>and</mtext><mi>y</mi>`)).toBe("x and y");
    expect(await mathml(`<msub>${x}<mtext>max</mtext></msub><mi>y</mi>`)).toBe("x<sub>max</sub>y");
  });

  it("shows the TeX where one letter in two script faces means two things", async () => {
    const m = (face: string, letter: string) =>
      `<math alttext="\\${face}{${letter}}u"><mi>𝒢</mi><mi>u</mi></math>`;
    const both = await body(`<p>Let ${m("mathcal", "G")} and ${m("mathscr", "G")} differ.</p>`);
    expect(both).toBe("<p>Let 𝒢u and \\mathscr{G}u differ.</p>\n");
    const one = await body(`<p>Let ${m("mathcal", "F")} and ${m("mathscr", "G")} differ.</p>`);
    expect(one).toBe("<p>Let 𝒢u and 𝒢u differ.</p>\n");
  });

  it("prints a sign set as a small picture, and no other icon", async () => {
    const img = (alt: string) =>
      `<img src="https://a.example/s.png" width="25" height="30" alt="${alt}">`;
    expect(await body(`<p>${img("\\oiint")} E = 0 there</p>`)).toBe("<p>∯ E = 0 there</p>\n");
    expect(await body(`<p>${img("Print")} the page here</p>`)).not.toContain("Print");
  });
});
