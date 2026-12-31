import { describe, expect, it } from "vitest";
import type { Inline } from "../types.ts";
import { namesAddress, openableUrl, repairAddress, repairAddresses } from "./s18-addresses.ts";

const fix = (text: string, url: string) => repairAddress(text, url)?.join("");

describe("W-1933 a printed address set right from its link", () => {
  const doi = "https://doi.org/10.1016/S1053-8119(09)71511-3";
  it("takes out the spaces the address does not have", () => {
    expect(fix("https://doi . org / 10 . 1016 / S1053 - 8119(09)71511 - 3.", doi)).toBe(`${doi}.`);
    expect(fix("doi:10.1016/ S1053-8119(09)71511-3", doi)).toBe(
      "doi:10.1016/S1053-8119(09)71511-3",
    );
  });
  it("puts back a hyphen lost at a line end, and keeps the printed resolver's name", () => {
    expect(fix("http://dx.doi.org/10.1016/S10538119(09)715113", doi)).toBe(
      "http://dx.doi.org/10.1016/S1053-8119(09)71511-3",
    );
  });
  it("leaves a name alone that the site's address repeats", () => {
    expect(fix("Open Library", "https://openlibrary.org/")).toBeUndefined();
    expect(fix("Ada-Based Writing.", "https://www.adabasedwriting.com/x")).toBeUndefined();
    expect(fix("www.open library.org", "https://www.openlibrary.org/")).toBe("www.openlibrary.org");
  });
  it("takes out a word break's hyphen, and leaves a printed one by a digit", () => {
    expect(fix("https://a.example/em-bed-1b", "https://a.example/embed-1b")).toBe(
      "https://a.example/embed-1b",
    );
    expect(fix("https://a.example/v-2x", "https://a.example/v2x")).toBeUndefined();
  });
  it("changes only the address of a linked reference, not its words", () => {
    expect(fix("Ito, K. (2009). Edge maps. doi:10.1016/ S1053-8119(09)71511-3", doi)).toBe(
      "Ito, K. (2009). Edge maps. doi:10.1016/S1053-8119(09)71511-3",
    );
  });
  it("leaves words, other addresses and right ones alone", () => {
    const news = "https://news.example/city/well known writers";
    expect(fix("well known writers", "https://news.example/well-known-writers")).toBeUndefined();
    expect(fix("news.example/city/well known writers", news)).toBeUndefined();
    expect(fix("https://doi.org/10.1016/S1053 -8119(09)99999-9", doi)).toBeUndefined();
    expect(fix(doi, doi)).toBeUndefined();
  });
  it("links the marks between the pieces of one address and makes them one link", () => {
    const href = "https://doi.org/10.1002/wcms.1493";
    const list: Inline[] = [
      { kind: "text", text: "Rev 11. " },
      { kind: "text", text: "https://doi.org/", href },
      { kind: "text", text: " " },
      { kind: "text", text: "10", href },
      { kind: "text", text: "." },
      { kind: "text", text: "1002/wcms.1493", href },
      { kind: "text", text: "." },
    ];
    expect(repairAddresses(list)).toEqual({ addresses: 1, doiTargets: 0 });
    expect(list).toEqual([
      { kind: "text", text: "Rev 11. " },
      { kind: "text", text: href, href },
      { kind: "text", text: "." },
    ]);
  });
});

describe("W-1933 the start of an address before its link", () => {
  const url = "https://doi.org/10.1000/abc123";
  const run = (before: string) => {
    const list: Inline[] = [
      { kind: "text", text: before },
      { kind: "text", text: "org/10.1000/abc123", href: url },
    ];
    repairAddresses(list);
    return list;
  };
  it("joins the link when it is the address's own start", () => {
    expect(run("J Med. 2020. https://doi.")).toEqual([
      { kind: "text", text: "J Med. 2020. " },
      { kind: "text", text: "https://doi.org/10.1000/abc123", href: url },
    ]);
  });
  it("leaves other words before a link alone", () => {
    expect(run("see our doi.")[0]).toEqual({ kind: "text", text: "see our doi." });
  });
});

