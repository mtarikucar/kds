import { BadRequestException, Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { CatalogService } from "../catalog/catalog.service";
import { AddOnCatalogService } from "../marketplace/addon-catalog.service";
import {
  LicensingContext,
  LicensingService,
  currentIntervalOf,
} from "../licensing/licensing.service";
import { BillingInterval, normalizeInterval } from "../licensing/anniversary";
import { effectiveMonthlyPriceCents } from "../licensing/monthly-price";
import {
  applyCoupon,
  applyRenewalCoupon,
  CouponUsage,
  normalizeCouponCode,
} from "./coupons";
import {
  Cart,
  CartItemService,
  CartQuote,
  PricedLine,
  Print3dLineSnapshot,
  QuoteWarning,
} from "./checkout.types";
import {
  PRINT3D_BASE_SKU,
  PRINT3D_ITEM_SKU,
  PRINT3D_MAX_ITEMS,
  PRINT3D_MIN_ITEMS,
  PRINT3D_SERVICE_TYPE,
} from "../print3d/print3d.const";

/**
 * Pure-ish pricing engine. Given a Cart, returns line-by-line pricing plus a
 * total. NO database writes — quote is the gateway to checkout, where the
 * actual orders land in a single transaction.
 *
 * v3.3.0 — annual lines are DAY-PRORATED to the tenant's licence anniversary,
 * which makes pricing tenant-scoped (hence the `tenantId` parameter) and
 * time-dependent (hence `opts.now`).
 *
 * `opts.now` is not a convenience for tests. CheckoutService re-quotes the
 * cart at settlement and refuses to provision when the total diverges by more
 * than one kuruş. Proration depends on "how many days are left", so an intent
 * created at 23:58 and settled at 00:03 would re-quote a day cheaper: the card
 * is charged and nothing is provisioned. Settlement therefore passes
 * `CheckoutIntent.pricedAt` back in, and the tolerance keeps doing its real
 * job — catching catalog price edits between intent and settlement.
 *
 * Tax is simplified: a single VAT rate per tenant currency (TR KDV defaults
 * to 20%). Real-world calculation will plug into the existing `accounting`
 * service in Phase 6+ once payment abstraction lets us share the same code
 * path between subscription and hardware invoices.
 *
 * Shipping is computed on the heaviest hardware-shipping profile in the cart;
 * if none, shipping is free. This deliberately under-models the carrier
 * matrix for MVP — the real number comes in once Phase 10 carrier adapters
 * land.
 */
const TR_KDV_RATE = 0.2;
// Legacy hardcoded service codes — kept ONLY as a fallback for spec
// stability. Production service catalog lives in HardwareProduct
// (category: 'service') since v2.8.87. Adding a new service means
// upserting a HardwareProduct row, not extending this map.
const LEGACY_SERVICE_PRICES_CENTS: Record<
  string,
  { name: string; priceCents: number }
> = {
  onsite_install_kds: { name: "On-site KDS installation", priceCents: 250000 },
  training_4h: { name: "4-hour staff training", priceCents: 150000 },
};

@Injectable()
export class QuoteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly addons: AddOnCatalogService,
    private readonly licensing: LicensingService,
  ) {}

  async quote(
    cart: Cart,
    tenantId: string,
    opts: {
      now?: Date;
      /**
       * Settlement re-quote of a cart the buyer already paid for: coupon
       * redemption limits are not re-checked, so the re-quote reproduces the
       * charged amount (see applyCoupon).
       */
      settling?: boolean;
      /**
       * A renewal cart the server built (RenewalCycleService). Its interval
       * is the cycle's, never checked against the tenant's current one —
       * a switched interval takes effect exactly there.
       */
      renewal?: boolean;
    } = {},
  ): Promise<CartQuote> {
    if (!cart || !Array.isArray(cart.items) || cart.items.length === 0) {
      throw new BadRequestException("Cart is empty");
    }

    const lines: PricedLine[] = [];
    const warnings: QuoteWarning[] = [];
    let currency = "TRY";

    // FROZEN pricing instant. Settlement passes CheckoutIntent.pricedAt back
    // in so the re-quote is deterministic; see the class doc.
    const now = opts.now ?? new Date();
    // Loaded once for the whole cart — the opening cart contains the licence
    // that DEFINES the anniversary, so every line must be priced against one
    // resolved anchor.
    const licensing = await this.licensing.loadContext(tenantId, now);
    const interval = this.resolveInterval(cart, licensing, opts);

    // v3.7.0 — 3D baskı seçimi TEK SEFERDE, satırlar fiyatlanmadan ÖNCE
    // çözülür: adet sunucu-otoriterdir ve çapraz-kiracı id burada durdurulur.
    const print3d = await this.resolvePrint3dSelection(cart, tenantId);

    for (const item of cart.items) {
      const qty = Math.max(1, "qty" in item && item.qty ? item.qty : 1);
      if (item.type === "addon") {
        const addOn = await this.addons.findByCodeOrThrow(item.code);
        if (addOn.status !== "published") {
          warnings.push({ code: "addon_not_purchasable", ref: addOn.code });
          continue;
        }
        currency = addOn.currency;

        if (addOn.billing === "annual") {
          // Day-prorated to the tenant's anniversary so the whole account
          // renews on ONE date with ONE itemized invoice. A monthly cart
          // prices the same product at its monthly price, prorated to the
          // next MONTHLY anniversary of the same anchor.
          const cyclePrice =
            interval === "monthly"
              ? (effectiveMonthlyPriceCents(addOn) ?? addOn.priceCents)
              : addOn.priceCents;
          const p = this.licensing.price(licensing, cyclePrice, {
            quantity: qty,
            interval,
          });
          lines.push({
            type: "addon",
            code: addOn.code,
            name: addOn.name,
            qty,
            unitCents: p.unitCents,
            subtotalCents: p.subtotalCents,
            cadence: interval === "monthly" ? "monthly" : "yearly",
            meta: {
              addOnId: addOn.id,
              kind: addOn.kind,
              branchId: "branchId" in item ? item.branchId : undefined,
              annualPriceCents: addOn.priceCents,
              billingInterval: interval,
              cyclePriceCents: cyclePrice,
              prorationMode: p.mode,
              proratedDays: p.billedDays,
              cycleDays: p.cycleDays,
              periodStart: p.periodStart.toISOString(),
              periodEnd: p.periodEnd.toISOString(),
              requiresLicense: addOn.requiresLicense,
              deps: addOn.deps,
            },
          });
        } else if (addOn.billing !== "oneTime") {
          // Fail-closed on anything that is neither annual nor oneTime.
          //
          // This branch used to be a bare `else`, which meant a row carrying a
          // legacy cadence — the pre-à-la-carte catalog wrote billing='MONTHLY'
          // — was priced as a flat one-time charge with no period at all. A
          // ₺49,99/month product became ₺49,99 once, granting its feature
          // permanently, while the annual product covering the same feature
          // cost ₺990/year. Only `oneTime` may be sold as a flat price; a
          // cadence the pricer does not understand is not purchasable.
          warnings.push({ code: "addon_not_purchasable", ref: addOn.code });
          continue;
        } else {
          // oneTime — credit packs and services. Flat price, no period.
          lines.push({
            type: "addon",
            code: addOn.code,
            name: addOn.name,
            qty,
            unitCents: addOn.priceCents,
            subtotalCents: addOn.priceCents * qty,
            cadence: "oneTime",
            meta: {
              addOnId: addOn.id,
              kind: addOn.kind,
              branchId: "branchId" in item ? item.branchId : undefined,
              requiresLicense: addOn.requiresLicense,
              deps: addOn.deps,
              ...(addOn.creditKind
                ? {
                    creditKind: addOn.creditKind,
                    creditUnits: (addOn.creditUnits ?? 0) * qty,
                  }
                : {}),
            },
          });
        }
      } else if (item.type === "hardware") {
        const product = await this.catalog.findBySkuOrThrow(item.sku);
        if (product.status !== "published") {
          warnings.push({ code: "hardware_not_purchasable", ref: product.sku });
          continue;
        }
        // Regulatory tier guard (TR law) — the authoritative gate. Only
        // DIRECT_SALE products may be priced/paid. QUOTE_ONLY (yazarkasa /
        // YN ÖKC), PARTNER_REDIRECT (bank POS) and RECOMMENDED_ONLY
        // (uncertified scale) are dropped from the quote even if a tampered
        // client managed to add them — they never reach intent/payment/
        // provision. Mirrors the existing unpublished-product behavior above.
        //
        // v3.0.1 round-4 audit fix — fail-closed: explicit `!== "DIRECT_SALE"`
        // without the truthiness short-circuit. Pre-fix `product.saleMode &&
        // product.saleMode !== "DIRECT_SALE"` let a null/empty saleMode fall
        // through as buyable. The schema defaults the column to "DIRECT_SALE"
        // and the seed sets it on every row, but a manually-inserted row,
        // a partial backfill, or a future DB shape change could silently
        // re-open the gap. Treat absent as not-direct = NOT buyable.
        if (product.saleMode !== "DIRECT_SALE") {
          warnings.push({
            code: "hardware_not_directly_purchasable",
            ref: product.sku,
          });
          continue;
        }
        currency = product.currency;
        const acquisition = item.acquisition ?? "sell";
        if (acquisition === "rent" && !product.rentalMonthlyCents) {
          throw new BadRequestException(
            `SKU ${product.sku} is not available for rental`,
          );
        }
        const unitCents =
          acquisition === "rent"
            ? product.rentalMonthlyCents!
            : product.priceCents;
        // Task 4 — soft, display-only warning when the requested qty
        // exceeds real inventory. Deliberately does NOT drop the line
        // (the buyer should still see the price/total) and is NOT the
        // enforcement gate — CheckoutIntentService.createIntent is what
        // actually blocks payment (HARDWARE_OUT_OF_STOCK). Checked for
        // both 'sell' and 'rent': confirmAndProvision calls
        // CatalogService.allocate() for every hardware line regardless of
        // acquisition (a rented unit still comes out of the same physical
        // stock pool), so rentals are stock-gated too.
        const stock = await this.catalog.getAvailableStock(product.id);
        if (stock < qty) {
          warnings.push({ code: "hardware_out_of_stock", ref: product.sku });
        }
        lines.push({
          type: "hardware",
          code: product.sku,
          name: product.name,
          qty,
          unitCents,
          subtotalCents: unitCents * qty,
          cadence: acquisition === "rent" ? "monthly" : "oneTime",
          meta: {
            productId: product.id,
            acquisition,
            warrantyMonths: product.warrantyMonths,
          },
        });
      } else if (item.type === "service") {
        // v2.8.87: services live in HardwareProduct (category: 'service').
        // The cart-line `code` IS the SKU. Look up the catalog row first;
        // fall back to the 2 legacy in-memory codes only if the row isn't
        // present (keeps spec stability for fixtures that don't seed the
        // service catalog).
        let resolved: {
          name: string;
          priceCents: number;
          currency: string;
          serviceMeta?: any;
          // v3.0.1 round-4 — surface the regulatory tier on the priced
          // line. The post-quote consumer (CheckoutService.confirm,
          // InstallationRequest.create) wants to see why a service was
          // priced and the analytics layer separates DIRECT_SALE installs
          // from legacy (no-saleMode) ones.
          saleMode?: string;
        } | null = null;
        try {
          const product = await this.catalog.findBySkuOrThrow(item.code);
          if (
            product.category !== "service" ||
            product.status !== "published"
          ) {
            warnings.push({ code: "service_not_purchasable", ref: item.code });
            continue;
          }
          // Regulatory tier guard (TR law) — same fail-closed gate as the
          // hardware branch. A service row (e.g. a fiscal yazarkasa-install /
          // GİB-activation offering) can carry any saleMode, so a non-
          // DIRECT_SALE service must be dropped here too — otherwise it would
          // be priced/paid/provisioned (incl. an InstallationRequest),
          // bypassing the QUOTE_ONLY control. Legacy in-memory service codes
          // (catch block below) have no row and stay DIRECT_SALE.
          if (product.saleMode !== "DIRECT_SALE") {
            warnings.push({
              code: "service_not_directly_purchasable",
              ref: item.code,
            });
            continue;
          }
          resolved = {
            name: product.name,
            priceCents: product.priceCents,
            currency: product.currency,
            serviceMeta: product.serviceMeta,
            // Forward the resolved tier onto the line so the post-quote
            // audit trail (and the CheckoutService's intent-create step)
            // can see why this service was priced — the regulatory gate
            // already passed but the original tier value is useful for
            // analytics and the dealer-quote sub-flow.
            saleMode: product.saleMode,
          };
        } catch {
          const legacy = LEGACY_SERVICE_PRICES_CENTS[item.code];
          if (legacy) {
            resolved = {
              name: legacy.name,
              priceCents: legacy.priceCents,
              currency: "TRY",
              serviceMeta: undefined,
              // Legacy hardcoded codes are direct-sale by construction;
              // they predate the saleMode column.
              saleMode: "DIRECT_SALE",
            };
          }
        }
        if (!resolved) {
          warnings.push({ code: "unknown_service", ref: item.code });
          continue;
        }
        currency = resolved.currency;
        // Adet SUNUCU-OTORİTER. print3d_item için istemcinin qty'si YOK
        // SAYILIR ve seçilen ürün sayısından türetilir; print3d_base her
        // zaman 1'dir. İstemci qty'sine güvenmek 50 figürü ₺50'ye satar.
        const isPrint3d =
          (resolved.serviceMeta as { serviceType?: string } | null | undefined)
            ?.serviceType === PRINT3D_SERVICE_TYPE;
        const effectiveQty = !isPrint3d
          ? qty
          : item.code === PRINT3D_ITEM_SKU
            ? (print3d?.productIds.length ?? 0)
            : 1;
        lines.push({
          type: "service",
          code: item.code,
          name: resolved.name,
          qty: effectiveQty,
          unitCents: resolved.priceCents,
          subtotalCents: resolved.priceCents * effectiveQty,
          cadence: "oneTime",
          meta: {
            branchId: item.branchId,
            // Forward service-order context from the cart line so
            // CheckoutService can read serviceType (for install-trigger)
            // and preferredDates/notes (for InstallationRequest) without
            // re-fetching the product row.
            serviceMeta: resolved.serviceMeta,
            saleMode: resolved.saleMode,
            preferredDates: item.preferredDates,
            notes: item.notes,
            ...(isPrint3d && item.code === PRINT3D_ITEM_SKU
              ? {
                  print3dProductIds: print3d!.productIds,
                  print3dSnapshots: print3d!.snapshots,
                }
              : {}),
          },
        });
      }
    }

    // print3d taban/kalem AYRILAMAZ. Bu kontrol döngüden SONRA, ÜRETİLMİŞ
    // SATIRLAR üzerinde çalışır; böylece hem "istemci satırı göndermedi" hem
    // de "satır bir katalog uyarısıyla düşürüldü" (service_not_purchasable /
    // service_not_directly_purchasable / unknown_service) durumlarını yakalar.
    // Düşürülen taban satırı = alıcı ürün başına ₺50 ödeyip hizmeti almıyor;
    // düşürülen kalem satırı = ürünsüz ₺1.500.
    //
    // `some` DEĞİL, SAYIM: sepette tekillik kısıtı yok. baseCount > 1 iki kez
    // ₺1.500 tahsil eder. (Çift KALEM satırını resolvePrint3dSelection daha
    // döngüden önce PRINT3D_DUPLICATE_LINE ile keser; taban satırının
    // productIds'i olmadığı için çözücüye hiç uğramaz — iki kapı birbirinin
    // yedeği değil, tamamlayıcısıdır.)
    const print3dBaseCount = lines.filter(
      (l) => l.code === PRINT3D_BASE_SKU,
    ).length;
    const print3dItemCount = lines.filter(
      (l) => l.code === PRINT3D_ITEM_SKU,
    ).length;
    if (print3dBaseCount !== print3dItemCount || print3dBaseCount > 1) {
      throw new BadRequestException({
        code: "PRINT3D_INCOMPLETE_CART",
        message: "3D baskı siparişi eksik; lütfen sihirbazı yeniden başlatın.",
      });
    }

    const couponCode = normalizeCouponCode(cart.couponCode);
    let couponApplied = false;
    const couponRenewal = cart.couponRenewal === true;
    const hasRecurring = lines.some(
      (l) => l.type === "addon" && l.meta?.billingInterval !== undefined,
    );
    if (couponCode && interval === "monthly" && hasRecurring) {
      // KURUCU is a YEARLY bundle price (and its second-year renewal price
      // is yearly too). A monthly cart is priced at list and told why.
      warnings.push({ code: "coupon_yearly_only", ref: couponCode });
    } else if (couponCode) {
      let warning: QuoteWarning | null;
      if (couponRenewal) {
        warning = applyRenewalCoupon(couponCode, lines);
      } else {
        const usage = opts.settling
          ? null
          : await this.couponUsage(couponCode, tenantId);
        warning = applyCoupon(couponCode, lines, now, usage);
      }
      if (warning) warnings.push(warning);
      else couponApplied = true;
    }

    // Line prices are KDV-INCLUSIVE (gross) — see billing/kdv.helper. The tax is
    // already INSIDE the line prices, so derive it OUT for the invoice
    // breakdown; never add it on top. Adding 20% on top here 20%-overcharged
    // every checkout/PayTR purchase versus the displayed price AND versus the
    // havale rail (which charges the stored price as gross).
    const grossLines = lines.reduce((acc, l) => acc + l.subtotalCents, 0);
    // Deliberate, not a per-jurisdiction-VAT gap: this quotes HummyTummy's
    // OWN sale to the restaurant (licence/add-on/hardware — see the
    // CatalogService/AddOnCatalogService/LicensingService imports above),
    // never the restaurant's sale to its diners. HummyTummy is a Turkish
    // company; TR_KDV_RATE applies to TRY invoices, and a non-TRY
    // (cross-border) sale is zero-rated for Turkish VAT — it is NOT the
    // buyer's own country's VAT/QQS, which HummyTummy is not registered to
    // collect or remit. Mirrors billing.service.ts's isTurkish branch;
    // pinned by BillingService's "does NOT charge the customer country's
    // VAT" test. The restaurant→diner tax rate DOES vary by country — see
    // country-tax-rate.validator.ts — this one does not.
    const taxRate = currency === "TRY" ? TR_KDV_RATE : 0;
    const netCents =
      taxRate > 0 ? Math.round(grossLines / (1 + taxRate)) : grossLines;
    const taxCents = grossLines - netCents; // KDV embedded in the gross lines
    // Shipping placeholder — Phase 10 swaps this for a carrier quote.
    const hasHardware = lines.some((l) => l.type === "hardware");
    const shippingCents = hasHardware ? 5000 : 0;

    return {
      lines,
      currency,
      // subtotal is NET so the invoice adds up: net + tax + shipping == gross +
      // shipping == the amount actually charged. Line prices stay gross.
      subtotalCents: netCents,
      taxCents,
      shippingCents,
      totalCents: grossLines + shippingCents,
      warnings,
      isPureRecurring: lines.every((l) => l.type === "addon"),
      ...(couponApplied ? { couponCode } : {}),
      ...(couponApplied && couponRenewal ? { couponRenewal: true } : {}),
      renewalCents: this.nextRenewalCents(
        lines,
        couponApplied && !couponRenewal ? couponCode : null,
      ),
      billingInterval: interval,
    };
  }

  /**
   * The interval this cart's annual products are priced in.
   *
   * Interval is TENANT-WIDE: a tenant with a live licence buys mid-period
   * items in the interval of the period that is running (the profile's
   * billingInterval — a switch requested in the panel only applies at the
   * next renewal), and a cart that names the other interval is refused
   * rather than silently re-priced. A tenant without a live licence starts
   * fresh and picks. Renewal carts carry their cycle's interval; settlement
   * re-quotes reproduce the interval the buyer was charged in.
   */
  private resolveInterval(
    cart: Cart,
    licensing: LicensingContext,
    opts: { settling?: boolean; renewal?: boolean },
  ): BillingInterval {
    const requested = cart.billingInterval
      ? normalizeInterval(cart.billingInterval)
      : undefined;
    if (opts.renewal || cart.renewalCycleId) return requested ?? "annual";
    if (opts.settling) {
      // Intents persist the resolved interval on the cart; this fallback
      // only serves intents created before monthly billing existed.
      return (
        requested ??
        (licensing.hasLicense ? currentIntervalOf(licensing) : "annual")
      );
    }
    if (!licensing.hasLicense) return requested ?? "annual";
    const current = currentIntervalOf(licensing);
    if (requested && requested !== current) {
      throw new BadRequestException({
        code: "BILLING_INTERVAL_MISMATCH",
        message:
          current === "monthly"
            ? "Hesabınız aylık ödemede. Yıllık ödemeye Lisans sayfasındaki Otomatik yenileme bölümünden geçebilirsiniz; geçiş bir sonraki yenilemede uygulanır."
            : "Hesabınız yıllık ödemede. Aylık ödemeye Lisans sayfasındaki Otomatik yenileme bölümünden geçebilirsiniz; geçiş bir sonraki yenilemede uygulanır.",
        currentInterval: current,
      });
    }
    return current;
  }

  /**
   * What the annual lines cost at the next anniversary: each at its full-year
   * list price, with the founder bundle at its renewal price when the coupon
   * was just applied to this purchase. A renewal cart's own next renewal is
   * at list again.
   */
  private nextRenewalCents(lines: PricedLine[], coupon: string | null) {
    const annual: PricedLine[] = lines
      .filter(
        (l) =>
          l.type === "addon" &&
          (l.cadence === "yearly" || l.meta?.billingInterval === "monthly"),
      )
      .map((l) => {
        const full =
          (l.meta?.cyclePriceCents ?? l.meta?.annualPriceCents ?? l.unitCents) *
          l.qty;
        return {
          ...l,
          unitCents: full,
          subtotalCents: full,
          meta: { annualPriceCents: l.meta?.annualPriceCents },
        };
      });
    if (coupon) applyRenewalCoupon(coupon, annual);
    return annual.reduce((a, l) => a + l.subtotalCents, 0);
  }

  /** Paid checkouts that used `code`, split into this tenant vs the rest. */
  private async couponUsage(
    code: string,
    tenantId: string,
  ): Promise<CouponUsage> {
    const rows = await this.prisma.$queryRaw<
      { tenantId: string }[]
    >`SELECT DISTINCT "tenantId" FROM checkout_intents
      WHERE status IN ('succeeded', 'provisioned')
        AND upper(btrim("cartJson"->>'couponCode')) = ${code}`;
    return {
      redeemedByOthers: rows.filter((r) => r.tenantId !== tenantId).length,
      redeemedByTenant: rows.some((r) => r.tenantId === tenantId),
    };
  }

  /**
   * 3D baskı seçimini TEK SEFERDE çözer: adet sunucu-otoriterdir ve ürünlerin
   * kiracıya ait olduğu satır fiyatlanmadan ÖNCE doğrulanır.
   *
   * Sepette bir print3d_item satırı yoksa null döner — eşleşme kontrolü
   * döngüden sonra ayrıca çalışır.
   */
  private async resolvePrint3dSelection(
    cart: Cart,
    tenantId: string,
  ): Promise<{
    productIds: string[];
    snapshots: Print3dLineSnapshot[];
  } | null> {
    // TAM SAYIM, `find` DEĞİL. CartDto.items yalnızca ArrayMinSize(1)/
    // ArrayMaxSize(50) taşır — TEKİLLİK KISITI YOK. `find` kullanılsaydı iki
    // print3d_item satırı gönderen bir istemci İKİSİNİ de ilk satırın
    // productIds.length'iyle fiyatlatır, provizyon ise YALNIZ BİRİNİ basardı:
    // alıcı 2N figür öder, N alır.
    const itemLines = cart.items.filter(
      (i) => i.type === "service" && i.code === PRINT3D_ITEM_SKU,
    ) as CartItemService[];
    if (itemLines.length === 0) return null;
    if (itemLines.length > 1) {
      throw new BadRequestException({
        code: "PRINT3D_DUPLICATE_LINE",
        message: "3D baskı siparişi eksik; lütfen sihirbazı yeniden başlatın.",
      });
    }
    const itemLine = itemLines[0];

    // Tekilleştirme BURADA yapılır. @@unique([jobId, productId]) yalnızca
    // ikincil bir kemerdir: productId nullable + SetNull ve Postgres UNIQUE
    // indeksinde NULL'lar ayrı sayılır, yani snapshot'ı alınmış ürünler
    // silindiğinde indeks hiçbir şey zorlamaz. Belde tutan bu Set'tir.
    const ids = [...new Set(itemLine.productIds ?? [])];
    if (ids.length < PRINT3D_MIN_ITEMS) {
      throw new BadRequestException({
        code: "PRINT3D_NO_PRODUCTS",
        message: "En az bir menü ürünü seçmelisiniz.",
      });
    }
    if (ids.length > PRINT3D_MAX_ITEMS) {
      throw new BadRequestException({
        code: "PRINT3D_TOO_MANY_PRODUCTS",
        message: `En fazla ${PRINT3D_MAX_ITEMS} ürün seçebilirsiniz.`,
      });
    }

    const rows = await this.prisma.product.findMany({
      where: { id: { in: ids }, tenantId },
      select: {
        id: true,
        name: true,
        image: true,
        model3dUrl: true,
        productImages: {
          select: { image: { select: { url: true } } },
          orderBy: { order: "asc" },
          take: 1,
        },
      },
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    const missing = ids.filter((id) => !byId.has(id));

    if (missing.length > 0) {
      // "Eksik" iki farklı olgu olabilir ve MUAMELELERİ ZITTIR:
      //   a) satır BAŞKA bir kiracıya ait -> güvenlik ihlali, HER ZAMAN reddet;
      //   b) satır hiç yok (silinmiş)     -> yerleşim anındaki yeniden
      //      fiyatlama sırasında olabilir. Burada FIRLATMAK "kart çekildi,
      //      hiçbir şey sağlanmadı" demektir; fiyat zaten ids.length'ten
      //      türediği için tutar DEĞİŞMEZ. Kaydı bozulmuş snapshot'la sürdür.
      const foreign = await this.prisma.product.findMany({
        where: { id: { in: missing } },
        select: { id: true },
      });
      if (foreign.length > 0) {
        throw new BadRequestException({
          code: "PRINT3D_FOREIGN_PRODUCT",
          message: "Seçilen ürünlerden biri bu restorana ait değil.",
        });
      }
    }

    return {
      productIds: ids,
      snapshots: ids.map((id, i) => {
        const r = byId.get(id);
        return {
          productId: r ? r.id : null,
          name: r?.name ?? "Silinmiş ürün",
          imageUrl: r?.productImages?.[0]?.image?.url ?? r?.image ?? null,
          model3dUrl: r?.model3dUrl ?? null,
          position: i,
        };
      }),
    };
  }
}
