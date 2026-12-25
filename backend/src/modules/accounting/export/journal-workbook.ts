import * as ExcelJS from "exceljs";
import { Voucher } from "./journal";

/** Luca takes at most this many vouchers from one Excel file. */
export const LUCA_VOUCHERS_PER_FILE = 50;

/**
 * Luca's "Excel Veri Aktarımı" columns, in its order. Rows with the same
 * Fiş No and Fiş Tarihi become one voucher.
 */
const COLUMNS: Array<[header: string, width: number]> = [
  ["Fiş No", 10],
  ["Fiş Tarihi", 12],
  ["Fiş Açıklama", 34],
  ["Hesap Kodu", 16],
  ["Evrak No", 20],
  ["Evrak Tarihi", 12],
  ["Detay Açıklama", 42],
  ["Borç", 14],
  ["Alacak", 14],
  ["Miktar", 10],
  ["Belge Türü", 12],
  ["Para Birimi", 12],
  ["Kur", 8],
  ["Döviz Tutar", 12],
];

export interface InvoiceRow {
  date: string;
  number: string;
  kind: string;
  party: string;
  taxId: string;
  taxOffice: string;
  netCents: number;
  vatCents: number;
  totalCents: number;
}

const INVOICE_COLUMNS: Array<[header: string, width: number]> = [
  ["Fatura Tarihi", 12],
  ["Fatura No", 22],
  ["Tür", 14],
  ["Unvan", 36],
  ["VKN / TCKN", 14],
  ["Vergi Dairesi", 20],
  ["Matrah", 14],
  ["KDV", 14],
  ["Toplam", 14],
];

const DATE = "dd.mm.yyyy";
const MONEY = "#,##0.00";

const excelDate = (day: string) => new Date(`${day}T00:00:00.000Z`);
function sheet(
  wb: ExcelJS.Workbook,
  name: string,
  columns: Array<[string, number]>,
) {
  const ws = wb.addWorksheet(name);
  ws.addRow(columns.map(([header]) => header)).font = { bold: true };
  columns.forEach(([, width], i) => (ws.getColumn(i + 1).width = width));
  ws.views = [{ state: "frozen", ySplit: 1 }];
  return ws;
}

/**
 * `vouchers` in one workbook, numbered from `firstNumber`. The journal is the
 * first sheet, because import screens read that one.
 */
export async function journalWorkbook(
  vouchers: Voucher[],
  opts: {
    currency: string;
    firstNumber?: number;
    invoices?: { purchases: InvoiceRow[]; sales: InvoiceRow[] };
  },
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = sheet(wb, "Fişler", COLUMNS);
  // Codes and numbers are text, or Excel turns 320.10 into 320.1.
  for (const c of [1, 4, 5]) ws.getColumn(c).numFmt = "@";
  for (const c of [2, 6]) ws.getColumn(c).numFmt = DATE;
  for (const c of [8, 9]) ws.getColumn(c).numFmt = MONEY;
  vouchers.forEach((v, i) => {
    const number = String((opts.firstNumber ?? 1) + i);
    for (const line of v.lines) {
      ws.addRow([
        number,
        excelDate(v.date),
        v.description.slice(0, 100),
        line.account,
        v.documentNo?.slice(0, 40) ?? null,
        v.documentNo ? excelDate(v.date) : null,
        line.description.slice(0, 100),
        line.debit / 100,
        line.credit / 100,
        null,
        null,
        opts.currency,
        null,
        null,
      ]);
    }
  });
  if (opts.invoices) {
    invoiceSheet(wb, "Alış Faturaları", opts.invoices.purchases);
    invoiceSheet(wb, "Satış Faturaları", opts.invoices.sales);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function invoiceSheet(wb: ExcelJS.Workbook, name: string, rows: InvoiceRow[]) {
  const ws = sheet(wb, name, INVOICE_COLUMNS);
  ws.getColumn(1).numFmt = DATE;
  for (const c of [2, 5]) ws.getColumn(c).numFmt = "@";
  for (const c of [7, 8, 9]) ws.getColumn(c).numFmt = MONEY;
  for (const r of rows) {
    ws.addRow([
      excelDate(r.date),
      r.number,
      r.kind,
      r.party,
      r.taxId,
      r.taxOffice,
      r.netCents / 100,
      r.vatCents / 100,
      r.totalCents / 100,
    ]);
  }
}
