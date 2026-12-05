// Discussion threads (a link aggregator's item page, a forum topic): the opening post, then the
// comments in page order, each with its author, its time and its depth in the reply tree.
//
// Found from the page's structure, not per site: a "post body" is an element whose class or
// microdata names it as a comment's or a post's text (commtext, cooked, post-body, itemprop=text,
// …). Each body's post is the largest element around it that holds no other body; the author
// and the time are read from that post outside the body. The depth comes from an explicit marker
// (an `indent` attribute, `data-depth`, a `depth-3` class) or else from how the posts nest.

import { all, tag, textOf } from "./dom.ts";
import { MONTHS } from "./metadata.ts";
import { THREAD_INDENT } from "./sanitize.ts";

export interface ThreadPost {
  author?: string;
  /** A readable time ("20 Nov 2026, 03:49"), or the page's own text ("2 hours ago"). */
  time?: string;
  /** The ISO date (yyyy-mm-dd) when the time could be read. */
  date?: string;
  /** 0 for the opening post and top-level comments. */
  depth: number;
  body?: Element;
}

export interface Thread {
  /** The submitted link, when the thread is about another page. */
  link?: { href: string; text: string };
  /** The opening post (the first post on the page). */
  op: ThreadPost;
  comments: ThreadPost[];
  /**
   * The markup says these are comments or replies (a class like commtext or comment-body, or a
   * reply box on the page), not a list of article cards that happen to name their authors.
   */
  replyMarks: boolean;
}

