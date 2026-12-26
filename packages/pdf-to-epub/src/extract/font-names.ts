// W-2296: the names a font program gives its own glyphs. pdf.js reads a font's codes with the
// PDF's encoding, and where the PDF has none and the program names a glyph pdf.js doesn't know
// ("Delta1"), the code itself comes through as a character. The names are still in the CFF table
// of the font pdf.js hands on.

/** The names in a CFF font's string table, some of the font itself among them. The usual Latin
 * names ("one", "A") are never in it. Empty for a font of another kind. */
export function programNames(font: Uint8Array): string[] {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength);
  try {
    // an OpenType font around it, or the bare table
    let at = 0;
    if (view.getUint32(0) === 0x4f54544f) {
      const tables = view.getUint16(4);
      for (let i = 0; i < tables && !at; i++)
        if (view.getUint32(12 + 16 * i) === 0x43464620) at = view.getUint32(12 + 16 * i + 8);
      if (!at) return [];
    }
    if (font[at] !== 1) return [];
    /** An index's entries (start and end), and where it ends. */
    const index = (p: number): [Array<[number, number]>, number] => {
      const count = view.getUint16(p);
      if (!count) return [[], p + 2];
      const size = view.getUint8(p + 2);
      const offset = (i: number) => {
        let n = 0;
        for (let k = 0; k < size; k++) n = n * 256 + view.getUint8(p + 3 + i * size + k);
        return n;
      };
      const base = p + 2 + (count + 1) * size;
      const entries: Array<[number, number]> = [];
      for (let i = 0; i < count; i++) entries.push([base + offset(i), base + offset(i + 1)]);
      return [entries, base + offset(count)];
    };
    // the font's name, its dictionary, then the strings
    const [, dictionary] = index(at + view.getUint8(at + 2));
    const [, strings] = index(dictionary);
    return index(strings)[0].map(([a, b]) => String.fromCharCode(...font.subarray(a, b)));
  } catch {
    // a table cut short
    return [];
  }
}

/** The Greek capitals no Latin letter is drawn like, by their glyphs' names. */
const CAPITALS = new Map([
  ["Gamma", "Γ"],
  ["Delta", "Δ"],
  ["Theta", "Θ"],
  ["Lambda", "Λ"],
  ["Xi", "Ξ"],
  ["Pi", "Π"],
  ["Sigma", "Σ"],
  ["Upsilon", "Υ"],
  ["Phi", "Φ"],
  ["Psi", "Ψ"],
  ["Omega", "Ω"],
]);

/** The Greek capitals among names of glyphs, a letter's other forms too ("Delta1", "Phi.alt"). */
export function greekCapitals(names: readonly string[]): string[] {
  const letters = names.map((name) => CAPITALS.get(name.replace(/(?:\d|\..*)$/, "")));
  return [...new Set(letters.filter((c) => c !== undefined))];
}
