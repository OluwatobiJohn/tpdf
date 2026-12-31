// Runs automatically after `npm install` (see package.json "postinstall").
//
// Copies the pdf.js runtime assets into /public/pdfjs so the viewer loads them
// from the same origin, with no dependency on an external CDN (often blocked by
// corporate firewalls / ad blockers, and prone to version mismatches):
//
//   pdf.worker.min.js  - the parsing/rendering worker
//   cmaps/             - character maps; without them CJK / many non-Latin PDFs
//                        render with missing text
//   standard_fonts/    - metrics + glyphs for the 14 standard PDF fonts, used
//                        when a PDF references Helvetica/Times/etc. without
//                        embedding them (otherwise pdf.js guesses a system font)
const fs = require("fs");
const path = require("path");

const pdfjsRoot = path.join(__dirname, "..", "node_modules", "pdfjs-dist");
const destRoot = path.join(__dirname, "..", "public", "pdfjs");

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

try {
  if (!fs.existsSync(pdfjsRoot)) {
    console.warn(`[copy-pdfjs-assets] ${pdfjsRoot} not found; skipping.`);
    process.exit(0);
  }
  fs.mkdirSync(destRoot, { recursive: true });
  fs.copyFileSync(
    path.join(pdfjsRoot, "build", "pdf.worker.min.js"),
    path.join(destRoot, "pdf.worker.min.js")
  );
  copyDir(path.join(pdfjsRoot, "cmaps"), path.join(destRoot, "cmaps"));
  copyDir(path.join(pdfjsRoot, "standard_fonts"), path.join(destRoot, "standard_fonts"));
  console.log("[copy-pdfjs-assets] Copied pdf.js worker, cmaps and standard fonts to /public/pdfjs");
} catch (err) {
  console.warn("[copy-pdfjs-assets] Failed to copy pdf.js assets:", err.message);
}
