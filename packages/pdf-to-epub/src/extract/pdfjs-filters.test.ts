// W-1295: pages whose drawing pdf.js would do with SVG filters draw without a document.

import { describe, expect, it } from "vitest";
import { pdfjsExtractor, workerFilterFactory } from "./pdfjs.ts";

/** A one-page PDF from its objects (numbered from 1; the catalog first, then the page tree). */
function rawPdf(objects: string[]): Uint8Array {
  let out = "%PDF-1.7\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

const stream = (dict: string, body: string) =>
  `<< ${dict} /Length ${body.length} >>\nstream\n${body}\nendstream`;

/** One page per feature that pdf.js draws with a filter: a transfer function, a luminosity
 * soft mask, an alpha soft mask with a transfer function, a knockout group at half opacity. */
function featurePdf(repetitions = 1): Uint8Array {
  const invert = "<< /FunctionType 2 /Domain [0 1] /C0 [1] /C1 [0] /N 1 >>";
  const group = "/Type /XObject /Subtype /Form /BBox [0 0 200 200] /Group << /S /Transparency";
  const pages = [
    // 1: transfer function
    { gs: `<< /TR ${invert} >>`, body: "/G gs 0.2 0.4 0.6 rg 20 20 160 160 re f" },
    // 2: luminosity soft mask
    {
      gs: "<< /SMask << /Type /Mask /S /Luminosity /G 9 0 R >> >>",
      body: "q /G gs 0 0 1 rg 0 0 200 200 re f Q ".repeat(repetitions),
    },
    // 3: alpha soft mask with a transfer function
    {
      gs: `<< /SMask << /Type /Mask /S /Alpha /G 9 0 R /TR ${invert} >> >>`,
      body: "/G gs 1 0 0 rg 0 0 200 200 re f",
    },
    // 4: a knockout group drawn at half opacity
    { gs: "<< /ca 0.5 /CA 0.5 >>", body: "/G gs /K Do" },
  ];
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + i * 1} 0 R`).join(" ")}] /Count ${pages.length} >>`,
  ];
  // Pages are objects 3-6, their contents 11-14; 9 is the mask's group, 10 the knockout form.
  pages.forEach((_, i) => {
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents ${11 + i} 0 R /Resources << /ExtGState << /G ${15 + i} 0 R >> /XObject << /K 10 0 R >> >> >>`,
    );
  });
  objects.push("<< >>", "<< >>"); // 7, 8: unused
  objects.push(stream(`${group} /CS /DeviceGray >>`, "0.8 g 40 40 120 120 re f"));
  objects.push(
    stream(
      `${group} /K true /I true >>`,
      "1 0 0 rg 20 20 120 120 re f 0 0 1 rg 60 60 120 120 re f",
    ),
  );
  for (const p of pages) objects.push(stream("", p.body));
  for (const p of pages) objects.push(p.gs);
  return rawPdf(objects);
}

async function drawAll(FilterFactory: unknown): Promise<Array<string | Uint8ClampedArray>> {
  await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({
    data: featurePdf(),
    verbosity: 0,
    ...(FilterFactory ? { FilterFactory } : {}),
  } as Parameters<typeof pdfjs.getDocument>[0]);
  const doc = await task.promise;
  const out: Array<string | Uint8ClampedArray> = [];
  try {
    const factory = (
      doc as unknown as {
        canvasFactory: { create(w: number, h: number): { canvas: unknown; context: unknown } };
      }
    ).canvasFactory;
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale: 0.5 });
      const { canvas, context } = factory.create(viewport.width, viewport.height);
      type Params = Parameters<typeof page.render>[0];
      try {
        await page.render({
          canvas: canvas as Params["canvas"],
          canvasContext: context as Params["canvasContext"],
          viewport,
          annotationMode: 0,
        }).promise;
        const ctx = context as { getImageData(...a: number[]): { data: Uint8ClampedArray } };
        out.push(ctx.getImageData(0, 0, viewport.width, viewport.height).data);
      } catch (err) {
        out.push(String(err));
      }
    }
  } finally {
    await task.destroy();
  }
  return out;
}

describe("W-1295 no SVG filters without a document", () => {
  it("is used wherever there is no document", () => {
    expect("document" in globalThis).toBe(false);
    expect(workerFilterFactory()).toBeDefined();
  });

  it("makes no filter, for every kind pdf.js asks for", () => {
    const Factory = workerFilterFactory() as new () => Record<string, (...a: unknown[]) => unknown>;
    const f = new Factory();
    for (const name of [
      "addFilter",
      "addHCMFilter",
      "addAlphaFilter",
      "addLuminosityFilter",
      "addKnockoutFilter",
      "addHighlightHCMFilter",
      "addSelectionHCMFilter",
      "addSelectionFilter",
    ])
      expect(f[name]?.([new Uint8Array(256)])).toBe("none");
    expect(f.createSelectionStyle?.()).toBeNull();
  });

  it("draws, as pdf.js does in Node, the pages a filter-making factory fails on", async () => {
    const asked: string[] = [];
    // A worker's view of pdf.js's document-backed factory: every filter it makes needs the DOM.
    const noDom = new Proxy(class {}, {
      construct: () =>
        new Proxy(
          { destroy() {} },
          {
            get(target, key) {
              if (key in target) return target[key as keyof typeof target];
              return (maps?: unknown) => {
                // A transfer function's "no maps" makes no filter there either.
                if (key === "addFilter" && !maps) return "none";
                asked.push(String(key));
                throw new TypeError("Cannot read properties of undefined (reading 'URL')");
              };
            },
          },
        ),
    });
    const failing = await drawAll(noDom);
    // The knockout group asks for its filter only where the canvas takes filters (a browser's).
    expect(failing.map((r) => typeof r === "string")).toEqual([true, true, true, false]);
    expect(asked).toEqual(["addFilter", "addLuminosityFilter", "addAlphaFilter"]);
    const plain = await drawAll(undefined);
    const ours = await drawAll(workerFilterFactory());
    expect(ours.every((r) => typeof r !== "string")).toBe(true);
    expect(ours).toEqual(plain);
  });
});

it("W-1294/W-2453: a crop through repeated luminosity masks matches a direct drawing", async () => {
  const bytes = featurePdf(2);
  async function crop(stream: boolean) {
    const session = await pdfjsExtractor().open(bytes);
    try {
      if (stream) for await (const _ of session.pages());
      const result = await session.render?.(1, {
        scale: 2,
        raw: true,
        box: { x: 20, y: 20, width: 60, height: 60 },
      });
      if (!result?.rgba) throw new Error("Missing mask drawing");
      expect(result.rgba.width).toBe(120);
      return Buffer.from(result.rgba.data);
    } finally {
      await session.close();
    }
  }
  const plain = await crop(false);
  expect(plain.subarray(0, 4)).not.toEqual(plain.subarray(-4));
  expect((await crop(true)).equals(plain)).toBe(true);
});

it("W-2453: successive independent masks need bounded live canvases", async () => {
  await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  async function peak(count: number) {
    const task = pdfjs.getDocument({ data: featurePdf(count), verbosity: 0 });
    try {
      const doc = await task.promise;
      const page = await doc.getPage(2);
      type Params = Parameters<typeof page.render>[0];
      type Surface = { canvas: Params["canvas"]; context: Params["canvasContext"] };
      const factory = (
        doc as unknown as {
          canvasFactory: { create(w: number, h: number): Surface; destroy(t: Surface): void };
        }
      ).canvasFactory;
      const create = factory.create.bind(factory),
        destroy = factory.destroy.bind(factory);
      const target = create(100, 100);
      const live = new Set<Surface>();
      let max = 0;
      factory.create = (w, h) => {
        const entry = create(w, h);
        live.add(entry);
        max = Math.max(max, live.size);
        return entry;
      };
      factory.destroy = (entry) => {
        live.delete(entry);
        destroy(entry);
      };
      await page.render({
        canvas: target.canvas,
        canvasContext: target.context,
        viewport: page.getViewport({ scale: 0.5 }),
      } as Params).promise;
      expect(max).toBeGreaterThan(0);
      return max;
    } finally {
      await task.destroy();
    }
  }
  expect(await peak(12)).toBe(await peak(3));
});