/** The page says it is a discussion (schema.org JSON-LD or microdata). */
export const DISCUSSION =
  /"@type"\s*:\s*"(DiscussionForumPosting|QAPage)"|itemtype\s*=\s*["']https?:\/\/schema\.org\/(DiscussionForumPosting|QAPage)["']/i;

/** Class names of a post's or a comment's text. */
const BODY_CLASS =
  /^(comm?text|toptext|cooked|postbody|post_body|bbwrapper|postcontent|usertext-body|(comment|post|message|reply|forum-post)[-_]?(body|content|text|message))$/i;
const BODY_ID = /^(comment|post|message)[-_]?(body|text|content)([-_]?\d+)?$/i;
/** Elements whose text is the author's name. */
const AUTHOR_CLASS =
  /^(author|username|user-?name|hnuser|poster|poster-?name|creator|names|nick|nickname|byline)$/i;
/** Links to a user's page: /user?id=x, /u/x, /users/x, /member/x, /profile/x, /~x. */
const USER_HREF =
  /(^|[/?&])(user|u|users|member|members|profile|people|memberlist\.php)([/=?]|$)|\/~[\w.-]+/i;
const TIME_CLASS =
  /^(age|date|time|timestamp|post-?date|post-?time|posted|relative-date|datetime)$/i;
const DEPTH_CLASS = /^(?:depth|level|indent)[-_]?(\d{1,2})$/i;

const classes = (el: Element) => (el.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);

function isBody(el: Element): boolean {
  if (el.getAttribute("itemprop") === "text") return true;
  if (BODY_ID.test(el.getAttribute("id") ?? "")) return true;
  return classes(el).some((c) => BODY_CLASS.test(c));
}

/** The thread on the page, or undefined when there is none. `title` is the page's title. */
export function findThread(doc: Document, title: string): Thread | undefined {
  const root = doc.body ?? doc.documentElement;
  if (!root) return undefined;
  // Outermost bodies only, outside page furniture.
  const bodies = all(root, "*").filter(
    (el) =>
      isBody(el) &&
      !el.closest("nav, aside:not(.quote), footer, header, form, [hidden], template") &&
      !hasBodyAncestor(el),
  );
  if (!bodies.length) return undefined;
  const bodySet = new Set(bodies);
  const count = (el: Element) => bodies.filter((b) => el.contains(b)).length;
  // Each body's post: the largest element around it that holds no other body.
  const posts = bodies.map((b) => {
    let c: Element = b;
    while (c.parentElement && c.parentElement !== root && count(c.parentElement) === 1)
      c = c.parentElement;
    return { body: b, box: c };
  });
  const items = posts.map(({ body, box }) => ({
    body,
    box,
    author: authorOf(box, body),
    ...timeOf(box, body),
    explicit: explicitDepth(box, body),
  }));
  // Most posts must name an author: a real thread, not a page of "post-content" cards.
  const withAuthor = items.filter((i) => i.author).length;
  if (withAuthor * 2 < items.length || withAuthor === 0) return undefined;

  const comments = items.slice(1);
  const explicitCount = comments.filter((i) => i.explicit !== undefined).length;
  let depths: number[];
  if (comments.length && explicitCount * 2 >= comments.length)
    depths = items.map((i) => i.explicit ?? 0);
  else {
    // Structural: a post's "wrapper" grows past its box while the path child's markup differs
    // from its siblings' (an <li> holding the post and a <ul> of replies), so replies sit
    // inside their parent's wrapper; flat lists of alike rows stop at the row.
    const wrappers = posts.map(({ body, box }) => wrapperOf(box, body, bodySet, root));
    depths = posts.map(
      ({ box }, i) =>
        wrappers.filter((w, j) => j !== i && w !== posts[j]?.box && w.contains(box)).length,
    );
  }
  const minDepth = Math.min(...depths.slice(1), Number.POSITIVE_INFINITY);
  const post = (i: number): ThreadPost => {
    const it = items[i];
    if (!it) return { depth: 0 };
    const d =
      i === 0 ? 0 : Math.max(0, (depths[i] ?? 0) - (Number.isFinite(minDepth) ? minDepth : 0));
    return {
      author: it.author,
      time: it.time,
      date: it.date,
      depth: d,
      body: textOf(it.body) || it.body.querySelector("img, pre") ? it.body : undefined,
    };
  };
  const REPLY = /comm|repl|answer/i;
  const replyMarks =
    !!root.querySelector("textarea") ||
    posts.some(
      ({ body, box }) =>
        REPLY.test(`${body.getAttribute("class") ?? ""} ${body.getAttribute("id") ?? ""}`) ||
        REPLY.test(`${box.getAttribute("class") ?? ""} ${box.getAttribute("id") ?? ""}`),
    );
  return {
    replyMarks,
    link: submittedLink(items[0]?.box ?? root, title, doc),
    op: post(0),
    comments: items
      .map((_, i) => i)
      .slice(1)
      .map(post)
      .filter((p) => p.body),
  };
}

function hasBodyAncestor(el: Element): boolean {
  for (let p = el.parentElement; p; p = p.parentElement) if (isBody(p)) return true;
  return false;
}

const signature = (el: Element) => `${tag(el)}.${classes(el).sort().join(".")}`;

function wrapperOf(box: Element, body: Element, bodies: Set<Element>, root: Element): Element {
  let h = box;
  for (;;) {
    const p = h.parentElement;
    if (!p || p === root) return h;
    const first = all(p, "*").find((e) => bodies.has(e));
    if (first !== body) return h;
    const others = Array.from(p.children).filter(
      (c) => c !== h && all(c, "*").some((e) => bodies.has(e)),
    );
    if (!others.length || others.some((c) => signature(c) === signature(h))) return h;
    h = p;
  }
}

/** Elements of the post outside its body (where the author, time and depth are). */
function around(box: Element, body: Element): Element[] {
  return [box, ...all(box, "*")].filter((e) => !body.contains(e));
}

function authorOf(box: Element, body: Element): string | undefined {
  const outside = around(box, body);
  const clean = (t: string) => {
    const s = t
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^(by|posted by|von|par|di|por)\s+/i, "");
    return s && s.length <= 60 ? s : undefined;
  };
  const prop = outside.find((e) => e.getAttribute("itemprop") === "author");
  if (prop) {
    const name = prop.querySelector('[itemprop="name"]');
    const got = clean(name?.getAttribute("content") || textOf(name) || textOf(prop));
    if (got) return got;
  }
  for (const e of outside) {
    if (
      !classes(e).some((c) => AUTHOR_CLASS.test(c)) &&
      !/\bauthor\b/i.test(e.getAttribute("rel") ?? "")
    )
      continue;
    const a = tag(e) === "a" ? e : e.querySelector("a[href]");
    const got = clean(textOf(a ?? e));
    if (got) return got;
  }
  for (const a of outside.filter((e) => tag(e) === "a")) {
    if (!USER_HREF.test(a.getAttribute("href") ?? "")) continue;
    const got = clean(textOf(a));
    if (got && !/^@/.test(got)) return got;
  }
  return undefined;
}

