import { expect, it } from "vitest";
import { line, page as makePage } from "../../test/lines.ts";
import { photoAlbum, slideBlocks } from "./photo-slides.ts";

function page(index: number, photo = true) {
  const row = (text: string, y: number) => line(text, 26, y, { size: 18 });
  return makePage(
    index,
    photo
      ? [row("The mountain", 25), row("Peak", 160)]
      : [row("Travel", 25), row("We walk", 74), row("up the trail.", 96), row("Next stop", 150)],
    {
      width: 800,
      height: 450,
      images: photo
        ? [
            {
              id: "photo",
              box: { x: 16, y: 48, width: 768, height: 380 },
              pixelWidth: 1200,
              pixelHeight: 600,
            },
          ]
        : [],
    },
  );
}
const album = [page(0), page(1), page(2), page(3, false)];
it("requires a majority of separate captions over large photographs", () => {
  expect(photoAlbum(album)).toBe(true);
  expect(photoAlbum(album.slice(2))).toBe(false);
  expect(
    photoAlbum(
      album.map((p) => ({
        ...p,
        images: p.images.map((i) => ({ ...i, box: { ...i.box, y: 0 } })),
      })),
    ),
  ).toBe(false);
  expect(
    photoAlbum(album.map((p) => ({ ...p, images: p.images.map((i) => ({ ...i, mask: true })) }))),
  ).toBe(false);
});
it("keeps overlays in the rendered region and joins wrapped prose", async () => {
  const crops: number[] = [];
  const result = await slideBlocks(album, async (_, o) => {
    crops.push(o.box?.y ?? 0);
    return { rgba: { data: new Uint8ClampedArray(4), width: 1, height: 1 } };
  });
  expect(crops).toEqual([48, 48, 48]);
  expect(result?.blocks.filter((b) => b.kind === "figure")).toHaveLength(3);
  expect(result?.blocks.find((b) => b.kind === "figure")?.alt).toContain("Peak");
  expect(result?.blocks).toContainEqual(
    expect.objectContaining({
      kind: "paragraph",
      content: [{ kind: "text", text: "We walk up the trail." }],
    }),
  );
});
it("never returns a partial book on a failed render", async () => {
  expect(await slideBlocks(album, async () => undefined)).toBeUndefined();
});

it("uses only the screenshot region alongside wrapped bullet points", async () => {
  const sheet = makePage(
    1,
    [
      line("Options", 250, 30, { size: 24 }),
      line("• Select an item", 220, 80, { size: 20 }),
      line("to read its description.", 246, 111, { size: 20 }),
      line("• Return to the list", 220, 142, { size: 20 }),
    ],
    {
      width: 640,
      height: 400,
      images: [
        {
          id: "screen",
          box: { x: 0, y: 10, width: 175, height: 370 },
          pixelWidth: 350,
          pixelHeight: 740,
        },
      ],
    },
  );
  const result = await slideBlocks([sheet], async (_, o) => {
    expect(o.box).toEqual(sheet.images[0]?.box);
    return { rgba: { data: new Uint8ClampedArray(4), width: 1, height: 1 } };
  });
  const paras = result?.blocks.filter((b) => b.kind === "paragraph");
  expect(paras?.length).toBe(2);
  expect(paras?.[0]?.content).toEqual([
    { kind: "text", text: "• Select an item to read its description." },
  ]);
});
