// Discussion threads (src/thread.ts): when they are read as a thread, and when they are not.

import { describe, expect, it } from "vitest";
import { parseHtml, textOf } from "../src/dom.ts";
import { convertHtml } from "../src/index.ts";
import { findThread, readTime } from "../src/thread.ts";
import { epubcheck, hasEpubcheck } from "./epubcheck.ts";
import { article } from "./helpers.ts";

const say = (s: string, n = 1) => Array.from({ length: n }, () => s).join(" ");

// A link aggregator's item page: a flat table of comment rows, each with an `indent` marker,
// a vote arrow and a reply link.
function aggregator(comments: Array<[string, number, string]>): string {
  const rows = comments
    .map(
      ([who, indent, text], i) => `<tr class="athing comtr" id="c${i}"><td><table><tr>
<td class="ind" indent="${indent}"><img src="s.gif" width="${indent * 40}" height="1"></td>
<td class="votelinks"><a href="vote?id=c${i}&how=up"><div class="votearrow" title="upvote"></div></a></td>
<td class="default"><div><span class="comhead"><a href="user?id=${who}">${who}</a>
<span class="age" title="2026-11-20T03:${String(10 + i).padStart(2, "0")}:00"><a href="item?id=c${i}">2 hours ago</a></span>
<a class="togg" href="javascript:void(0)">[–]</a></span></div>
<div class="comment"><div class="commtext">${text}</div>
<div class="reply"><p><font size="1"><u><a href="reply?id=c${i}">reply</a></u></font></p></div></div></td>
</tr></table></td></tr>`,
    )
    .join("\n");
  return `<html><head><title>The river report | News Board</title>
<link rel="canonical" href="https://board.example.com/item?id=1"></head><body><center><table id="main">
<tr><td><span class="pagetop"><a href="news">News Board</a> <a href="newest">new</a> | <a href="submit">submit</a></span></td></tr>
<tr><td><table class="fatitem"><tr class="athing submission"><td class="votelinks"><a href="vote?id=1"><div class="votearrow"></div></a></td>
<td class="title"><span class="titleline"><a href="https://rivers.example.org/report">The river report</a> (<a href="from?site=rivers.example.org">rivers.example.org</a>)</span></td></tr>
<tr><td class="subtext"><span class="score">12 points</span> by <a href="user?id=ada">ada</a> <span class="age" title="2026-11-19T21:00:00"><a href="item?id=1">5 hours ago</a></span> | <a href="hide?id=1">hide</a> | <a href="item?id=1">${comments.length} comments</a></td></tr>
<tr><td><div class="toptext"></div></td></tr>
<tr><td><form action="comment" method="post"><textarea name="text"></textarea><input type="submit" value="add comment"></form></td></tr>
</table><br><table class="comment-tree">${rows}</table></td></tr>
<tr><td><span class="yclinks"><a href="guidelines">Guidelines</a> | <a href="faq">FAQ</a></span></td></tr>
</table></center></body></html>`;
}

const url = "https://board.example.com/item?id=1";