describe("W-1933 an address in a table's cell", () => {
  it("joins its links and leaves its words as printed", () => {
    const url = "https://law.example.org/faces/codes.xhtml?section=675.1";
    const list: Inline[] = [
      { kind: "text", text: "https://law.example.org/", href: url },
      { kind: "text", text: " " },
      { kind: "text", text: "faces/codes.xhtml?s ection=675.1", href: url },
    ];
    expect(repairAddresses(list, true)).toEqual({ addresses: 0, doiTargets: 0 });
    expect(list).toEqual([
      {
        kind: "text",
        text: "https://law.example.org/ faces/codes.xhtml?s ection=675.1",
        href: url,
      },
    ]);
  });
});

describe("W-2572 a complete DOI with a conflicting resolver link", () => {
  const wrong = "https://doi.org/10.1234/old-work";
  const right = "https://doi.org/10.5678/New.Work";

  it("counts retargeting separately from spelling repairs within the same list", () => {
    const website = "https://www.openlibrary.org/";
    const list: Inline[] = [
      { kind: "text", text: right, href: wrong },
      { kind: "text", text: " and " },
      { kind: "text", text: "www.open library.org", href: website },
    ];
    expect(repairAddresses(list)).toEqual({ addresses: 1, doiTargets: 1 });
    expect(list).toEqual([
      { kind: "text", text: right, href: right },
      { kind: "text", text: " and " },
      { kind: "text", text: "www.openlibrary.org", href: website },
    ]);
  });
  const linked = (text: string, href = wrong): Inline => ({ kind: "text", text, href });

  it("uses the complete printed DOI and keeps its text", () => {
    const list = [linked(right)];
    repairAddresses(list);
    expect(list).toEqual([linked(right, right)]);
  });

  it("uses the identifier after an explicit DOI label", () => {
    const label = "DOI: 10.5678/New.Work";
    const list = [linked(label)];
    repairAddresses(list);
    expect(list).toEqual([linked(label, right)]);
  });

  it("accepts adjoining pieces with the same href", () => {
    const split = [linked("https://doi."), linked("org/10.5678/New.Work")];
    repairAddresses(split);
    expect(split).toEqual([linked(right, right)]);
  });

  it.each(["(2024)04", "#ref", "[appendix]", "%2Fpart"])(
    "preserves a possible suffix %s across whitespace in either run",
    (tail) => {
      for (const [end, start] of [
        [" ", ""],
        ["", " "],
      ]) {
        const list: Inline[] = [linked(right + end), { kind: "text", text: start + tail }];
        repairAddresses(list);
        expect(list[0]).toEqual(linked(right + end));
      }
    },
  );

  it.each(["..extra", "(2024)04", ":supplement", ";2-H", "?x=1", "#ref", "[appendix]", "/extra"])(
    "keeps the link when the next inline continues the DOI with %s",
    (tail) => {
      const list: Inline[] = [linked(right), { kind: "text", text: tail }];
      repairAddresses(list);
      expect(list[0]).toEqual(linked(right));
    },
  );

  it.each(["/extra", ".Work"])("checks a continuation after a linked space: %s", (tail) => {
    const list: Inline[] = [linked(`${right} `), { kind: "text", text: tail }];
    repairAddresses(list);
    expect(list[0]).toEqual(linked(`${right} `));
  });

  it.each([
    ["?", "x=1"],
    ["..", "extra"],
  ])("checks split continuation %s%s", (mark, suffix) => {
    const list: Inline[] = [
      linked(right),
      { kind: "text", text: mark },
      { kind: "text", text: suffix, style: { italic: true } },
    ];
    repairAddresses(list);
    expect(list[0]).toEqual(linked(right));
  });

  it.each([".", ", Next", "; next", ")", "? ", "!"])(
    "corrects the DOI before sentence punctuation %s",
    (tail) => {
      const list: Inline[] = [linked(right), { kind: "text", text: tail }];
      repairAddresses(list);
      expect(list[0]).toEqual(linked(right, right));
    },
  );

  it("corrects the DOI before ordinary prose after a linked space", () => {
    const list: Inline[] = [linked(`${right} `), { kind: "text", text: "See also." }];
    repairAddresses(list);
    expect(list[0]).toEqual(linked(`${right} `, right));
  });

  it("keeps a conflicting DOI when source page evidence is unavailable", () => {
    const list = [linked(right)];
    repairAddresses(list, false, null);
    expect(list).toEqual([linked(right)]);
  });

  it.each([
    [linked("Article title")],
    [linked(right, "https://example.org/reference")],
    [linked(right, "http://dx.doi.org/10.5678/new.work")],
    [linked("https://doi.org/10.1234/old")],
    [linked("https://doi.org/10.1234/old-work.s1")],
    [linked("https://doi.org/10.1234/old.work")],
    [linked("https://doi.org/10.1234/oldd-work")],
    [linked("https://doi.org/10.1234/old-wrk")],
    [linked("https://doi.org/10.1234/old-wark")],
    [linked("https://doi.org/10.1234/odl-work")],
    [linked("https://doi.org/10.1234/rld-wook")],
    [linked("https://doi.org/10.5678/"), { kind: "text", text: "New.Work" } satisfies Inline],
    [linked("https://doi.org/10.5678/New"), { kind: "text", text: ".Work" } satisfies Inline],
    [linked("https://doi.org/10.5678/New"), linked(".Work", right)],
    [linked("https://doi.org/10.5678/New - Work")],
    [linked(`${right}.`)],
  ])("keeps ambiguous or equivalent links", (...runs) => {
    const list = runs as Inline[];
    const hrefs = list.map((part) => (part.kind === "text" ? part.href : undefined));
    repairAddresses(list);
    expect(list.map((part) => (part.kind === "text" ? part.href : undefined))).toEqual(hrefs);
  });
});

