# Changelog

The three packages are versioned together. Each has its own detailed changelog:
[pdf-to-epub](packages/pdf-to-epub/CHANGELOG.md),
[html-to-epub](packages/html-to-epub/CHANGELOG.md),
[epub-narrow](packages/epub-narrow/CHANGELOG.md).

## 0.1.0 (unreleased)

First public release of `@vermicell/pdf-to-epub`, `@vermicell/html-to-epub` and
`@vermicell/epub-narrow`:

- Built packages (`dist/` with type declarations) and command-line tools for all three.
- pdf.js data files (CMaps, standard fonts, WebAssembly decoders) ship inside
  `@vermicell/pdf-to-epub`, so browser bundlers find them under any `node_modules` layout.
- The public measuring kit in `bench/`: corpus build scripts, truth files and the scoreboard.