describe("discussion threads: should fire", () => {
  it("reads a link aggregator's item page: link, comments in order, nesting, author and time", async () => {
    const html = aggregator([
      ["bea", 0, "The flood maps in the report are the best part."],
      ["cal", 1, "Agreed, though the scale is hard to read on a phone."],
      ["dee", 2, "There is a PDF with larger maps at the end."],
      ["eve", 0, "Has anyone checked the upstream gauges?"],
    ]);
    const r = await convertHtml({ html, url, now: new Date("2026-01-01T00:00:00Z") });
    expect(r.gaveUp).toBeUndefined();
    if (!r.epub) return;
    expect(r.report.thread).toEqual({ comments: 4, link: true });
    expect(r.report.metadata?.title).toBe("The river report");
    expect(r.report.metadata?.authors).toEqual([{ name: "ada" }]);
    const x = article(r.epub);
    // The link first, then the comments in page order.
    expect(x).toContain('<p class="thread-link"><a href="https://rivers.example.org/report">');
    const order = ["The flood maps", "Agreed, though", "There is a PDF", "Has anyone"].map((s) =>
      x.indexOf(s),
    );
    expect(
      order.every((n, i) => n > x.indexOf("thread-link") && (i === 0 || n > (order[i - 1] ?? 0))),
    ).toBe(true);
    // Nesting as indentation classes, and a small author · time line.
    expect(x).toMatch(
      /<div class="comment c0">\n<p class="comment-meta">bea · 20 Nov 2026, 03:10<\/p>/,
    );
    expect(x).toMatch(/<div class="comment c1">\n<p class="comment-meta">cal ·/);
    expect(x).toMatch(/<div class="comment c2">\n<p class="comment-meta">dee ·/);
    expect(x).toMatch(/<div class="comment c0">\n<p class="comment-meta">eve ·/);
    // Vote buttons, reply links, toggles and site chrome are gone.
    expect(x).not.toMatch(/upvote|>reply<|\[–\]|Guidelines|points|hide|add comment/);
    expect(x).toContain("<h2");
    if (hasEpubcheck) expect(await epubcheck(r.epub)).toEqual([]);
  });

  it("gives up on a link post with no comments yet: the book would be only the link", async () => {
    const r = await convertHtml({ html: aggregator([]), url });
    expect(r.gaveUp?.code).toBe("too-short");
  });

  it("finds nesting from the markup when there is no depth marker (replies in nested lists)", async () => {
    const c = (id: number, who: string, text: string, replies = "") =>
      `<li class="comment" id="t${id}"><div class="cw"><div class="top"><span class="by">by <a href="/~${who}">${who}</a></span>
<span class="date">on Thursday November 20, 2026 @03:1${id}AM</span></div>
<div id="comment_body_${id}">${text}</div></div>${replies ? `<ul class="replies">${replies}</ul>` : ""}</li>`;
    const html = `<html><head><title>Thread</title></head><body><ul id="comments">
${c(1, "ann", "First top-level comment.", c(2, "bob", "A reply to the first.", c(3, "cyd", "A reply to the reply.")) + c(4, "dan", "A second reply to the first."))}
${c(5, "eli", "Second top-level comment.")}
</ul></body></html>`;
    const doc = await parseHtml(html);
    const t = findThread(doc, "Thread");
    expect(t).toBeDefined();
    expect(t?.op.author).toBe("ann");
    expect(t?.comments.map((p) => [p.author, p.depth, textOf(p.body)])).toEqual([
      ["bob", 1, "A reply to the first."],
      ["cyd", 2, "A reply to the reply."],
      ["dan", 1, "A second reply to the first."],
      ["eli", 0, "Second top-level comment."],
    ]);
  });

  it("reads a forum topic that says it is a discussion, even when the article reads well", async () => {
    const post = (
      n: number,
      who: string,
      text: string,
    ) => `<div class="topic-post" data-post-number="${n}">
<div class="topic-avatar"><a href="/u/${who}"><img src="/a/${who}.png" width="48" height="48" alt=""></a></div>
<div class="topic-body"><div class="names"><a href="/u/${who}">${who}</a></div>
<div class="post-infos"><a class="post-date" href="/t/x/1/${n}"><span class="relative-date" title="Nov 20, 2026 12:5${n} am" data-time="1795136065480">5h</span></a></div>
<div class="cooked"><p>${text}</p></div>
<div class="post-controls"><button>Like</button><button>Reply</button></div></div></div>`;
    const html = `<html><head><title>Code blocks and themes - Forum</title>
<script type="application/ld+json">{"@context":"http://schema.org","@type":"QAPage","name":"Code blocks and themes"}</script>
</head><body><div class="post-stream">
${post(1, "karl", say("Which highlighter does the forum use for code blocks, and can I add my own grammar to it?", 4))}
${post(2, "nate", say("Look at the theme component that lets you pick a code block theme.", 3))}
${post(3, "karl", "Thanks, that works.")}
</div></body></html>`;
    const r = await convertHtml({ html, url: "https://forum.example.com/t/x/1" });
    expect(r.gaveUp).toBeUndefined();
    if (!r.epub) return;
    expect(r.report.thread?.comments).toBe(2);
    const x = article(r.epub);
    expect(x).toMatch(
      /<div class="thread-op">\n<p class="comment-meta">karl · 20 Nov 2026, 00:51<\/p>/,
    );
    expect(x).toMatch(/<p class="comment-meta">nate · 20 Nov 2026, 00:52<\/p>/);
    expect(x).toContain("Thanks, that works.");
    expect(x).not.toMatch(/Like|Reply/);
  });

  it("reads times", () => {
    expect(readTime("2026-11-20T03:49:58")?.time).toBe("20 Nov 2026, 03:49");
    expect(readTime("2026-11-20T00:04:38Z")?.time).toBe("20 Nov 2026, 00:04 UTC");
    expect(readTime("2026-11-20T01:04:38+01:00")?.time).toBe("20 Nov 2026, 00:04 UTC");
    expect(readTime("Nov 20, 2026 12:54 am")?.time).toBe("20 Nov 2026, 00:54");
    expect(readTime("Nov 20, 2026 1:05 pm")?.date).toBe("2026-11-20");
    expect(readTime("post last edited on Nov 20")).toBeUndefined();
    expect(readTime("upvote")).toBeUndefined();
  });
});

