// W-119 (new in language round): the ActualText of marked-content spans. pdf.js reads text only
// through each font's ToUnicode map and does not pass on `/Span <</ActualText (…)>> BDC`. Browsers
// (Chromium/Skia) and other careful writers put a complex-script cluster's real text there: the
// Devanagari pre-base ि, conjuncts and Arabic contextual forms have no Unicode of their own, so
// their glyphs map to nothing (pdf.js gives U+0000) and only the span says "धि".
//
// This is a small, read-only PDF reader for exactly that: find the page objects, decode their
// content streams (and the forms they draw), and list every BDC operator in drawing order with its
// ActualText, if any. pdf.js reports the same BDC operators as `beginMarkedContentProps` items, so
// the k-th one here is the k-th one there; the extractor checks that the counts agree before it
// uses anything. It reads lazily: nothing is parsed until a page shows the symptom.

import { inflateSync, unzlibSync } from "fflate";

type Value = number | boolean | null | Name | Ref | Uint8Array | Value[] | Dict | Stream | Keyword;
class Name {
  readonly name: string;
  constructor(name: string) {
    this.name = name;
  }
}
class Ref {
  readonly num: number;
  constructor(num: number) {
    this.num = num;
  }
}
class Keyword {
  readonly word: string;
  constructor(word: string) {
    this.word = word;
  }
}
type Dict = Map<string, Value>;
interface Stream {
  dict: Dict;
  start: number;
  end: number;
}
const isDict = (v: unknown): v is Dict => v instanceof Map;
const isStream = (v: unknown): v is Stream =>
  typeof v === "object" && v !== null && "dict" in v && "start" in v;

const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set([40, 41, 60, 62, 91, 93, 123, 125, 47, 37]);

/** A tokenizer and object parser over PDF bytes (objects and content streams alike). */
class Lexer {
  pos: number;
  readonly b: Uint8Array;
  readonly end: number;
  constructor(b: Uint8Array, start = 0, end = b.length) {
    this.b = b;
    this.pos = start;
    this.end = end;
  }

  skipSpace(): void {
    const { b } = this;
    while (this.pos < this.end) {
      const c = b[this.pos] as number;
      if (WS.has(c)) this.pos++;
      else if (c === 37) {
        while (this.pos < this.end && b[this.pos] !== 10 && b[this.pos] !== 13) this.pos++;
      } else break;
    }
  }

