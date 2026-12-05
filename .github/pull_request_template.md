## What this changes

<!-- The failure it fixes or the feature it adds, and on what kind of documents. -->

## Rules

<!-- For pdf-to-epub: the W- ids added or changed in packages/pdf-to-epub/docs/rules.md. -->

## How it was measured

<!-- Paste the scoreboard summary line: "N worse, M better, K documents". -->

- [ ] `pnpm typecheck && pnpm lint && pnpm test` pass
- [ ] quick scoreboard: 0 worse (`pnpm bench:quick`)
- [ ] the full scoreboard was run, and `bench/pdf/scoreboard.json` is updated with `--write` if numbers improved
- [ ] rules are general: no document, publisher or site names; no limits tuned to one file
- [ ] output stays deterministic

Maintainers may also run this change on private documents that are never used for development and report only aggregate scores; the closed sets are run after merges.
