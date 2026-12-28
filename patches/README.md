# PDF.js rendering patch

Both legacy entry points used by the converter come from pdfjs-dist 6.5.438
(Apache-2.0). pnpm applies the patch at install time. A consuming workspace
that installs the converter from source must also register the patch in its
root pnpm-workspace.yaml and update its lockfile. A standalone install from
the published package uses upstream PDF.js unless the consumer opts in.

* W-2452 reads the location table on demand for TrueType glyphs and their
  components. CFF keeps its existing array. PDF.js caches compiled outlines.
* W-2453 runs the software mask filter on the private copy it already owns.
  When starting another mask group, preserve pending and stacked masks
  and those reachable by restoring a saved graphics state. Discard the rest.

When upgrading PDF.js, check upstream for equivalent fixes first. Rebase any
remaining changes on the matching legacy bundles, update the exact version
in the workspace, regenerate the lockfile and test a frozen install. Review
changes in font dispatch, group nesting and mask lifetime. Run the glyph,
memory and filter tests, then compare full EPUBs and cropped images in Node
and a browser worker. Check both peak memory and elapsed time.
