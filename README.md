# PDF N-Up

PDF N-Up is a small, client-side web app that arranges repeated copies of a
single PDF page or JPEG/PNG image on one sheet, or imposes sequential pages across multiple sheets. It is useful for preparing print-ready sheets
while keeping the source page's visual content in PDF form rather than
rasterising it.

All document processing happens in the browser. Source and generated PDF data
is not uploaded to a server.

Demo: <https://pdfnup.gock.net/>

## Features

- Drag-and-drop or file-picker input
- Validates that the source is a non-empty PDF, JPEG or PNG and lets you select a page to repeat
- Pages offers sequential N-up, page ranges and row/column reading order
- Choose a repeat page visually with eight thumbnails at a time, loaded only while Pages is open; Apply pages commits page settings together
- Repeat mode accepts a total quantity, leaving unused final cells blank or filling them with extra copies
- Multi-sheet canvas previews include sheet navigation and per-sheet measurements
- Rejects encrypted, password-protected, malformed and layered PDFs
- Accepts PDF, JPEG and PNG files up to 50 MB, subject to the browser's available memory
- Supports 2-up (2×1), 4-up (2×2), 8-up (4×2), 9-up (3×3) and 16-up (4×4)
- Supports custom grids with up to 20 rows or columns and 100 copies per sheet
- Layout details can fit as many exact-sized copies as possible on fixed paper, considering both artwork orientations
- Custom grid, paper dimensions and copy dimensions open in compact modals
- Handles rotation, physical `/UserUnit` scaling and the CropBox/MediaBox intersection
- Converts valid blank pages, including pages without a content stream
- Automatically transposes rectangular grids for landscape source pages
- Expands the output sheet at 100% copy scale by default, or scales copies onto
  the visible source page size in whichever sheet orientation gives the best fit
- Identifies dimensions matching ISO A-series and common US paper sizes
- Generates the result entirely in browser memory, using the browser's PDF viewer
  when available and a bundled PDF.js canvas preview otherwise
- Lets the user explicitly open or download the generated PDF
- Batch-convert up to 20 PDFs and images with per-file page selection, removal, replacement, selective retry, cancellation, individual downloads and one ZIP
- Opt in to remember layout settings locally; Reset settings removes saved preferences
- Automatically show measurement overlays in ruler mode without changing the saved PDF
- Review sheet size, finished copy sizes, scale, capacity and totals beside Save PDF; varied sizes open in a modal
- Exact percentage or linked copy dimensions preserve proportions and report when the sheet is too small
- Optional crop marks reserve at least 5 mm margins and 10 mm gaps outside the artwork
- Crop mark options can preserve copy scale by enlarging the sheet, or fit marks on selected paper
- Guillotine guides can extend to paper edges, stopping before neighbouring artwork
- Offers A4, A3 and custom output paper dimensions with automatic best-fit orientation
- Supports outer margins and gaps between copies, measured in millimetres
- Spacing details offers individual edge margins and horizontal/vertical gaps
- Offers conversion cancellation, document clearing and PDF.js preview retry
- Warns when annotations or form fields will not be copied
- Does not retain conversion history or document metadata in browser storage
- Responsive interface with keyboard-accessible controls

Interactive PDF features are outside the current imposition pipeline. Links,
annotations and form controls are not copied to the output, although their
visible appearances may remain part of the page content.

Export layered documents as flattened PDFs with the intended layers visible before
converting. Cropping or using a smaller TrimBox can leave hidden artwork recoverable
in the generated PDF. Remove sensitive content in a PDF editor before sharing.

Sequential mode preserves the order of entered ranges (for example `3-6, 1`).
The first selected page determines source-sized or expanded output paper. Mixed
page sizes fit proportionally in the same cells; exact sizing reports pages that
cannot fit. Unused cells on the final sheet remain blank. Selection is limited
to 10,000 pages and output to 1,000 sheets per PDF. Page ranges and quantities are never stored
in remembered settings. Batch mode applies the range to each document.

## Print preparation