describe("discussion threads: should not fire", () => {
  it("keeps an article and drops its comment section", async () => {
    const comments = Array.from(
      { length: 4 },
      (_, i) =>
        `<li class="comment"><div class="comment-author"><a href="/user/u${i}">u${i}</a></div><time datetime="2026-03-0${i + 1}">March</time><div class="comment-body"><p>Nice piece number ${i}, thanks for writing it.</p></div></li>`,
    ).join("");
    const html = `<html><head><title>The Quiet River</title></head><body><main><article><h1>The Quiet River</h1>
${Array.from({ length: 6 }, () => `<p>${say("The river keeps its own slow counsel and the path goes quiet by the weir.", 3)}</p>`).join("\n")}
</article><section id="comments"><h2>Comments</h2><ol>${comments}</ol>
<form><textarea></textarea></form></section></main></body></html>`;
    const r = await convertHtml({ html, url: "https://blog.example.org/quiet-river" });
    expect(r.gaveUp).toBeUndefined();
    expect(r.report.thread).toBeUndefined();
    if (r.epub) expect(article(r.epub)).not.toMatch(/Nice piece|comment-meta/);
  });

  it("does not take a page of article cards with bylines for a thread", async () => {
    const cards = Array.from(
      { length: 30 },
      (_, i) =>
        `<div class="card"><h3><a href="/p/${i}">A rather long link title number ${i} about rivers and lakes</a></h3><span class="author"><a href="/author/a${i}">Writer ${i}</a></span><div class="post-content"><a href="/p/${i}">Read the whole story about the river number ${i} here</a></div></div>`,
    ).join("");
    const r = await convertHtml({
      html: `<html><head><title>Archive</title></head><body><main><h1>Archive</h1>${cards}</main></body></html>`,
      url: "https://x.example/archive",
    });
    expect(r.gaveUp?.code).toMatch(/mostly-links|no-article|too-short/);
    expect(r.report.thread).toBeUndefined();
  });

  it("does not read a short page with comment markup but no authors", async () => {
    const r = await convertHtml({
      html: `<html><body><div class="comment-body">Just a line.</div><div class="comment-body">And another.</div></body></html>`,
      url: "https://x.example/",
    });
    expect(r.gaveUp?.code).toMatch(/too-short|no-article/);
  });

  it("does not read a page that says it is a discussion but has no replies (the article path reads it)", async () => {
    const html = `<html><head><title>One post</title>
<script type="application/ld+json">{"@type":"DiscussionForumPosting","headline":"One post"}</script></head>
<body><main><article><h1>One post</h1><div class="post-body">${Array.from({ length: 5 }, () => `<p>${say("A long opening post about rivers that nobody has answered yet.", 3)}</p>`).join("")}</div>
<span class="author"><a href="/u/ann">ann</a></span></article></main></body></html>`;
    const r = await convertHtml({ html, url: "https://forum.example.com/t/one" });
    expect(r.gaveUp).toBeUndefined();
    expect(r.report.thread).toBeUndefined();
  });
});

describe("wiki list articles", () => {
  const items = Array.from(
    { length: 60 },
    (_, i) =>
      `<li><a href="/wiki/Museum_${i}">Museum of the river number ${i}</a> — <a href="/wiki/Town_${i}">Town ${i}</a></li>`,
  ).join("");
  const page = (
    generator: string,
  ) => `<html><head><title>List of river museums - Wiki</title>${generator}</head>
<body><main><h1>List of river museums</h1><div class="mw-parser-output"><p>This is a list of museums about rivers, ordered by town.</p><ul>${items}</ul></div></main></body></html>`;

  it("converts a wiki's list article though it is mostly links", async () => {
    const r = await convertHtml({
      html: page('<meta name="generator" content="MediaWiki 1.46.0-wmf.3">'),
      url: "https://en.wiki.example.org/wiki/List_of_river_museums",
    });
    expect(r.gaveUp).toBeUndefined();
    expect(r.report.metadata?.authors).toEqual([]);
  });

  it("still gives up on the same list elsewhere", async () => {
    const r = await convertHtml({ html: page(""), url: "https://x.example/museums" });
    expect(r.gaveUp?.code).toBe("mostly-links");
  });
});
