import { randomUUID } from "node:crypto";
import { BadRequestException, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import ExcelJS from "exceljs";
import { PrismaService } from "../../../prisma/prisma.service";
import {
  IngredientMovementType,
  StockUnit,
} from "../../../common/constants/stock-management.enum";
import { BranchScope, branchScope } from "../../../common/scoping/branch-scope";
import {
  drawDownBatchesFifo,
  layerQuantity,
} from "../../../common/stock/batch-drawdown";
import { csvToRows, xlsxToRows } from "../../../common/utils/tabular.util";
import {
  STOCK_IMPORT_MAX_ROWS,
  StockImportRowDto,
} from "../dto/stock-import.dto";
import {
  SHEET_FIELDS,
  SheetField,
  foldWord,
  headerFor,
  readHeader,
  readNumber,
  readUnit,
  unitLabel,
} from "./stock-sheet";

/** Why a line can't be saved as it stands. */
export type RowProblem =
  | "NAME_MISSING"
  | "UNIT_MISSING"
  | "UNIT_DIFFERS"
  | "NUMBER_INVALID"
  | "TOO_LONG"
  | "DUPLICATE";

export interface ParsedRow extends Partial<StockImportRowDto> {
  /** Line in the file, as Excel counts it for a sheet without blank lines. */
  line: number;
  existing: { name: string; unit: string; currentStock: number } | null;
  problem: RowProblem | null;
}

const NUMBERS = {
  currentStock: { decimals: 3, max: 9_999_999.999 },
  minStock: { decimals: 3, max: 9_999_999.999 },
  costPerUnit: { decimals: 4, max: 999_999.9999 },
} as const;
const LENGTHS = { name: 200, sku: 100, barcode: 100, category: 100 } as const;

const ITEM = {
  id: true,
  name: true,
  sku: true,
  barcode: true,
  unit: true,
  currentStock: true,
  minStock: true,
  costPerUnit: true,
  categoryId: true,
} as const;
type Item = Prisma.StockItemGetPayload<{ select: typeof ITEM }>;

/** Finds the item a line talks about: by code, then barcode, then name. */
class Shelf {
  private readonly bySku = new Map<string, Item>();
  private readonly byBarcode = new Map<string, Item>();
  private readonly byName = new Map<string, Item>();
  constructor(items: Item[]) {
    for (const i of items) {
      if (i.sku) this.bySku.set(i.sku, i);
      if (i.barcode) this.byBarcode.set(i.barcode, i);
      const name = foldWord(i.name);
      if (!this.byName.has(name)) this.byName.set(name, i);
    }
  }
  find(row: { name?: string; sku?: string; barcode?: string }) {
    return (
      (row.sku && this.bySku.get(row.sku)) ||
      (row.barcode && this.byBarcode.get(row.barcode)) ||
      this.byName.get(foldWord(row.name ?? "")) ||
      null
    );
  }
}

/** Lines that name the same thing twice would each overwrite the other. */
const lineKey = (row: { name?: string; sku?: string }, item: Item | null) =>
  item?.id ?? row.sku ?? foldWord(row.name ?? "");

@Injectable()
export class StockImportService {
  constructor(private readonly prisma: PrismaService) {}

  async parse(
    scope: BranchScope,
    file: { buffer: Buffer; originalname: string },
  ): Promise<{ rows: ParsedRow[] }> {
    const { rows, decimalComma } = await this.read(file.buffer);

    // A title or a blank line may sit above the headers.
    let cols: Partial<Record<SheetField, number>> | null = null;
    let headerAt = 0;
    for (; headerAt < Math.min(rows.length, 10); headerAt++) {
      cols = readHeader(rows[headerAt]);
      if (cols) break;
    }
    if (!cols) throw new BadRequestException("STOCK_IMPORT_NO_HEADER");

    const body = rows
      .map((cells, i) => ({ cells, line: i + 1 }))
      .slice(headerAt + 1)
      .filter((r) => r.cells.some((c) => c.trim()));
    if (body.length === 0) throw new BadRequestException("STOCK_IMPORT_EMPTY");
    if (body.length > STOCK_IMPORT_MAX_ROWS) {
      throw new BadRequestException("STOCK_IMPORT_TOO_MANY");
    }

    const shelf = await this.shelf(this.prisma, scope);
    const seen = new Set<string>();
    return {
      rows: body.map(({ cells, line }) => {
        const row = this.readRow(cells, cols!, decimalComma);
        const item = shelf.find(row.values);
        let problem = row.problem;
        if (item) {
          problem ??=
            row.values.unit && row.values.unit !== item.unit
              ? "UNIT_DIFFERS"
              : null;
          row.values.unit ??= item.unit as StockUnit;
          // An item sold below zero comes back in our own file as it was.
          if (row.values.currentStock === Number(item.currentStock)) {
            delete row.values.currentStock;
          }
        }
        if ((row.values.currentStock ?? 0) < 0) problem ??= "NUMBER_INVALID";
        const key = lineKey(row.values, item);
        if (seen.has(key)) problem ??= "DUPLICATE";
        seen.add(key);
        // Last, because it is the one problem the screen can fix.
        if (!row.values.unit) problem ??= "UNIT_MISSING";
        return {
          line,
          ...row.values,
          existing: item && {
            name: item.name,
            unit: item.unit,
            currentStock: Number(item.currentStock),
          },
          problem,
        };
      }),
    };
  }

  /**
   * New names become items with their quantity as opening stock. For a listed
   * item the sheet counts as a stock count: its quantity moves to the sheet's.
   * Its cost stays, because that comes from what was really paid.
   */
  async commit(scope: BranchScope, rows: StockImportRowDto[]) {
    return this.prisma.$transaction(
      async (tx) => {
        const shelf = await this.shelf(tx, scope);
        const categories = await this.categories(tx, scope, rows);
        const place = { tenantId: scope.tenantId, branchId: scope.branchId };

        const seen = new Set<string>();
        const items: Prisma.StockItemCreateManyInput[] = [];
        const layers: Prisma.StockBatchCreateManyInput[] = [];
        const movements: Prisma.IngredientMovementCreateManyInput[] = [];
        let updated = 0;

        for (const row of rows) {
          const item = shelf.find(row);
          const key = lineKey(row, item);
          if (seen.has(key)) {
            throw new BadRequestException(`Listed twice: ${row.name}`);
          }
          seen.add(key);
          const categoryId = row.category
            ? categories.get(foldWord(row.category))
            : undefined;

          if (item) {
            if (row.unit !== item.unit) {
              throw new BadRequestException(
                `Unit of ${item.name} differs from the stock list`,
              );
            }
            if (await this.bringTo(tx, scope, item, row, categoryId)) updated++;
            continue;
          }

          const id = randomUUID();
          items.push({
            id,
            ...place,
            name: row.name.trim(),
            sku: row.sku || null,
            barcode: row.barcode || null,
            unit: row.unit,
            currentStock: row.currentStock ?? 0,
            minStock: row.minStock ?? 0,
            costPerUnit: row.costPerUnit ?? 0,
            categoryId,
          });
          if (row.currentStock) {
            layers.push({
              ...place,
              stockItemId: id,
              quantity: row.currentStock,
              costPerUnit: row.costPerUnit ?? 0,
            });
            movements.push({
              ...place,
              stockItemId: id,
              type: IngredientMovementType.IN,
              quantity: row.currentStock,
              costPerUnit: row.costPerUnit,
              referenceType: "OPENING_STOCK",
              createdById: scope.userId,
            });
          }
        }

        await tx.stockItem.createMany({ data: items });
        await tx.stockBatch.createMany({ data: layers });
        await tx.ingredientMovement.createMany({ data: movements });
        return { created: items.length, updated };
      },
      { timeout: 60_000, maxWait: 10_000 },
    );
  }

  /** The list as we would like to get it back; empty for a new restaurant. */
  async sheet(scope: BranchScope, lang: string): Promise<Buffer> {
    const items = await this.prisma.stockItem.findMany({
      where: { ...branchScope(scope), isActive: true },
      include: { category: { select: { name: true } } },
      orderBy: { name: "asc" },
    });
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Stock");
    ws.addRow(SHEET_FIELDS.map((f) => headerFor(f, lang))).font = {
      bold: true,
    };
    ws.columns.forEach((c, i) => (c.width = i === 0 ? 32 : 16));
    ws.views = [{ state: "frozen", ySplit: 1 }];
    // Codes keep their leading zeros only as text.
    ws.getColumn(2).numFmt = "@";
    ws.getColumn(3).numFmt = "@";
    for (const i of items) {
      ws.addRow([
        i.name,
        i.sku ?? "",
        i.barcode ?? "",
        i.category?.name ?? "",
        unitLabel(i.unit, lang),
        Number(i.currentStock),
        Number(i.minStock),
        Number(i.costPerUnit),
      ]);
    }
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  private async read(bytes: Buffer) {
    try {
      // An .xlsx is a zip archive; everything else is read as text.
      if (bytes.subarray(0, 2).toString("latin1") === "PK") {
        return { rows: await xlsxToRows(bytes), decimalComma: false };
      }
      if (bytes[0] === 0xd0 && bytes[1] === 0xcf) {
        throw new BadRequestException("STOCK_IMPORT_OLD_EXCEL");
      }
      // Excel separates with ";" exactly where "," is the decimal mark.
      const head = bytes.subarray(0, 2000).toString("latin1");
      return { rows: csvToRows(bytes), decimalComma: head.includes(";") };
    } catch (err) {
      if (err instanceof BadRequestException) throw err;
      throw new BadRequestException("STOCK_IMPORT_UNREADABLE");
    }
  }

  private readRow(
    cells: string[],
    cols: Partial<Record<SheetField, number>>,
    decimalComma: boolean,
  ) {
    const cell = (f: SheetField) => {
      const at = cols[f];
      // Our CSV exports put ' before a formula sign; it isn't part of the text.
      return at === undefined ? "" : (cells[at] ?? "").trim().replace(/^'/, "");
    };
    const values: Partial<StockImportRowDto> = {};
    let problem: RowProblem | null = null;

    for (const f of Object.keys(LENGTHS) as (keyof typeof LENGTHS)[]) {
      const text = cell(f);
      if (text) values[f] = text;
      if (text.length > LENGTHS[f]) problem ??= "TOO_LONG";
    }
    if (!values.name) problem ??= "NAME_MISSING";

    for (const f of Object.keys(NUMBERS) as (keyof typeof NUMBERS)[]) {
      const n = readNumber(cell(f), decimalComma);
      if (n === undefined) continue;
      const { decimals, max } = NUMBERS[f];
      if (n === null || n > max || (n < 0 && f !== "currentStock")) {
        problem ??= "NUMBER_INVALID";
        continue;
      }
      values[f] = Number(n.toFixed(decimals));
    }
    values.unit = readUnit(cell("unit"));
    return { values, problem };
  }

  private async shelf(
    db: Prisma.TransactionClient | PrismaService,
    scope: BranchScope,
  ) {
    return new Shelf(
      await db.stockItem.findMany({
        where: { ...branchScope(scope) },
        select: ITEM,
        orderBy: { createdAt: "asc" },
      }),
    );
  }

  /** Folded name → id, creating the categories the sheet introduces. */
  private async categories(
    tx: Prisma.TransactionClient,
    scope: BranchScope,
    rows: StockImportRowDto[],
  ) {
    const ids = new Map<string, string>();
    for (const c of await tx.stockItemCategory.findMany({
      where: { tenantId: scope.tenantId },
      select: { id: true, name: true },
    })) {
      ids.set(foldWord(c.name), c.id);
    }
    for (const { category } of rows) {
      const name = category?.trim();
      if (!name || ids.has(foldWord(name))) continue;
      const made = await tx.stockItemCategory.create({
        data: { name, tenantId: scope.tenantId },
        select: { id: true },
      });
      ids.set(foldWord(name), made.id);
    }
    return ids;
  }

  private async bringTo(
    tx: Prisma.TransactionClient,
    scope: BranchScope,
    item: Item,
    row: StockImportRowDto,
    categoryId?: string,
  ): Promise<boolean> {
    const delta =
      row.currentStock === undefined
        ? new Prisma.Decimal(0)
        : new Prisma.Decimal(row.currentStock).sub(item.currentStock);
    const data: Prisma.StockItemUncheckedUpdateManyInput = {};
    if (row.sku && row.sku !== item.sku) data.sku = row.sku;
    if (row.barcode && row.barcode !== item.barcode) data.barcode = row.barcode;
    if (categoryId && categoryId !== item.categoryId) {
      data.categoryId = categoryId;
    }
    if (row.minStock !== undefined && !item.minStock.equals(row.minStock)) {
      data.minStock = row.minStock;
    }
    // As a difference, so a sale that lands meanwhile isn't undone.
    if (!delta.isZero()) data.currentStock = { increment: delta };
    if (Object.keys(data).length === 0) return false;

    await tx.stockItem.updateMany({
      where: { id: item.id, ...branchScope(scope) },
      data,
    });
    if (delta.isZero()) return true;

    const place = {
      stockItemId: item.id,
      tenantId: scope.tenantId,
      branchId: scope.branchId,
    };
    if (delta.isNegative()) {
      await drawDownBatchesFifo(tx, place, delta.abs());
    } else {
      await tx.stockBatch.create({
        data: {
          ...place,
          quantity: layerQuantity(item.currentStock, delta),
          costPerUnit: item.costPerUnit,
        },
      });
    }
    await tx.ingredientMovement.create({
      data: {
        ...place,
        type: IngredientMovementType.COUNT_ADJUSTMENT,
        quantity: delta,
        referenceType: "STOCK_IMPORT",
        createdById: scope.userId,
      },
    });
    return true;
  }
}