Settings buttons show active paper and copy dimensions, custom grids, page selections
and bleed settings. Print-readiness notes check every generated sheet against A4/A3
and flag artwork within a suggested 5 mm printer allowance. This is a guide: the
app cannot detect a printer's printable area. JPEG/PNG inputs also show a warning
below approximately 150 ppi at their largest output size; embedded PDF images are
not analysed for resolution. Batch results show these checks per file.

Bleed / trim selects either the visible source page or the source TrimBox as the
finished copy area, and reserves 0–20 mm bleed per edge. Available source artwork
supplies bleed; missing artwork is reported rather than generated. Copy sizing
refers to the finished trim. Crop marks remain outside the bleed. PDF TrimBox and
BleedBox metadata describe sheet-wide envelopes, since a PDF page has only one
of each box; they do not describe individual copies. Enable crop marks for cutting.

Ruler mode offers zoom, fit sheet, fit width and scrolling to inspect details,
with direct sheet-number navigation. Measurements remain in physical millimetres
and these preview controls do not alter the saved PDF.

Use Measure mode to drag a distance or Pan mode to scroll the sheet on touchscreens.
Keyboard users can focus the ruler, move with arrow keys (Shift moves 10 mm),
press Space or Enter to set each endpoint, and adjust focused endpoints with arrows.
Escape clears the measurement. The readout and controls wrap on smaller screens.

Settings remain editable during generation. The previous successful preview stays
visible until the latest settings finish; it is labelled as previous output and
uses a canvas without the native PDF toolbar. Save and open actions wait for an
up-to-date result. Cancelling retains the source for retry. A rejected replacement
preserves the current document. Replacing a document resets its page range and
quantity while retaining layout preferences.

## How the layout works

In repeat mode, automatic sizing on expanded paper keeps copies at 100%.
In sequential mode, the first selected page determines the cell dimensions;
each selected page scales proportionally to fit its cell. Use exact percentage
sizing to preserve a specified scale across mixed page sizes. Fixed paper
(source-page size, A4, A3 or custom millimetre dimensions) uses the best-fit sheet
orientation and uniformly scales and centres each copy within its cell. Exact
percentage or dimension modes retain the requested size. Editing a copy dimension fixes that axis and calculates the other from each
source page, including in batches; artwork is never stretched. Requests
that cannot fit fixed paper are rejected with the maximum available scale.

For example:

- 4-up (2×2) expanded paper is twice as wide and twice as high as the source
- 4-up source-page size uses 50% copies
- 8-up uses four columns and two rows for a portrait source

Preset rectangular grids are transposed for landscape pages; custom grids keep
the selected rows and columns. Fixed-paper output also
compares portrait and landscape sheet orientations and chooses the larger fit.

PDF pages larger than 14,400 points (5,080 mm) on either output axis are
rejected for compatibility with common PDF readers. When expanded paper would
exceed that limit, choose source-page size instead. The validated source remains
available after an incompatible output choice, so it does not need to be selected again.

Margins and gaps default to zero. Expanded paper adds twice the outer margin
and one gap between each adjacent row or column, while retaining the requested copy scale (100% in automatic mode).
Fixed paper deducts this spacing from the available area before calculating
the best uniform fit. Print at actual size to preserve the generated dimensions.

Batch input and combined results are each limited to 100 MB; the 50 MB per-file limit still applies. Files run sequentially, and failed files do not prevent other results from being downloaded. Batch results use a snapshot of the current settings. Run the batch again after changing options. ZIP entries have numbered prefixes to keep duplicate filenames distinct. All batch data is held only in memory and released on replacement, clearing or closing the tab.

The generated filename includes the selected layout. For example,
`handout.pdf` becomes `handout_8up.pdf` for an 8-up conversion.

## Image input

JPEG and PNG images are embedded as a single PDF page at 96 pixels per inch,
with transparency preserved for PNG. Image resolution metadata is ignored. Use
the copy width/height controls to choose an exact printed size. Multiple files
create separate PDFs in the existing batch/ZIP workflow.

JPEG conversion preserves compressed image data and colour information while
discarding EXIF, XMP, IPTC, comments and embedded JFIF thumbnails.

## Use the app

