import * as fs from "fs";

/**
 * pdfkit's built-in fonts (Helvetica & co.) are WinAnsi-only: Turkish ş, ğ,
 * ı, İ (and Cyrillic, Uzbek oʻ) come out as garbage. The production image
 * ships fonts-dejavu-core, so use DejaVu Sans when it is there and keep the
 * built-in font otherwise (dev machines, CI).
 *
 * PDF_FONT_REGULAR / PDF_FONT_BOLD override the paths.
 */
const REGULAR_CANDIDATES = [
  process.env.PDF_FONT_REGULAR,
  "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
];
const BOLD_CANDIDATES = [
  process.env.PDF_FONT_BOLD,
  "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
];

const firstExisting = (paths: (string | undefined)[]): string | null => {
  for (const p of paths) {
    if (p && fs.existsSync(p)) return p;
  }
  return null;
};

export interface PdfFontNames {
  regular: string;
  bold: string;
}

/**
 * Registers the Unicode font on `doc`, selects it, and returns the names to
 * pass to `doc.font(...)` for regular and bold text.
 */
export function useUnicodeFont(doc: PDFKit.PDFDocument): PdfFontNames {
  const regular = firstExisting(REGULAR_CANDIDATES);
  if (!regular) return { regular: "Helvetica", bold: "Helvetica-Bold" };
  doc.registerFont("Body", regular);
  const bold = firstExisting(BOLD_CANDIDATES);
  doc.registerFont("Body-Bold", bold ?? regular);
  doc.font("Body");
  return { regular: "Body", bold: "Body-Bold" };
}
