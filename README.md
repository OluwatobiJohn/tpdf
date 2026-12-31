# PDF Editor (Next.js)

Open a PDF, a Word document or an image, edit it in the browser and download a real PDF.
What you see in the editor is what you get in the file.

## Features

- **Open**: PDF, DOCX, and images (PNG/JPG/WebP…). Select or drop several files to merge
  them. Password-protected PDFs prompt for the password. Paste a file with ⌘/Ctrl+V.
- **Merge PDFs**: while editing, choose **Merge PDF files into this document** in the toolbar
  to append one or more PDFs in selection order. Password-protected files prompt for their
  passwords, and the merged document downloads as one PDF.
- **Word → PDF with formatting intact**: fonts, sizes, colours, highlights, bold/italic/underline,
  strikethrough, superscript, lists, tab stops, tables (borders, shading, merged cells, repeating
  header rows), images, headers/footers with page numbers, page size, margins and orientation.
- **Edit**: add text (fonts, size, colour, alignment, background), **edit existing text** (click a
  line: it is covered and replaced with matching font, size and colour), signatures (draw, type
  or upload; saved for reuse), dates, ✓ / ✗ / • marks, images, whiteout, highlight, rectangles,
  ellipses and freehand drawing.
- **Pages**: thumbnails, drag to reorder, rotate, delete, insert blank pages or pages from another file.
- **Crisp preview**: pages render at the screen's exact pixel density (Retina/HiDPI), and re-render
  sharply after zooming. Editor text uses the same font files that are embedded in the PDF, with
  identical line breaks, so the download matches the preview.
- **Comfort**: undo/redo for everything, keyboard shortcuts (see the ⌨ button), ⌘/Ctrl+scroll
  zoom, fit width / fit page, autosave on this device (resume after a reload), print.

## Setup

```bash
npm install      # also copies the pdf.js worker, CMaps and standard fonts to public/pdfjs
npm run dev      # http://localhost:3000
```

## Word conversion engines

The upload screen shows which engine is active and lets you choose (Automatic / LibreOffice / In my browser).

| Engine | Fidelity | Needs |
| --- | --- | --- |
| **LibreOffice** (server) | Best: real layout engine, vector text | LibreOffice installed where the Next.js server runs, or a Gotenberg service |
| **In the browser** (default fallback) | Very good: browser layout with metric-compatible fonts | Nothing |

**LibreOffice** is detected automatically. Install it and restart the server:

```bash
brew install --cask libreoffice          # macOS
sudo apt-get install -y libreoffice-writer fonts-crosextra-carlito fonts-crosextra-caladea   # Debian/Ubuntu
```

Optional environment variables:

- `LIBREOFFICE_PATH` (or `SOFFICE_PATH`): path to `soffice` if it is not in a standard location.
- `GOTENBERG_URL`: base URL of a [Gotenberg](https://gotenberg.dev) instance
  (`docker run --rm -p 3001:3000 gotenberg/gotenberg:8`, then `GOTENBERG_URL=http://localhost:3001`).
  Gotenberg takes precedence over a local LibreOffice.

With a server engine, `.doc`, `.odt`, `.rtf`, `.pptx`, `.xlsx` and similar files can be opened too.

**In-browser engine** (`lib/convert/docx/`): `docx-preview` turns the document into styled HTML
inside an isolated iframe. Fonts that aren't installed are replaced by metric-compatible ones
shipped in `public/fonts`: Calibri → Carlito, Cambria → Caladea, Arial/Helvetica → Liberation Sans,
Times New Roman → Liberation Serif, Courier New → Liberation Mono. Pages are then split the way
Word splits them (`paginate.ts`: line-level paragraph splits, widow/orphan control,
keep-with-next headings, table rows with repeated header rows, live PAGE/NUMPAGES fields).
Each page is rasterised at 288 DPI with an invisible text layer, so the PDF stays searchable and
selectable. `preprocess.ts` also corrects docx-preview's section handling: each section starts
on its own page with its own size and orientation, and sections inherit headers and footers.

## How the WYSIWYG preview works

- **Rendering**: `components/PageView.tsx` renders each page with pdf.js into a canvas whose
  backing store is `CSS size × devicePixelRatio`, using a transform instead of CSS upscaling.
  Pages render lazily as they scroll into view, and zooming keeps the old bitmap visible until
  the sharp one is ready.
- **Coordinates**: elements are stored in PDF points in the page's *display* space
  (`types/index.ts`), independent of zoom. Export maps them back with the inverse of the pdf.js
  viewport transform (`lib/geometry.ts`), so rotation and crop boxes are handled exactly.
- **Text**: `lib/fonts.ts` defines the fonts that are used both by CSS (`@font-face` in
  `app/globals.css`) and by the exporter (embedded with fontkit). Kerning and ligatures are off
  in both. The exporter reads the browser's own line breaks (`lib/textLayout.ts`). Text with
  characters outside the embedded font is rasterised at high resolution, so it still looks
  identical.
- **Export** (`lib/exportPdf.ts`): when the page set is unchanged, edits are drawn into the
  original file, which keeps its links, forms and metadata. Otherwise pages are copied into a new
  document. Highlights use multiply blending, as in the preview.

## Project map

```
app/                    Next.js app (page, global CSS + @font-face, /api/convert route)
components/             Editor UI: TopBar, ToolBar, Viewer, PageView, Thumbnails,
                        PropertiesBar, SignatureModal, UploadDropzone, DialogHost
components/elements/    Draggable/resizable overlay elements
lib/store.ts            Zustand store (document, pages, elements, transactional undo/redo)
lib/exportPdf.ts        Final PDF generation (pdf-lib + fontkit)
lib/convert/            File import: PDF/image/DOCX → PDF, server conversion client
lib/server/             LibreOffice / Gotenberg conversion (server only)
lib/persist.ts          IndexedDB autosave
public/fonts/           Bundled fonts (SIL OFL / Apache licences included)
```

## Notes and limitations

- **Whiteout and "Edit text" cover content visually.** The original words remain in the PDF's
  data and can still be extracted. Use a dedicated redaction tool for sensitive information.
- In-browser DOCX conversion produces image-based pages with a hidden text layer. For vector
  output, or for complex layouts (text boxes, floating shapes, footnote-heavy documents,
  multi-column flows), enable LibreOffice.
- Autosave keeps documents in this browser's IndexedDB only. PDF passwords are never stored.
- Next.js 14.2.x has published security advisories. Plan an upgrade to a currently supported
  Next.js release before deploying publicly.
