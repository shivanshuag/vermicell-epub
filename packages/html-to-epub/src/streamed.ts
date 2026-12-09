// Streamed server rendering. A page rendered with React's streaming renderer sends a fallback
// first (`<!--$?--><template id="B:1"></template>Loading…<!--/$-->`) and the real content
// later, in a hidden container (`<div hidden id="S:1">…</div>`) followed by a small script that
// moves it into place (`$RC("B:1","S:1")`). We run no scripts, and the clean-up drops hidden
// elements, so without this the article is lost. `resolveStreamedSegments` reads those
// instructions and does what the page's script would do, in document order.

const COMMENT = 8;

/** One instruction: complete a boundary (fallback out, content in) or a segment (placeholder out). */
type Step =
  | { kind: "boundary"; boundary: string; content: string }
  | { kind: "segment"; content: string; placeholder: string };

// `$RC("B:1","S:1")`, `$RR("B:1","S:1",[…])` (the same, after style sheets load), `$RS("S:2","P:2")`.
// `$RX` (render on the client after an error) carries no content and is left alone.
const CALL =
  /\$R([CRS])\(\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\s*,\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g;

function literal(s: string): string | undefined {
  try {
    if (s.startsWith("'")) s = `"${s.slice(1, -1).replace(/\\'/g, "'").replace(/"/g, '\\"')}"`;
    const v = JSON.parse(s);
    return typeof v === "string" ? v : undefined;
  } catch {
    return undefined;
  }
}

/** The instructions in one script or instruction template, in order. */
function stepsOf(el: Element): Step[] {
  if (el.tagName.toLowerCase() === "template") {
    // The external-runtime form: `<template data-rci data-bid data-sid>` and so on.
    const bid = el.getAttribute("data-bid");
    const sid = el.getAttribute("data-sid");
    const pid = el.getAttribute("data-pid");
    if ((el.hasAttribute("data-rci") || el.hasAttribute("data-rri")) && bid && sid)
      return [{ kind: "boundary", boundary: bid, content: sid }];
    if (el.hasAttribute("data-rsi") && sid && pid)
      return [{ kind: "segment", content: sid, placeholder: pid }];
    return [];
  }
  const text = el.textContent ?? "";
  if (!text.includes("$R")) return [];
  const steps: Step[] = [];
  for (const m of text.matchAll(CALL)) {
    const a = literal(m[2] as string);
    const b = literal(m[3] as string);
    if (!a || !b) continue;
    steps.push(
      m[1] === "S"
        ? { kind: "segment", content: a, placeholder: b }
        : { kind: "boundary", boundary: a, content: b },
    );
  }
  return steps;
}

/** Moves every child of `from` to just before `before` (or to the end of `parent`). */
function moveChildren(from: Element, parent: Node, before: Node | null): void {
  while (from.firstChild) parent.insertBefore(from.firstChild, before);
}

function apply(doc: Document, step: Step, used: Set<Element>): boolean {
  const content = doc.getElementById(step.content);
  if (!content || used.has(content)) return false;
  if (step.kind === "segment") {
    const placeholder = doc.getElementById(step.placeholder);
    const parent = placeholder?.parentNode;
    if (!placeholder || !parent || content.contains(placeholder)) return false;
    moveChildren(content, parent, placeholder);
    placeholder.remove();
    used.add(content);
    return true;
  }
  const marker = doc.getElementById(step.boundary);
  const parent = marker?.parentNode;
  if (!marker || !parent || content.contains(marker)) return false;
  const open = marker.previousSibling;
  // Find the boundary's end: the `<!--/$-->` matching the `<!--$?-->` before the marker.
  let end: Node | null = null;
  if (open && open.nodeType === COMMENT && (open as Comment).data === "$?") {
    let depth = 0;
    for (let n = marker.nextSibling; n; n = n.nextSibling) {
      if (n.nodeType !== COMMENT) continue;
      const data = (n as Comment).data;
      if (data === "/$") {
        if (depth === 0) {
          end = n;
          break;
        }
        depth--;
      } else if (data === "$" || data === "$?" || data === "$!") depth++;
    }
  }
  if (end && open) {
    // The fallback goes; the content takes its place and the boundary is complete.
    for (let n = open.nextSibling; n && n !== end; ) {
      const next = n.nextSibling;
      n.parentNode?.removeChild(n);
      n = next;
    }
    moveChildren(content, parent, end);
    (open as Comment).data = "$";
  } else {
    // No fallback markers around it: put the content where the marker is, and nothing else.
    moveChildren(content, parent, marker);
    marker.remove();
  }
  used.add(content);
  return true;
}

/**
 * Applies a streamed page's instructions (`$RC`, `$RR`, `$RS` calls in inline scripts, or the
 * `data-rci`/`data-rri`/`data-rsi` templates) the way the page's runtime would: each boundary's
 * fallback is replaced by its content, each placeholder by its segment, in document order, and
 * the emptied hidden containers are removed. Hidden elements no instruction names are left alone.
 * Anything missing (a container, a marker) makes that instruction a no-op.
 */
export function resolveStreamedSegments(doc: Document): void {
  const steps: Step[] = [];
  for (const el of Array.from(doc.querySelectorAll("script, template"))) steps.push(...stepsOf(el));
  if (!steps.length) return;
  const used = new Set<Element>();
  // Instructions run in order; one whose pieces are not in place yet is tried again after the
  // others (a nested segment that is only reachable once its parent moved).
  let pending = steps;
  while (pending.length) {
    const left = pending.filter((s) => !apply(doc, s, used));
    if (left.length === pending.length) break;
    pending = left;
  }
  for (const el of used) if (!el.firstChild) el.remove();
}