function timeOf(box: Element, body: Element): { time?: string; date?: string } {
  const outside = around(box, body);
  const tries: Array<string | null | undefined> = [];
  for (const e of outside) if (tag(e) === "time") tries.push(e.getAttribute("datetime"));
  for (const e of outside)
    if (e.getAttribute("itemprop") === "datePublished")
      tries.push(e.getAttribute("datetime") ?? e.getAttribute("content"));
  for (const e of outside) if (e.hasAttribute("title")) tries.push(e.getAttribute("title"));
  for (const e of outside) {
    const ms = e.getAttribute("data-time");
    if (ms && /^\d{12,13}$/.test(ms)) tries.push(new Date(Number(ms)).toISOString());
  }
  for (const t of tries) {
    const got = t && readTime(t);
    if (got) return got;
  }
  // The page's own words ("2 hours ago").
  const shown = outside.find(
    (e) => classes(e).some((c) => TIME_CLASS.test(c)) && textOf(e) && textOf(e).length <= 40,
  );
  return shown ? { time: textOf(shown) } : {};
}

const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "2026-11-20T03:49:58", "2026-11-20T00:04:38Z", "Nov 20, 2026 12:54 am" → a readable time. */
export function readTime(s: string): { time: string; date: string } | undefined {
  const pad = (n: number) => String(n).padStart(2, "0");
  const out = (y: number, mo: number, d: number, h?: number, mi?: number, utc = false) => {
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return undefined;
    const day = `${d} ${(MONTHS[mo - 1] ?? "").slice(0, 3)} ${y}`;
    return {
      time: h === undefined ? day : `${day}, ${pad(h)}:${pad(mi ?? 0)}${utc ? " UTC" : ""}`,
      date: `${y}-${pad(mo)}-${pad(d)}`,
    };
  };
  const iso =
    /^\s*(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?\s*$/.exec(
      s,
    );
  if (iso) {
    const [, y, mo, d, h, mi, z] = iso;
    if (h !== undefined && z && z !== "Z") {
      const dt = new Date(s.trim());
      if (!Number.isNaN(dt.getTime()))
        return out(
          dt.getUTCFullYear(),
          dt.getUTCMonth() + 1,
          dt.getUTCDate(),
          dt.getUTCHours(),
          dt.getUTCMinutes(),
          true,
        );
    }
    return out(
      Number(y),
      Number(mo),
      Number(d),
      h === undefined ? undefined : Number(h),
      Number(mi),
      z === "Z",
    );
  }
  const us =
    /^\s*([A-Za-z]{3})[a-z]*\.? (\d{1,2}), (\d{4})(?:,? (\d{1,2}):(\d{2})\s*([ap]m)?)?\s*$/i.exec(
      s,
    );
  if (us) {
    const [, mon, d, y, h, mi, ap] = us;
    const mo = MON.indexOf((mon ?? "").toLowerCase()) + 1;
    if (!mo) return undefined;
    let hour = h === undefined ? undefined : Number(h);
    if (hour !== undefined && ap) hour = (hour % 12) + (/p/i.test(ap) ? 12 : 0);
    return out(Number(y), mo, Number(d), hour, Number(mi ?? 0));
  }
  return undefined;
}

function explicitDepth(box: Element, body: Element): number | undefined {
  for (const e of around(box, body)) {
    for (const name of ["indent", "data-depth", "data-level", "aria-level"]) {
      const v = e.getAttribute(name);
      if (v && /^\d{1,2}$/.test(v)) return Number(v) - (name === "aria-level" ? 1 : 0);
    }
    for (const c of classes(e)) {
      const m = DEPTH_CLASS.exec(c);
      if (m) return Number(m[1]);
    }
  }
  return undefined;
}

/**
 * The submitted link: in the opening post, a link to another site whose text is the page's
 * title (a link aggregator's item page).
 */
function submittedLink(
  box: Element,
  title: string,
  doc: Document,
): { href: string; text: string } | undefined {
  const key = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const want = key(title);
  const here = hostOf(doc.querySelector('link[rel~="canonical" i]')?.getAttribute("href") ?? "");
  // The title link may sit just before the opening post's box (in its own row).
  const links = [...all(box, "a[href]"), ...all(box.parentElement ?? box, "a[href]")];
  for (const a of links) {
    const href = a.getAttribute("href") ?? "";
    const text = textOf(a);
    if (!/^https?:/i.test(href) || !text || key(text).length < 6) continue;
    if (here && hostOf(href) === here) continue;
    if (want.startsWith(key(text)) || key(text).startsWith(want)) return { href, text };
  }
  return undefined;
}

function hostOf(u: string): string {
  try {
    return new URL(u).host.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/**
 * The thread as an article element for the sanitiser: the link, the opening post, then each
 * comment as a block marked with its depth (`data-h2e-thread`), its meta line first.
 */
export function threadArticle(doc: Document, t: Thread): Element {
  const article = doc.createElement("div");
  const block = (role: string) => {
    const d = doc.createElement("div");
    d.setAttribute("data-h2e-thread", role);
    return d;
  };
  const meta = (p: ThreadPost) => {
    const bits = [p.author, p.time].filter(Boolean) as string[];
    if (p.depth > THREAD_INDENT) bits.unshift(`Level ${p.depth + 1}`);
    if (!bits.length) return undefined;
    const m = block("meta");
    m.textContent = bits.join(" · ");
    return m;
  };
  const content = (p: ThreadPost) => {
    const nodes = Array.from(p.body?.childNodes ?? []).map((n) => n.cloneNode(true));
    // A long address the site cut short as the link's text ("https://github.com/x/y...") is
    // shown whole.
    for (const n of nodes)
      for (const a of n.nodeType === 1 ? [n as Element, ...all(n as Element, "a[href]")] : [])
        if (tag(a) === "a") {
          const text = textOf(a);
          const href = a.getAttribute("href") ?? "";
          const cut = text.replace(/(\.\.\.|…)$/, "");
          if (cut !== text && /^https?:\/\//.test(cut) && href.startsWith(cut))
            a.textContent = href;
        }
    return nodes;
  };
  if (t.link) {
    const l = block("link");
    const a = doc.createElement("a");
    a.setAttribute("href", t.link.href);
    a.textContent = t.link.text;
    l.append(a, ` (${hostOf(t.link.href)})`);
    article.append(l);
  }
  const op = block("op");
  const m = meta(t.op);
  if (m) op.append(m);
  op.append(...content(t.op));
  article.append(op);
  if (t.comments.length) {
    const h = doc.createElement("h2");
    h.textContent = `${t.comments.length} ${t.comments.length === 1 ? "comment" : "comments"}`;
    article.append(h);
  }
  for (const c of t.comments) {
    const el = block(`c${c.depth}`);
    const cm = meta(c);
    if (cm) el.append(cm);
    el.append(...content(c));
    article.append(el);
  }
  return article;
}

/** Words in the thread's own text. */
export function threadText(t: Thread): string {
  return [t.op, ...t.comments].map((p) => textOf(p.body)).join(" ");
}