1. Open the app in a current browser.
2. Select or drop a PDF, JPEG or PNG and select the page to repeat.
3. The app validates, converts and displays the result in an embedded preview.
4. Open the generated PDF in a new tab or choose Save PDF when needed.
   Built-in viewer controls may also offer saving and printing.

The application ships version-pinned copies of `pdf-lib`, PDF.js `6.2.108`
(including its worker, CMaps, standard fonts, ICC profiles and image decoders),
and `fflate` for ZIP packaging.
All runtime resources load from the same site; there are no CDN requests.

The charcoal interface uses locally bundled IBM Plex Sans (Latin, weights 400,
500 and 600) with tabular numerals for measurements and counts. Vite emits the
font files from the pinned `@fontsource/ibm-plex-sans` dependency; no external
font service is contacted. Its licence is included at
`public/fonts/ibm-plex-sans-LICENSE.txt`.

## Run locally

The app uses React, TypeScript and Vite. Node.js 22.13 or newer and pnpm are
required for development and production builds. Document processing remains
entirely in the browser.

```sh
pnpm install
pnpm dev
```

Open the local URL printed by Vite. Do not open `index.html` through a `file://`
URL; browsers block module and worker loading in that context.

## Development checks

```sh
pnpm check
```

This verifies PDF.js asset handling, TypeScript, tests, Biome linting and formatting, CSS linting
and the production build. Browser code and Node build tooling have separate TypeScript
checks; tooling declarations target Node.js 22. Useful individual commands are:

```sh
pnpm test
pnpm typecheck
pnpm lint
pnpm biome:check
pnpm lint:css
pnpm format:check
pnpm build
pnpm preview
pnpm audit
```

Vite bundles the lazy-loaded PDF.js module and emits its fingerprinted worker.
A build plugin emits the required CMaps, fonts, ICC profiles, image decoders
and licence notices from the installed dependencies directly into `dist/assets/`.
Unused QuickJS scripting files are excluded. During development, the same plugin
serves these resources directly from `node_modules`; no generated files are
written into `public/`. Vite also bundles pdf-lib into the conversion worker.

Biome replaces ESLint and Prettier for JavaScript, TypeScript, JSX and JSON.
Stylelint checks plain CSS and CSS Modules.

The repository enforces a seven-day `minimumReleaseAge` in `pnpm-workspace.yaml`.
Do not bypass it for dependency updates. Both PDF libraries are represented in
the lockfile and can be checked with `pnpm audit`. This repository does not
include CI, scheduled audits or deployment workflows. Run checks and audits
locally, or configure them in your hosting/CI service.

Tests exercise PDF conversion, physical scaling, rotation, blank pages,
spacing, invalid input, source retention, Japanese CMaps, JPEG 2000 decoding,
worker termination, React interaction and preview cancellation. They use Node,
React DOM with jsdom, and focused preview doubles, without browser smoke tests.

## Deploy

```sh
pnpm build
```

Publish the contents of `dist/` to a static web host. The relative Vite base
supports deployment under a subdirectory, including GitHub Pages.

`wrangler.jsonc` configures Cloudflare Workers static assets with the worker name
`pdf-nup` and `dist/` as the asset directory. It is an optional hosting
configuration, not an automated deployment workflow. Build locally before using
it, and configure deployment credentials and any branch restrictions separately
in your hosting service. Wrangler is not installed as a project dependency.

No environment variables or database are required. All runtime resources load
from the same site. The production security policy remains strict; Vite's
local development server allows its injected refresh preamble and styles.

## Privacy

Selected PDF data and generated output remain in browser memory until the source
is replaced, cleared or the tab is closed. Generated object URLs are revoked when they
are no longer needed.

The app does not retain conversion history, filenames, file sizes, completion
times, source PDFs or generated PDFs in persistent browser storage.

The browser requests application code and PDF library resources from the site
host. Those requests reveal ordinary network metadata such as the user's IP
address, but do not include selected or generated PDF data. The Content Security
Policy restricts resource connections to this origin and permits WebAssembly
decoding without enabling JavaScript string evaluation.

The browser or operating system may temporarily write PDF data to disk while
processing or previewing it, including in a browser cache, temporary directory
or virtual-memory file. Their location and retention are controlled by the
browser and operating system. The completed PDF is saved to Downloads, or
another selected location, only when the user chooses Download.

