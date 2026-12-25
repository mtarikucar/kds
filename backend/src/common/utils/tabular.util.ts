import { parse as parseCsv } from "csv-parse/sync";
import ExcelJS from "exceljs";

const DELIMITER_CANDIDATES = [";", ",", "\t"] as const;

/**
 * csv-parse's `delimiter` option accepts an array, but that does NOT mean
 * "try each one and see" — it means "treat every one of these as a
 * delimiter, simultaneously". A semicolon-delimited Turkish export whose
 * prices use a decimal comma ("180,50") then gets shredded on both
 * characters at once: "Fiyat" turns into two fields, "180" and "50", and
 * every field after it shifts — which is exactly the shape Excel writes
 * under a Turkish locale, not a rare edge case for this product.
 *
 * So the delimiter is sniffed from the header line ourselves — whichever
 * of `;`, `,`, `\t` appears most often outside quotes — and only that one
 * character is handed to csv-parse.
 */
export function sniffCsvDelimiter(headerLine: string): string {
  const counts: Record<string, number> = { ";": 0, ",": 0, "\t": 0 };
  let inQuotes = false;
  for (let i = 0; i < headerLine.length; i++) {
    const ch = headerLine[i];
    if (ch === '"') {
      if (inQuotes && headerLine[i + 1] === '"') {
        i++; // escaped "" inside a quoted field — not a close-quote
        continue;
      }
      inQuotes = !inQuotes;
      continue;
    }
    if (!inQuotes && ch in counts) counts[ch]++;
  }
  let best: string = ",";
  let bestCount = 0;
  for (const c of DELIMITER_CANDIDATES) {
    if (counts[c] > bestCount) {
      bestCount = counts[c];
      best = c;
    }
  }
  return best; // "," when every candidate's count is zero (single column).
}

/**
 * The first line of the file, unless it's blank — a real export can carry
 * one or more leading blank lines before the actual header row, and
 * sniffing an empty string always falls back to "," (the single-column
 * fallback), which would silently reproduce the original bug on exactly
 * the semicolon files this function exists to fix.
 */
function firstNonEmptyLine(text: string): string {
  for (const line of text.split(/\r\n|\r|\n/)) {
    if (line.trim().length > 0) return line;
  }
  return "";
}

/**
 * Excel's plain "CSV" on a Turkish Windows is written in windows-1254, not
 * UTF-8. Bytes that aren't valid UTF-8 are read as that.
 */
function decodeText(bytes: Buffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1254").decode(bytes);
  }
}

export function csvToRows(bytes: Buffer): string[][] {
  const text = decodeText(bytes).replace(/^\uFEFF/, "");
  const delimiter = sniffCsvDelimiter(firstNonEmptyLine(text));
  return parseCsv(text, {
    delimiter,
    relax_column_count: true,
    skip_empty_lines: true,
    trim: true,
  }) as string[][];
}

export async function xlsxToRows(bytes: Buffer): Promise<string[][]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes as any);
  const sheet = wb.worksheets[0];
  if (!sheet) return [];
  const out: string[][] = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const values = row.values as unknown[];
    // exceljs pads index 0 and hands back a SPARSE array: a blank spacer
    // column is a genuine hole, not a defined `undefined`. `.map()` and
    // `.filter()` silently skip holes (so a `v == null` guard never even
    // runs on them), which both drops the column and can leave `undefined`
    // reaching code downstream that assumes a string. Walk it by index
    // instead so every column position — hole or not — becomes an
    // explicit, defined "" .
    const cells: string[] = [];
    for (let i = 1; i < values.length; i++) {
      cells.push(cellValueToString(values[i]));
    }
    out.push(cells);
  });
  return out;
}

/**
 * exceljs hands back the RAW stored shape of a cell, not a display string.
 * Plain numbers and strings come through as-is, but:
 *   - a partially-formatted cell is `{ richText: [{ text, font }, ...] }`
 *   - a formula is `{ formula, result }`, and `result` itself can be an
 *     error object `{ error: "#DIV/0!" }` instead of a value
 *   - a hyperlink is `{ text, hyperlink }`
 *   - a date is a `Date` instance
 * `String(cell)` on any of the object shapes above yields the useless
 * `"[object Object]"` — which a price column then reads as 0 (a free
 * product, via parsePrice's `[^\d.,-]` strip) and a name column imports
 * literally.
 */
function cellValueToString(v: unknown): string {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    const obj = v as Record<string, unknown>;
    if (Array.isArray(obj.richText)) {
      return (obj.richText as { text?: unknown }[])
        .map((run) => (run?.text == null ? "" : String(run.text)))
        .join("");
    }
    if ("result" in obj) {
      const result = obj.result;
      const isError =
        result != null &&
        typeof result === "object" &&
        "error" in (result as Record<string, unknown>);
      return isError ? "" : cellValueToString(result);
    }
    if ("text" in obj) return String((obj as any).text ?? "");
    return "";
  }
  return String(v);
}
