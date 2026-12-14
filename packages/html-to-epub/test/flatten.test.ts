import { describe, expect, it } from "vitest";
import { nodeSvgRenderer, plainSvg } from "../src/node.ts";

const NS = 'xmlns="http://www.w3.org/2000/svg"';

describe("an SVG made plain for Skia", () => {
  it("writes the style sheet and style attributes as attributes, in cascade order", () => {
    const out = plainSvg(
      `<svg ${NS} width="10" height="10"><style>
        /* a note */ .a { stroke: red; stroke-width: 2px } #b { stroke: blue }
        rect.a { fill: green } .t { font: bold 12px 'Open Sans', sans-serif }
        .a:hover { stroke: black } @media print { .a { stroke: pink } }
      </style>
      <rect class="a" id="b" stroke="gray" style="stroke-width: 3"/>
      <rect class="a"/><text class="t">x</text></svg>`,
    );
    expect(out).not.toContain("<style");
    // the id beats the class, the style attribute beats the sheet, px goes
    expect(out).toMatch(/<rect [^>]*stroke="blue"[^>]*>/);
    expect(out).toMatch(/<rect [^>]*stroke-width="3"[^>]*id="b"/);
    expect(out).toMatch(/<rect fill="green" stroke-width="2" stroke="red" class="a"/);
    expect(out).toContain(`font-family="'Open Sans', sans-serif"`);
    expect(out).toContain('font-weight="bold"');
    expect(out).toContain('font-size="12"');
    expect(out).not.toContain("pink");
    expect(out).not.toContain("black");
  });

  it("draws markers as shapes at the vertices they mark, turned along the line", () => {
    const out = plainSvg(
      `<svg ${NS} width="100" height="100"><defs>
        <marker id="m" refX="5" refY="2" markerWidth="10" markerHeight="4" orient="auto-start-reverse"><path d="M0 0L10 2L0 4z"/></marker>
        <marker id="v" viewBox="0 0 20 20" refX="10" refY="10" markerWidth="5" markerHeight="5" markerUnits="userSpaceOnUse" orient="auto"><circle cx="10" cy="10" r="10"/></marker>
      </defs>
      <line x1="0" y1="0" x2="0" y2="50" stroke-width="2" marker-end="url(#m)" marker-start="url(#m)"/>
      <path d="M10 10 h20 v20 C 30 40, 40 50, 50 50" marker-mid="url(#v)"/></svg>`,
    );
    expect(out).not.toContain("<marker");
    expect(out).not.toContain("marker-end");
    // the line's end: pointing down (90°), scaled by the stroke width; its start reversed
    expect(out).toContain(
      '<g transform="translate(0 50) rotate(90) scale(2) translate(-5 -2)"><path d="M0 0L10 2L0 4z"',
    );
    expect(out).toContain('<g transform="translate(0 0) rotate(270) scale(2) translate(-5 -2)">');
    // the path's middle vertices: the corners turn half way; the viewBox scales by a quarter
    expect(out).toContain("translate(30 10) rotate(45) scale(0.25) translate(-10 -10)");
    expect(out).toContain("translate(30 30) rotate(90) scale(0.25) translate(-10 -10)");
    expect(out.match(/<circle/g)?.length).toBe(2);
  });

  it("writes text shifts in em as user units, from the text's own size", () => {
    const out = plainSvg(
      `<svg ${NS} width="100" height="40" font-size="20"><style>tspan.e { font-size: 50% }</style>
      <text x="1em" y="30">2<tspan class="e" dy="-0.4em">x</tspan><tspan dx="1ex 2">y</tspan></text></svg>`,
    );
    expect(out).toContain('<text x="20" y="30">');
    expect(out).toMatch(/<tspan [^>]*dy="-4"/);
    expect(out).toContain('dx="10 2"');
  });

  it("leaves markup with no SVG root as it was", () => {
    expect(plainSvg("<g><rect/></g>")).toBe("<g><rect/></g>");
  });

  it.skipIf(!nodeSvgRenderer())("draws an arrowhead set by a style sheet", async () => {
    const render = nodeSvgRenderer();
    if (!render) return;
    const svg = `<svg ${NS} width="100" height="40" viewBox="0 0 100 40"><defs><style>.a{stroke:#000;stroke-width:2;marker-end:url(#h)}</style><marker id="h" refX="8" refY="3.5" markerWidth="10" markerHeight="7" orient="auto"><polygon points="0 0, 10 3.5, 0 7" fill="red"/></marker></defs><line x1="5" y1="20" x2="80" y2="20" class="a"/></svg>`;
    const px = await render(svg, 100, 40);
    expect(px).toBeTruthy();
    let red = 0;
    const d = px?.data ?? new Uint8ClampedArray();
    for (let i = 0; i < d.length; i += 4)
      if ((d[i] ?? 0) > 200 && (d[i + 1] ?? 0) < 60 && (d[i + 3] ?? 0) > 200) red++;
    expect(red).toBeGreaterThan(50);
  });
});
