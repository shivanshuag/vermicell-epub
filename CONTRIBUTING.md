# Contributing to the Vermicell EPUB converters

Thank you for helping. Bug reports with a PDF or a web page that converts badly are the most
useful thing you can send: please attach the file (or a link to it) only if you are allowed to
share it, and say what you expected to see.

No contributor licence agreement or sign-off is needed: contributions are licensed under the
Apache License 2.0, as its section 5 says.

## Setup

You need Node 24 or later and pnpm (the version is pinned in `package.json`; `corepack enable`
picks it up).

```sh
git clone https://github.com/shivanshuag/vermicell-epub.git
cd vermicell-epub
pnpm install
pnpm build          # tsc to each package's dist/
pnpm typecheck      # tsc in every package
pnpm lint           # Biome
pnpm test           # vitest in every package
```

Inside the repository the packages import each other's TypeScript sources (the
`vermicell-source` export condition), so tests and the scoreboard run without a build.

Convert one file with the working tree:

```sh
node packages/pdf-to-epub/scripts/convert.mts in.pdf /tmp/out.epub /tmp/out.json
node packages/html-to-epub/scripts/convert.mts page.html --url https://example.org/a --out /tmp/a.epub
node packages/epub-narrow/scripts/narrow.mts in.epub /tmp/narrow.epub
```

## How a change is made

Every behaviour of the PDF converter is a numbered rule in
[packages/pdf-to-epub/docs/rules.md](packages/pdf-to-epub/docs/rules.md), with an id such as
`W-83` and a note on the round that added it. Known failures that are not fixed yet are in
[packages/pdf-to-epub/docs/limits.md](packages/pdf-to-epub/docs/limits.md).

To add or change a rule:

1. **Write the rule first.** Add it to `rules.md` under the stage it belongs to, with the next
   free `W-` id: what it detects, what it does, and why. Say how it could go wrong.
2. **Implement it** in that stage (`packages/pdf-to-epub/src/stages/`), citing the id in a
   comment next to the code.
3. **Test it** with a small synthetic case in the package's tests (build the PDF in the test,
   or use a corpus document from `bench/`).
4. **Measure it** with the public kit (below): zero documents worse.

**Rules must be general.** No document, publisher or site names in code or tests, and no
numeric limits tuned to make one file pass. A threshold should come from what the rule
measures (a share of the page, of the body font size, of the lines), and should still hold on
documents you have not seen. A rule that fixes one file and helps no other is not merged.

The same holds for `html-to-epub`: its cleaning rules are described in its README and code,
and must not name sites.

## Measuring a change with the public kit

`bench/` holds a corpus of redistributable documents (public-domain books typeset with Typst,
CC BY papers, non-English PDFs), hand-checked truth files for each, and a scoreboard. The
committed `bench/pdf/scoreboard.json` is the floor: no number may get worse.

```sh
bench/fetch-epubcheck.sh                  # EPUBCheck 5.4.0 (needs Java 17+)
bench/pdf/build-corpus.sh                 # books: downloads sources, typesets with Typst
bench/pdf/papers/fetch.sh                 # papers (CC BY 4.0, from arXiv and PLOS)
bench/pdf/langs/build-langs.sh            # non-English PDFs

node bench/pdf/scoreboard.mts --convert --quick --jobs 2   # while iterating (about 20 documents)
node bench/pdf/scoreboard.mts --convert --jobs 2           # the full board, once at the end
```

It prints every number that got better or worse and exits 1 if one got worse. When your
change improves numbers, run the full board with `--write` and commit the new
`scoreboard.json` in the same pull request. Documents whose files are missing on your machine
are skipped. See [bench/README.md](bench/README.md) for details.

**Maintainers may run private checks.** The public corpus is small, so maintainers may also
run a pull request against private documents that are never used for development, and report
only aggregate scores. Those documents cannot be shared. The closed sets described in
[METHOD.md](METHOD.md) are run after merges, not on pull requests.

## Using AI coding agents

Contributions made with AI coding agents are welcome; the converters themselves were built that
way (see [METHOD.md](METHOD.md)). Point your agent at [AGENTS.md](AGENTS.md), the map of the
repository and its rules. Then:

- You are responsible for every line you submit: read it, understand it, and be ready to
  explain it in review.
- Say in the pull request that an agent helped.
- Include the scoreboard results: the quick tier while you iterate, the full board before you
  ask for review. The 0-worse gate applies as to any other change.
- One rule per pull request, with its tests. Describe a new rule in
  `packages/pdf-to-epub/docs/rules.md` with the next free `W-` id before the code.
- No bulk reformatting or unrelated clean-ups.
- Do not let an agent fetch or commit documents you have no right to redistribute.

## Pull requests

- One subject per pull request; say what failure it fixes and how you measured it.
- `pnpm typecheck && pnpm lint && pnpm test` must pass, and the quick scoreboard must show
  0 worse (CI runs both).
- Keep the packages free of site, publisher and document names, and keep `src/` browser-safe
  (Node-only code lives in `node.ts`, `cli.ts` and `scripts/`).
- Output must stay deterministic: the same input gives the same EPUB bytes.

By contributing you agree that your contributions are licensed under the Apache License 2.0
and that you follow the [code of conduct](CODE_OF_CONDUCT.md).