describe("W-1930 text that names its address on its own", () => {
  it("counts only what the addresses of a list do not share", () => {
    const url = "https://doi.org/10.1172/JCI170505";
    expect(namesAddress("https://doi.org/10.1172/JCI170505", url)).toBe(true);
    expect(namesAddress("https://doi.org/10.1172/", url)).toBe(false);
    expect(namesAddress("https://doi.", url)).toBe(false);
    expect(namesAddress("https://doi.org/10.1172/JCI999999", url)).toBe(false);
  });
});

describe("W-1931 link targets a reader can open", () => {
  it("writes brackets and spaces in a path as codes", () => {
    expect(openableUrl("https://a.example/x[1] y?q=a|b")).toBe(
      "https://a.example/x%5B1%5D%20y?q=a%7Cb",
    );
    expect(openableUrl("https://a.example/x%5B1%5D(2)")).toBe("https://a.example/x%5B1%5D(2)");
  });
  it("takes byte order marks out", () => {
    const mark = "\u00EF\u00BB\u00BF";
    expect(openableUrl(`http:${mark}${mark}//a.example/x`)).toBe("http://a.example/x");
    expect(openableUrl("https:\uFEFF//a.example/")).toBe("https://a.example/");
  });
  it("takes out a space beside a dot of the host", () => {
    expect(openableUrl("https://code. example/a/b")).toBe("https://code.example/a/b");
    expect(openableUrl("http://Creative Commons. example/")).toBeUndefined();
  });
  it.each([
    "https://a%20b.example/x",
    "https://a.example:10.12/x",
    "https://a.example:65536/x",
    "https://a.example>/x",
    "https://a\u0080.example/x",
    "https://a.example\\b.example/x",
  ])("rejects the malformed authority in %s", (url) => {
    expect(openableUrl(url)).toBeUndefined();
  });
  it.each([
    "HTTPS://[2001:db8::1]:443/x",
    "https://xn--bcher-kva.example/x",
    "https://bücher.example/x",
    "https://%65xample.test/x%20y?q=%2F#part",
    "http://user:pass\x40EXAMPLE.test:8080/x",
    "mailto:user\x40example.test",
    "#entry",
  ])("preserves the valid target %s", (url) => {
    expect(openableUrl(url)).toBe(url);
  });
  it("gives nothing for an address with no host or a space in it", () => {
    expect(openableUrl("http:a.example")).toBeUndefined();
    expect(openableUrl("https:///x")).toBeUndefined();
    expect(openableUrl("http://Creative Commons licence")).toBeUndefined();
  });
});