  /** The next token as a value; "[", "]", "<<", ">>" come back as keywords. */
  token(): Value | undefined {
    this.skipSpace();
    const { b } = this;
    if (this.pos >= this.end) return undefined;
    const c = b[this.pos] as number;
    if (c === 47) {
      this.pos++;
      let s = "";
      while (this.pos < this.end) {
        const d = b[this.pos] as number;
        if (WS.has(d) || DELIM.has(d)) break;
        if (d === 35 && this.pos + 2 < this.end) {
          s += String.fromCharCode(
            Number.parseInt(
              String.fromCharCode(b[this.pos + 1] as number, b[this.pos + 2] as number),
              16,
            ) || 0,
          );
          this.pos += 3;
          continue;
        }
        s += String.fromCharCode(d);
        this.pos++;
      }
      return new Name(s);
    }
    if (c === 40) return this.literal();
    if (c === 60) {
      if (b[this.pos + 1] === 60) {
        this.pos += 2;
        return new Keyword("<<");
      }
      return this.hex();
    }
    if (c === 62 && b[this.pos + 1] === 62) {
      this.pos += 2;
      return new Keyword(">>");
    }
    if (c === 91 || c === 93 || c === 123 || c === 125) {
      this.pos++;
      return new Keyword(String.fromCharCode(c));
    }
    let s = "";
    while (this.pos < this.end) {
      const d = b[this.pos] as number;
      if (WS.has(d) || DELIM.has(d)) break;
      s += String.fromCharCode(d);
      this.pos++;
    }
    if (s === "") {
      this.pos++; // a stray delimiter (")" or ">"): skip it
      return new Keyword("");
    }
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(s)) return Number(s);
    if (s === "true") return true;
    if (s === "false") return false;
    if (s === "null") return null;
    return new Keyword(s);
  }

  private literal(): Uint8Array {
    const { b } = this;
    const out: number[] = [];
    let depth = 0;
    this.pos++;
    while (this.pos < this.end) {
      const c = b[this.pos++] as number;
      if (c === 92) {
        const d = b[this.pos++] as number;
        const esc: Record<number, number> = { 110: 10, 114: 13, 116: 9, 98: 8, 102: 12 };
        if (d in esc) out.push(esc[d] as number);
        else if (d >= 48 && d <= 55) {
          let n = d - 48;
          for (
            let k = 0;
            k < 2 && (b[this.pos] as number) >= 48 && (b[this.pos] as number) <= 55;
            k++
          )
            n = n * 8 + ((b[this.pos++] as number) - 48);
          out.push(n & 255);
        } else if (d === 13) {
          if (b[this.pos] === 10) this.pos++;
        } else if (d !== 10) out.push(d);
        continue;
      }
      if (c === 40) depth++;
      else if (c === 41) {
        if (depth === 0) break;
        depth--;
      }
      out.push(c);
    }
    return Uint8Array.from(out);
  }

  private hex(): Uint8Array {
    const { b } = this;
    this.pos++;
    let digits = "";
    while (this.pos < this.end && b[this.pos] !== 62) {
      const c = b[this.pos++] as number;
      if (!WS.has(c)) digits += String.fromCharCode(c);
    }
    this.pos++;
    if (digits.length % 2) digits += "0";
    const out = new Uint8Array(digits.length / 2);
    for (let i = 0; i < out.length; i++)
      out[i] = Number.parseInt(digits.slice(2 * i, 2 * i + 2), 16) || 0;
    return out;
  }

  /** A whole value: arrays, dictionaries and "n g R" references are assembled. */
  value(): Value | undefined {
    const t = this.token();
    if (t instanceof Keyword) {
      if (t.word === "[") {
        const arr: Value[] = [];
        for (;;) {
          const save = this.pos;
          const n = this.token();
          if (n === undefined) return arr;
          if (n instanceof Keyword && n.word === "]") return arr;
          this.pos = save;
          const v = this.value();
          if (v === undefined) return arr;
          arr.push(v);
        }
      }
      if (t.word === "<<") {
        const dict: Dict = new Map();
        for (;;) {
          const k = this.token();
          if (k === undefined || (k instanceof Keyword && k.word === ">>")) return dict;
          if (!(k instanceof Name)) continue;
          const v = this.value();
          if (v === undefined) return dict;
          dict.set(k.name, v);
        }
      }
      return t;
    }
    if (typeof t === "number" && Number.isInteger(t)) {
      // "n g R": look ahead two tokens.
      const save = this.pos;
      const g = this.token();
      if (typeof g === "number" && Number.isInteger(g)) {
        const r = this.token();
        if (r instanceof Keyword && r.word === "R") return new Ref(t);
      }
      this.pos = save;
    }
    return t;
  }
}

/** PDF text strings: UTF-16BE with a byte-order mark, UTF-8 with one, else PDFDocEncoding. */
export function decodeTextString(bytes: Uint8Array): string {
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    let s = "";
    for (let i = 2; i + 1 < bytes.length; i += 2)
      s += String.fromCharCode(((bytes[i] as number) << 8) | (bytes[i + 1] as number));
    return s;
  }
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf)
    return new TextDecoder().decode(bytes.subarray(3));
  // PDFDocEncoding agrees with Latin-1 for the printable characters that matter here.
  return String.fromCharCode(...bytes);
}

const MAX_FORM_DEPTH = 8;

export interface ActualTextReader {
  /**
   * Every BDC operator of a page (its content streams and the forms they draw, in drawing
   * order): its ActualText, or undefined when it has none. Undefined when the page can't be read.
   */
  page(index: number): Array<string | undefined> | undefined;
}

