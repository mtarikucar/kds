import { BadRequestException, Injectable } from "@nestjs/common";
import { TaxCalculationService } from "../../accounting/services/tax-calculation.service";
import {
  resolveEffectivePrice,
  isCampaignActive,
  CampaignPricable,
} from "./combo-pricing";

/**
 * Pure line-item pricing/totals/tax computation, extracted VERBATIM from the
 * identical block that createInner() and update() shared in OrdersService
 * (wave-d2 god-file split). Zero DB / transaction involvement — given the
 * already-validated DTO items plus the server-side product/modifier maps, it
 * deterministically produces the nested-`create` OrderItem rows and the
 * running totals. OrdersService keeps owning every $transaction boundary,
 * validation, and the discount POLICY (create throws on over-discount;
 * update caps via Math.min) — only the shared math moved here.
 *
 * Money note: prices are KDV-INCLUSIVE. `subtotal = qty * (price +
 * modifierTotal)`; per-line `taxAmount` is *extracted* from that subtotal via
 * TaxCalculationService.extractTax (only when a tax service is supplied — the
 * caller may construct OrdersService without one, in which case taxAmount
 * stays 0 exactly as before). Caller passes its own (optionally undefined)
 * tax service so behaviour is identical to the inlined version.
 */
export interface PricingItemInput {
  productId: string;
  quantity: number;
  notes?: string;
  held?: boolean;
  course?: number;
  modifiers?: Array<{ modifierId: string; quantity: number }>;
  /** İkram: serve free. Priced at 0; listUnitPrice keeps the unit value. */
  complimentary?: boolean;
  /** Tartılı satış: weighed grams for a soldByWeight product. */
  weightGrams?: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** "0,450 kg" — Turkish decimal comma, three decimals. */
export function formatWeight(grams: number): string {
  return `${(grams / 1000).toFixed(3).replace(".", ",")} kg`;
}

const WEIGHT_NOTE = /^\d+,\d{3} kg(?: · )?/;

/** Put the weight in front of the line note (kitchen ticket, receipt, KDS). */
export function weightNote(grams: number, notes?: string): string {
  const rest = (notes ?? "").replace(WEIGHT_NOTE, "").trim();
  return rest ? `${formatWeight(grams)} · ${rest}` : formatWeight(grams);
}

export interface PricedOrderItem {
  productId: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  modifierTotal: number;
  taxRate: number;
  taxAmount: number;
  notes: string | undefined;
  // Course firing — set only when the line is held / has a course, so
  // existing toEqual specs are unaffected.
  held?: boolean;
  course?: number;
  // Set ONLY when a campaign discount is active: the pre-discount catalog unit
  // price, so the receipt/analytics can show "was X". undefined otherwise —
  // Jest toEqual ignores undefined keys so existing specs are unaffected.
  listUnitPrice?: number;
  // İkram line: unitPrice/subtotal/tax are 0 and listUnitPrice is the unit
  // value (price + modifiers) the guest would have paid.
  isComplimentary?: boolean;
  // Tartılı satış: set only on weighed lines.
  weightGrams?: number;
  modifiers?: {
    create: Array<{
      modifierId: string;
      quantity: number;
      priceAdjustment: number;
    }>;
  };
}

export interface PricingResult {
  orderItems: PricedOrderItem[];
  totalAmount: number;
  totalTaxAmount: number;
}

@Injectable()
export class OrderPricingCalculator {
  /**
   * Compute priced order-item rows + running totals. `productMap` and
   * `modifierMap` are the server-side, already-validated catalog lookups
   * (never trust client prices). `taxCalculationService` is optional to
   * mirror OrdersService's `@Optional()` injection — when absent, per-line
   * taxAmount is 0 and totalTaxAmount stays 0, byte-for-byte as before.
   */
  priceItems(
    items: ReadonlyArray<PricingItemInput>,
    productMap: Map<
      string,
      {
        price: unknown;
        taxRate?: number | null;
        soldByWeight?: boolean | null;
      } & Partial<CampaignPricable>
    >,
    modifierMap: Map<string, { priceAdjustment: unknown }>,
    taxCalculationService?: Pick<TaxCalculationService, "extractTax">,
    now: Date = new Date(),
  ): PricingResult {
    let totalAmount = 0;
    let totalTaxAmount = 0;
    const orderItems = items.map((item) => {
      const product = productMap.get(item.productId);
      // Campaign-aware SINGLE source of truth: the charged price is the active
      // campaign price when its window is open, else the list price. Identical
      // to Number(product.price) for products without a campaign.
      let serverPrice = resolveEffectivePrice(product ?? { price: 0 }, now);
      let listUnitPrice =
        product && isCampaignActive(product, now)
          ? Number(product.price)
          : undefined;
      // Tartılı satış: the catalog price is per kg; the line's unit price is
      // that x the weighed kg, so `subtotal = qty x unit` keeps holding.
      const weighed = !!product?.soldByWeight;
      let notes = item.notes;
      if (weighed) {
        const grams = item.weightGrams;
        if (!grams || !Number.isInteger(grams) || grams < 1 || grams > 100000) {
          throw new BadRequestException(
            "Kilo ile satılan ürün için ağırlık (gram) girilmeli.",
          );
        }
        serverPrice = round2((serverPrice * grams) / 1000);
        if (listUnitPrice !== undefined) {
          listUnitPrice = round2((listUnitPrice * grams) / 1000);
        }
        notes = weightNote(grams, item.notes);
      }
      const weightField = weighed ? { weightGrams: item.weightGrams } : {};
      const taxRate = product?.taxRate ?? 10;

      // Calculate modifier total for this item
      let modifierTotal = 0;
      const itemModifiers = (item.modifiers || []).map((mod) => {
        const modifier = modifierMap.get(mod.modifierId);
        const priceAdjustment = Number(modifier?.priceAdjustment || 0);
        modifierTotal += priceAdjustment * mod.quantity;
        return {
          modifierId: mod.modifierId,
          quantity: mod.quantity,
          priceAdjustment,
        };
      });

      if (item.complimentary) {
        return {
          productId: item.productId,
          quantity: item.quantity,
          unitPrice: 0,
          subtotal: 0,
          modifierTotal: 0,
          taxRate,
          taxAmount: 0,
          notes,
          ...weightField,
          ...(item.held ? { held: true } : {}),
          ...(item.course ? { course: item.course } : {}),
          listUnitPrice: Math.round((serverPrice + modifierTotal) * 100) / 100,
          isComplimentary: true,
          modifiers:
            itemModifiers.length > 0
              ? {
                  create: itemModifiers.map((m) => ({
                    ...m,
                    priceAdjustment: 0,
                  })),
                }
              : undefined,
        };
      }

      const subtotal = item.quantity * (serverPrice + modifierTotal);
      totalAmount += subtotal;

      // Calculate tax for this line item (prices are KDV-inclusive)
      let itemTaxAmount = 0;
      if (taxCalculationService) {
        const tax = taxCalculationService.extractTax(subtotal, taxRate);
        itemTaxAmount = tax.taxAmount;
        totalTaxAmount += itemTaxAmount;
      }

      return {
        productId: item.productId,
        quantity: item.quantity,
        unitPrice: serverPrice,
        subtotal,
        modifierTotal,
        taxRate,
        taxAmount: itemTaxAmount,
        notes,
        ...weightField,
        ...(item.held ? { held: true } : {}),
        ...(item.course ? { course: item.course } : {}),
        listUnitPrice,
        modifiers:
          itemModifiers.length > 0 ? { create: itemModifiers } : undefined,
      };
    });

    return { orderItems, totalAmount, totalTaxAmount };
  }
}
