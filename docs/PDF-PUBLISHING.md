# Selectable text in publication PDFs

## Finding

Selectable text is feasible through the browser's existing print renderer. The current automatic publication path uses html2canvas plus jsPDF page images, so its manuscript text is not searchable/selectable. The current system PDF export already uses browser/native printing and can retain selectable text.

A same-source two-page proof produced 41,721 bytes through the raster publication renderer and 19,606 bytes through Chromium native print. pdftotext extracted the complete paragraph text only from native print. pdffonts confirmed embedded, subset Georgia/Georgia-Bold with Unicode mappings. A separate mixed-format proof extracted accented text, Chinese 雪 and emoji 😀 and included embedded font fallbacks. Manual page breaks, two-page output and first-line indentation were retained. First-page PNGs from both paths were visually inspected; text is legible, but heading/body vertical positions differ. This small proof is not a general layout or file-size guarantee.

## Why this cannot be a drop-in replacement

- Browser window.print opens a user-controlled dialog and returns no PDF bytes. A webpage cannot silently obtain its Save as PDF output. Playwright page.pdf provides bytes for local testing, but is not a supported in-product browser API.
- Tauri's existing print_manuscript command opens the system print flow. Cross-platform silent PDF bytes require reviewed WKWebView PDF capture on macOS and equivalent WebView2 support on Windows, plus font/pagination verification. Merely drawing visible WebView bounds is insufficient for a paginated manuscript.
- The native @media print/@page path and the frozen publication canvas currently differ in heading/paragraph vertical placement. Consolidate print layout rules and compare page count, glyph geometry, headings, indents, spacing, headers/footers, colors, manual breaks and fallback fonts before changing publishing output.
- An alternative embedded vector PDF renderer needs font discovery/embedding permissions, OpenType shaping, bidi/complex-script/emoji fallback and the same line-breaking/pagination metrics. Reconstructing text with jsPDF's default fonts would lose fidelity. Invisible OCR/text overlays are not an equivalent accessible, faithful replacement.
- A trusted headless rendering service could provide browser PDFs across platforms, but introduces document upload, execution isolation, font packaging, privacy and cost requirements and requires an approved backend contract. No service was added.

## Recommended follow-up

Preserve the current automatic publication renderer until a byte-producing print architecture and layout parity are approved. Prefer reusing the existing print engine over reimplementing shaping. For an interim explicitly user-driven workflow, consider allowing a user to select a PDF they saved through the existing print dialog, validate it through the existing backend PDF contracts, and publish that immutable file; that is not implemented in this update.

Local evidence can be regenerated with the browser pdf-text.spec.js test and the emulator publishing test. The latter writes publication-proof.pdf and selectable-publication-proof.pdf for the same manuscript. Use pdftotext, pdffonts and pdftoppm to verify extraction, embedding and appearance. The current backend's 10 MB/300-page limits remain authoritative.