export function actualTextReader(bytes: Uint8Array): ActualTextReader {
  let pages: Array<{ dict: Dict; resources?: Dict }> | undefined;
  let failed = false;
  const offsets = new Map<number, number>();
  const compressed = new Map<number, { stream: number; index: number }>();
  const cache = new Map<number, Value>();
  let objStmsLoaded = false;

  const latin1 = () => {
    let s = "";
    const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH)
      s += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + CH)));
    return s;
  };

  let text = "";
  const index = () => {
    text = latin1();
    if (/\/Encrypt\s/.test(text)) throw new Error("encrypted");
    const re = /(?:^|[^\d])(\d+)\s+(\d+)\s+obj\b/g;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      offsets.set(Number(m[1]), m.index + m[0].length);
    }
  };

  const loadObjStms = () => {
    objStmsLoaded = true;
    const re = /\/Type\s*\/ObjStm\b/g;
    const seen = new Set<number>();
    const headers = [...offsets].sort((a, b) => a[1] - b[1]);
    for (let m = re.exec(text); m; m = re.exec(text)) {
      // The object whose header precedes this occurrence.
      let lo = 0;
      let hi = headers.length - 1;
      let num: number | undefined;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const h = headers[mid] as [number, number];
        if (h[1] <= m.index) {
          num = h[0];
          lo = mid + 1;
        } else hi = mid - 1;
      }
      if (num === undefined || seen.has(num)) continue;
      seen.add(num);
      const s = get(num);
      if (!isStream(s)) continue;
      const data = streamData(s);
      if (!data) continue;
      const n = s.dict.get("N");
      if (typeof n !== "number") continue;
      const lx = new Lexer(data);
      for (let i = 0; i < n; i++) {
        const objNum = lx.token();
        lx.token();
        if (typeof objNum !== "number") break;
        if (!offsets.has(objNum) && !compressed.has(objNum))
          compressed.set(objNum, { stream: num, index: i });
      }
    }
  };

  const fromObjStm = (stream: number, idx: number): Value | undefined => {
    const s = get(stream);
    if (!isStream(s)) return undefined;
    const data = streamData(s);
    const first = s.dict.get("First");
    if (!data || typeof first !== "number") return undefined;
    const lx = new Lexer(data);
    let off: number | undefined;
    for (let i = 0; i <= idx; i++) {
      lx.token();
      const o = lx.token();
      if (i === idx && typeof o === "number") off = o;
    }
    if (off === undefined) return undefined;
    return new Lexer(data, first + off).value();
  };

  const get = (num: number): Value | undefined => {
    if (cache.has(num)) return cache.get(num);
    let v: Value | undefined;
    const off = offsets.get(num);
    if (off !== undefined) {
      const lx = new Lexer(bytes, off);
      v = lx.value();
      if (isDict(v)) {
        const save = lx.pos;
        const kw = lx.token();
        if (kw instanceof Keyword && kw.word === "stream") {
          let start = lx.pos;
          if (bytes[start] === 13) start++;
          if (bytes[start] === 10) start++;
          let len = v.get("Length");
          if (len instanceof Ref) len = get(len.num);
          let end = typeof len === "number" ? start + len : -1;
          if (end < 0 || end > bytes.length || !text.startsWith("endstream", skipWs(end))) {
            end = text.indexOf("endstream", start);
            if (end < 0) end = bytes.length;
          }
          v = { dict: v, start, end };
        } else lx.pos = save;
      }
    } else {
      if (!objStmsLoaded) loadObjStms();
      const c = compressed.get(num);
      if (c) v = fromObjStm(c.stream, c.index);
    }
    cache.set(num, v ?? null);
    return v;
  };
  const skipWs = (p: number) => {
    while (p < bytes.length && WS.has(bytes[p] as number)) p++;
    return p;
  };
  const deref = (v: Value | undefined, depth = 0): Value | undefined =>
    v instanceof Ref && depth < 16 ? deref(get(v.num), depth + 1) : v;

  const streamData = (s: Stream): Uint8Array | undefined => {
    const raw = bytes.subarray(s.start, s.end);
    let filter = deref(s.dict.get("Filter"));
    if (Array.isArray(filter)) {
      if (filter.length > 1) return undefined;
      filter = deref(filter[0]);
    }
    if (filter === undefined || filter === null) return raw;
    if (!(filter instanceof Name) || (filter.name !== "FlateDecode" && filter.name !== "Fl"))
      return undefined;
    const parms = deref(s.dict.get("DecodeParms"));
    let out: Uint8Array;
    try {
      out = unzlibSync(raw);
    } catch {
      try {
        out = inflateSync(raw.subarray(2));
      } catch {
        return undefined;
      }
    }
    const predictor = isDict(parms) ? parms.get("Predictor") : undefined;
    if (typeof predictor === "number" && predictor >= 10) {
      const cols = isDict(parms) ? Number(parms.get("Columns") ?? 1) : 1;
      return unpredictPng(out, cols);
    }
    return out;
  };

  const loadPages = () => {
    index();
    const roots = [...text.matchAll(/\/Root\s+(\d+)\s+\d+\s+R/g)];
    const rootNum = roots.at(-1)?.[1];
    if (!rootNum) throw new Error("no catalog");
    const catalog = deref(get(Number(rootNum)));
    if (!isDict(catalog)) throw new Error("no catalog");
    const list: Array<{ dict: Dict; resources?: Dict }> = [];
    const seen = new Set<Value>();
    const walk = (node: Value | undefined, resources: Dict | undefined, depth: number) => {
      const d = deref(node);
      if (!isDict(d) || seen.has(d) || depth > 64) return;
      seen.add(d);
      const res = deref(d.get("Resources"));
      const r = isDict(res) ? res : resources;
      const kids = deref(d.get("Kids"));
      if (Array.isArray(kids)) for (const k of kids) walk(k, r, depth + 1);
      else list.push({ dict: d, resources: r });
    };
    walk(catalog.get("Pages"), undefined, 0);
    return list;
  };

  /** The BDC operators of one content stream, recursing into the forms it draws. */
  const scan = (
    data: Uint8Array,
    resources: Dict | undefined,
    out: Array<string | undefined>,
    depth: number,
  ) => {
    const lx = new Lexer(data);
    const operands: Value[] = [];
    for (;;) {
      const save = lx.pos;
      const t = lx.token();
      if (t === undefined) return;
      if (t instanceof Keyword && (t.word === "[" || t.word === "<<")) {
        lx.pos = save;
        operands.push(lx.value() as Value);
        continue;
      }
      if (!(t instanceof Keyword)) {
        operands.push(t);
        continue;
      }
      switch (t.word) {
        case "BDC": {
          let props = deref(operands[1]);
          if (props instanceof Name) {
            const named = deref(resources?.get("Properties"));
            props = isDict(named) ? deref(named.get(props.name)) : undefined;
          }
          const at = isDict(props) ? deref(props.get("ActualText")) : undefined;
          out.push(at instanceof Uint8Array ? decodeTextString(at) : undefined);
          break;
        }
        case "Do": {
          const name = operands[0];
          const xobjects = deref(resources?.get("XObject"));
          const x =
            name instanceof Name && isDict(xobjects) ? deref(xobjects.get(name.name)) : undefined;
          if (isStream(x) && (deref(x.dict.get("Subtype")) as Name | undefined)?.name === "Form") {
            if (depth >= MAX_FORM_DEPTH) throw new Error("forms nest too deep");
            const formData = streamData(x);
            if (!formData) throw new Error("unreadable form");
            const res = deref(x.dict.get("Resources"));
            scan(formData, isDict(res) ? res : resources, out, depth + 1);
          }
          break;
        }
        case "BI": {
          // An inline image: skip its binary data up to "EI" between white space.
          const at = indexOfSeq(data, [73, 68], lx.pos); // ID
          if (at < 0) return;
          let p = at + 3;
          for (; p + 1 < data.length; p++) {
            if (
              data[p] === 69 &&
              data[p + 1] === 73 &&
              WS.has(data[p - 1] as number) &&
              (p + 2 >= data.length || WS.has(data[p + 2] as number))
            )
              break;
          }
          lx.pos = p + 2;
          break;
        }
      }
      operands.length = 0;
    }
  };

  return {
    page(i) {
      if (failed) return undefined;
      try {
        pages ??= loadPages();
        const page = pages[i];
        if (!page) return undefined;
        let contents = deref(page.dict.get("Contents"));
        if (!Array.isArray(contents)) contents = contents === undefined ? [] : [contents];
        const parts: Uint8Array[] = [];
        for (const c of contents as Value[]) {
          const s = deref(c);
          if (!isStream(s)) return undefined;
          const d = streamData(s);
          if (!d) return undefined;
          parts.push(d, Uint8Array.of(10));
        }
        const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
        let o = 0;
        for (const p of parts) {
          all.set(p, o);
          o += p.length;
        }
        const out: Array<string | undefined> = [];
        scan(all, page.resources, out, 0);
        return out;
      } catch {
        if (!pages) failed = true;
        return undefined;
      }
    },
  };
}

