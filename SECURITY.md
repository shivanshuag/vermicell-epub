# Security policy

The converters handle files that come from anywhere: PDFs, web pages and EPUBs. Treat every input as
hostile. This page says what the converters defend against, what they do not, and how to report
a problem.

## Reporting a vulnerability

Please do not open a public issue. Report it privately through GitHub's private vulnerability
reporting: the repository's **Security** tab, then **Report a vulnerability**
(<https://github.com/shivanshuag/vermicell-epub/security/advisories/new>). Give a description,
the affected package and version, and a file or steps that reproduce it. If the file is the
problem (a crafted PDF, say), attach it to the report. We aim to acknowledge reports within a
week and to fix confirmed problems before saying anything in public. Tell us how you would like
to be credited.

## Supported versions

Only the latest released minor version gets security fixes while the project is below 1.0.

## What to expect from the converters

- **Malicious PDFs.** PDFs are parsed by pdf.js from the bytes given; the converter does not
  enable pdf.js's scripting support, so JavaScript inside a PDF is not run, and nothing the PDF
  points to is fetched. Bugs in pdf.js itself are pdf.js's; we pin its version and update it
  when it ships fixes. A PDF can still cost a lot of time and memory (huge pages, deep object
  graphs, very large images). The converter has a time budget and gives up with `timeout`
  when it runs too long, but a server that
  converts untrusted files should also run conversions in a separate worker or process with
  its own memory limit and wall-clock timeout.
- **Zip bombs.** EPUBs are zip files. `epub-narrow` and the metadata updater read EPUBs; a
  crafted EPUB can declare entries that expand to far more than their compressed size. Check
  the size of untrusted EPUBs before passing them in, and run the work with a memory limit.
- **Web pages.** `html-to-epub` never runs a page's scripts. Its output keeps only a strict
  whitelist of XHTML elements and attributes, so scripts, event handlers, forms, iframes and
  styles from the page do not reach the EPUB. The Node helpers (`fetchPage`, `nodeImageFetcher`)
  cap response sizes and times, but they fetch whatever URL they are given: on a server,
  block requests to private and internal addresses yourself (server-side request forgery).
- **Images** in web articles are capped in number, total bytes and pixel size, and re-encoded
  before they go into an EPUB.

If any of these protections fails, that is a vulnerability: please report it as above.