Large or unusually complex PDFs may require several times their file size in
working memory. The 50 MB validation limit is an upper bound, not a guarantee
that every device can complete the conversion. Parsing and conversion each run
in a dedicated worker with a 30-second deadline. Cancel terminates that worker
and releases its parsed data. The source file stays in memory for Retry output;
Clear releases the source and output. After validation, worker failures likewise
retain the source for retry without another file selection.
Generated PDFs above 100 MB are rejected after serialisation.

Browsers supporting inline PDFs use their built-in PDF viewer. Its rendering
limits and controls are managed by the browser. The viewer remains mounted while
the converter is hidden so guide navigation preserves its inspection state.

Other browsers use the bundled PDF.js canvas preview, with an 8-second
library-loading timeout and a 20-second overall deadline. It retries on request
and rerenders when the panel becomes visible or changes size. These preview
canvases are capped at approximately four million pixels; source images above
16 megapixels may be omitted. Open the generated PDF in a PDF reader to check it
before printing. Save PDF is available in both preview modes. The PDF.js preview
retains its parsed document across resizing and temporary hiding to avoid
repeated parsing. Page render resources are cleaned up after drawing or settled
cancellation; replacement, clearing, disposal or a preview failure releases the document.

These are recovery measures, not a hard memory sandbox. Browsers do not expose
a per-worker heap limit, and a highly compressed or pathological PDF can still
exhaust memory before a deadline or output-size check takes effect.

## Project structure

- `index.html` — Vite entry point, metadata and production security policy
- `src/App.tsx` — composes the interface and connects conversion state to components
- `src/SourcePicker.tsx`, `src/ConversionOptions.tsx`, `src/ConversionFeedback.tsx`, `src/OutputPanel.tsx` — focused converter components
- `src/AppHeader.tsx`, `src/AppFooter.tsx`, `src/PageHeading.tsx`, `src/Help.tsx`, `src/DropOverlay.tsx` — navigation, information and file-drop UI
- `src/useView.ts`, `src/useFileDrop.ts` — hash navigation and viewport file-drop handling
- `src/useConversion.ts` — conversion state, file validation and document lifecycle
- `src/format.ts` — display formatting and old-history cleanup
- `src/geometry.ts` — pure layout, rotation and page-size calculations
- `src/conversion.ts` — PDF parsing and generation engine
- `src/conversion-worker.ts`, `src/worker-client.ts` — worker transport and watchdog
- `src/Preview.tsx`, `src/preview.ts` — preview component and render lifecycle
- `src/dependencies.ts`, `src/async.ts` — lazy PDF.js loading and deadlines
- `src/types.ts` — shared PDF metadata and worker protocol types
- `src/BatchPanel.tsx`, `src/useBatch.ts`, `src/batch.ts` — batch controls, lifecycle and sequential processing
- `src/archive.ts`, `src/archive-worker.ts`, `src/archive-client.ts` — local ZIP packaging in a terminable worker
- `src/preferences.ts` — allowlisted, opt-in settings storage
- `src/measurements.ts` — preview-only measurement drawing
- `src/read-source-file.ts` — shared cancellable file validation and reading
- `css/base.css` — shared CSS variables, document defaults and accessibility rules
- `src/*.module.css` — scoped component styles with their responsive rules; `ui.module.css` shares button and panel styles
- `public/` — site icons
- `test/` — Node, React and PDF integration tests
- `build/pdfjs-assets.ts` — development asset serving and production asset emission
- `vite.config.ts`, `tsconfig.json`, `tsconfig.node.json` — build and separate strict browser/tooling TypeScript configuration

Keep component styles beside their component and use the shared CSS variables for
common colours, spacing, typography and radii. Component tests load CSS Modules
through Vite; visibility assertions use the native `hidden` attribute rather than
generated class names.

## Browser requirements

Use a current version of Chrome, Edge, Firefox or Safari with JavaScript enabled.
The app relies on ES modules, module workers, `File`, `Blob`, typed arrays,
`URL.createObjectURL`, `ResizeObserver`, `inert`, WebAssembly and canvas rendering.
