// Module hooks for the papers trial: run our converter *past* its give-ups, to see what it
// would have written. Used only by bench/pdf/papers/run-ours.sh --forced; the package itself is
// not changed. It rewrites two lines of packages/pdf-to-epub/src/index.ts in memory:
//   - W-92 "maths" (S4 book triage) no longer stops the book;
//   - the S17 quality gate (W-83/W-84) no longer stops the book.
// Each skipped give-up is recorded as a "forced:" warning in the report.
//   node --import ./bench/pdf/papers/force-register.mjs packages/pdf-to-epub/scripts/convert.mts …
export async function load(url, context, nextLoad) {
  const r = await nextLoad(url, context);
  if (!url.endsWith("/packages/pdf-to-epub/src/index.ts")) return r;
  let src = String(r.source);
  // W-92 is decided after W-114 now (paper round): the deferred maths check is the one forced.
  // (WP-P) W-181 added the book's stray-maths share to that check.
  const a = "floats.strayShare > MATH_CHAR_PAGE_FRACTION\n    )\n      return giveUp(mathsGiveUp);";
  const b = "if (quality.giveUp) return giveUp(quality.giveUp);";
  if (!src.includes(a) || !src.includes(b))
    throw new Error("force-hooks: index.ts changed; update the hook");
  src = src.replace(
    a,
    "floats.strayShare > MATH_CHAR_PAGE_FRACTION\n    )\n      warnings.push(`forced: ${mathsGiveUp.rule} ${mathsGiveUp.code}: ${mathsGiveUp.message}`);",
  );
  src = src.replace(
    b,
    "if (quality.giveUp) warnings.push(`forced: ${quality.giveUp.rule} ${quality.giveUp.code}: ${quality.giveUp.message}`);",
  );
  return { ...r, source: src };
}