function indexOfSeq(data: Uint8Array, seq: number[], from: number): number {
  outer: for (let i = from; i + seq.length <= data.length; i++) {
    for (let k = 0; k < seq.length; k++) if (data[i + k] !== seq[k]) continue outer;
    return i;
  }
  return -1;
}

/** PNG predictors (xref and object streams sometimes use them). */
function unpredictPng(data: Uint8Array, columns: number): Uint8Array {
  const row = columns + 1;
  const rows = Math.floor(data.length / row);
  const out = new Uint8Array(rows * columns);
  const prev = new Uint8Array(columns);
  for (let r = 0; r < rows; r++) {
    const type = data[r * row] as number;
    for (let c = 0; c < columns; c++) {
      const x = data[r * row + 1 + c] as number;
      const a = c > 0 ? (out[r * columns + c - 1] as number) : 0;
      const b = prev[c] as number;
      const cc = c > 0 ? (prev[c - 1] as number) : 0;
      let v = x;
      if (type === 1) v = x + a;
      else if (type === 2) v = x + b;
      else if (type === 3) v = x + ((a + b) >> 1);
      else if (type === 4) {
        const p = a + b - cc;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - cc);
        v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : cc);
      }
      out[r * columns + c] = v & 255;
    }
    prev.set(out.subarray(r * columns, (r + 1) * columns));
  }
  return out;
}
