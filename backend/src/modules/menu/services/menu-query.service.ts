import { isValidCoordinates } from "../../../common/utils/geolocation.util";
import { Injectable, NotFoundException, Optional } from "@nestjs/common";
import { PriceRulesService } from "../../price-rules/price-rules.service";
import { applyPriceRules } from "../../price-rules/price-rules";
import { PrismaService } from "../../../prisma/prisma.service";
import { hasActiveMerchantGateway } from "../../merchant-gateway/merchant-gateway.constants";
import { PosSettingsService } from "../../pos-settings/pos-settings.service";
import {
  resolveEffectivePrice,
  isCampaignActive,
} from "../../orders/services/combo-pricing";
import { MenuCacheService } from "./menu-cache.service";

/**
 * Public-menu query, extracted VERBATIM from QrMenuController.getPublicMenu so
 * the @Public QR menu and the partner /display surface share one source of
 * truth. Menu content is tenant-level (no per-branch availability columns), so
 * the only filter besides tenant is the optional tableId for table-specific
 * QR codes.
 *
 * Caching: the tenant-level payload (tenant info + QR settings + the deep
 * category→product→modifier tree + POS flags) is identical across every table
 * and re-read on every scan — the hottest anonymous query. It is cached in
 * Redis (MenuCacheService, short TTL, degrade-only). The per-request table
 * lookup is table-specific and stays uncached, merged on top of the cached base.
 */
@Injectable()
export class MenuQueryService {
  constructor(
    private prisma: PrismaService,
    private posSettingsService: PosSettingsService,
    private menuCache: MenuCacheService,
    @Optional() private readonly priceRules?: PriceRulesService,
  ) {}

  /**
   * Branch price + happy hour on top of the (cached, tenant-level) menu.
   * Done per request because happy hours depend on the clock and branch
   * prices on the table's branch; the cache itself stays rule-free.
   */
  private async withPriceRules(
    tenantId: string,
    branchId: string | null,
    menu: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    if (!this.priceRules) return menu;
    const ctx = await this.priceRules.context(tenantId, branchId);
    if (ctx.branchPrices.size === 0 && ctx.happyHours.length === 0) return menu;
    const now = new Date();
    const categories = (menu.categories as any[]) ?? [];
    return {
      ...menu,
      categories: categories.map((c) => ({
        ...c,
        products: (c.products ?? []).map((p: any) => {
          const list = p.listPrice ?? p.price;
          const ruled = applyPriceRules(
            {
              id: p.id,
              categoryId: c.id,
              price: list,
              campaignPrice: p.campaignActive ? p.price : null,
              campaignLabel: p.campaignLabel ?? null,
            },
            ctx,
            now,
          );
          const active = isCampaignActive(ruled, now);
          return {
            ...p,
            price: resolveEffectivePrice(ruled, now),
            listPrice: active ? Number(ruled.price) : undefined,
            campaignActive: active,
            campaignLabel: active ? ruled.campaignLabel : undefined,
          };
        }),
      })),
    };
  }

  async getPublicMenu(tenantId: string, opts?: { tableId?: string }) {
    const tableId = opts?.tableId;

    // Table info is table-specific (cannot be shared across a tenant's QR
    // codes), a single cheap indexed lookup, so it stays per-request and
    // uncached. Merged onto the cached tenant-level base below.
    let table = null;
    if (tableId) {
      table = await this.prisma.table.findFirst({
        where: { id: tableId, tenantId },
      });
    }
    const tablePayload = table ? { id: table.id, number: table.number } : null;
    const branchId =
      (table as { branchId?: string | null } | null)?.branchId ?? null;

    // Serve the cached tenant-level menu when present; only the table changes
    // per request, so one cache entry serves every table + the no-table scan.
    const cached =
      await this.menuCache.getMenu<Record<string, unknown>>(tenantId);
    if (cached) {
      return {
        ...(await this.withPriceRules(tenantId, branchId, cached)),
        table: tablePayload,
      };
    }

    const base = await this.buildTenantMenu(tenantId);
    // Best-effort populate — a cache write must never fail the request.
    await this.menuCache.setMenu(tenantId, base);
    return {
      ...(await this.withPriceRules(tenantId, branchId, base)),
      table: tablePayload,
    };
  }

  /**
   * Build the tenant-level menu payload (everything except the per-request
   * `table`). This is the cacheable unit; getPublicMenu adds `table` on top.
   */
  private async buildTenantMenu(tenantId: string) {
    const tenant = await this.prisma.tenant.findFirst({
      where: { id: tenantId, status: "ACTIVE" },
      select: {
        id: true,
        name: true,
        // The public menu is the only money-rendering surface a customer
        // reaches without logging in, and it has no other source for these:
        // the frontend seeds its cart store from `tenant.currency` and falls
        // back to "TRY" when it is absent. Omitting the column made every
        // menu render in lira regardless of the tenant's country.
        currency: true,
        countryCode: true,
        wifiSsid: true,
        socialInstagram: true,
        socialFacebook: true,
        socialTwitter: true,
        socialTiktok: true,
        socialYoutube: true,
        socialWhatsapp: true,
        latitude: true,
        longitude: true,
      },
    });

    if (!tenant) {
      throw new NotFoundException("Restaurant not found");
    }

    // Read QR settings without side-effects. Creating a row on an anonymous
    // GET would let any caller trigger writes for a known tenantId and seed
    // default settings without admin intent. A null response uses defaults.
    // v3.0.1 — findFirst (compound-unique with branchId: null trips
    // Prisma client validation; see branch-scope.ts helper note).
    const settings = await this.prisma.qrMenuSettings.findFirst({
      where: { tenantId, branchId: null },
    });

    const categories = await this.prisma.category.findMany({
      where: {
        tenantId,
        isActive: true,
      },
      include: {
        products: {
          where: {
            isAvailable: true,
          },
          select: {
            id: true,
            name: true,
            description: true,
            ingredients: true,
            allergens: true,
            allergensReviewed: true,
            containsAlcohol: true,
            containsPork: true,
            calories: true,
            dietaryTags: true,
            translations: true,
            price: true,
            image: true,
            categoryId: true,
            displayOrder: true,
            taxRate: true,
            // Campaign + combo (menu combo feature)
            productType: true,
            soldByWeight: true,
            campaignPrice: true,
            campaignLabel: true,
            campaignStartAt: true,
            campaignEndAt: true,
            comboGroups: {
              orderBy: { displayOrder: "asc" },
              select: {
                id: true,
                name: true,
                displayName: true,
                minSelect: true,
                maxSelect: true,
                displayOrder: true,
                items: {
                  orderBy: { displayOrder: "asc" },
                  select: {
                    id: true,
                    componentProductId: true,
                    quantity: true,
                    priceDelta: true,
                    isDefault: true,
                    displayOrder: true,
                    componentProduct: {
                      select: {
                        id: true,
                        name: true,
                        image: true,
                        isAvailable: true,
                      },
                    },
                  },
                },
              },
            },
            model3dUrl: true,
            model3dUsdzUrl: true,
            model3dStatus: true,
            videoUrl: true,
            productImages: {
              select: {
                order: true,
                image: {
                  select: {
                    id: true,
                    url: true,
                    filename: true,
                  },
                },
              },
              orderBy: { order: "asc" },
            },
            modifierGroups: {
              where: {
                group: {
                  isActive: true,
                },
              },
              select: {
                displayOrder: true,
                group: {
                  select: {
                    id: true,
                    name: true,
                    displayName: true,
                    description: true,
                    selectionType: true,
                    minSelections: true,
                    maxSelections: true,
                    isRequired: true,
                    modifiers: {
                      where: {
                        isAvailable: true,
                      },
                      select: {
                        id: true,
                        name: true,
                        displayName: true,
                        description: true,
                        priceAdjustment: true,
                        displayOrder: true,
                      },
                      orderBy: { displayOrder: "asc" },
                    },
                  },
                },
              },
              orderBy: { displayOrder: "asc" },
            },
          },
          // Honour the operator's manual ordering first (was name-only, so the
          // Menü Düzeni drag-order never showed on the QR menu), name as tiebreak.
          orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
        },
      },
      orderBy: { displayOrder: "asc" },
    });

    // Transform categories to include images array instead of productImages
    // Also convert Prisma Decimal to number for JSON serialization
    const now = new Date();
    const transformedCategories = categories.map((category) => ({
      ...category,
      products: category.products.map((product) => {
        // Single source of truth: the price shown is the price charged.
        const effectivePrice = resolveEffectivePrice(product as any, now);
        const campaignActive = isCampaignActive(product as any, now);
        return {
          id: product.id,
          name: product.name,
          description: product.description,
          ingredients: product.ingredients,
          allergens: product.allergens ?? [],
          allergensReviewed: !!product.allergensReviewed,
          containsAlcohol: !!product.containsAlcohol,
          containsPork: !!product.containsPork,
          calories: product.calories ?? null,
          dietaryTags: product.dietaryTags ?? [],
          // Name/description in other menu languages (null = none).
          translations: product.translations ?? null,
          // `price` is the CHARGED (effective) price so shown == charged; the
          // pre-discount catalog price is exposed as `listPrice` for strikethrough.
          price: effectivePrice,
          listPrice: campaignActive ? Number(product.price) : undefined,
          campaignActive,
          campaignLabel: campaignActive ? product.campaignLabel : undefined,
          productType: product.productType,
          soldByWeight: product.soldByWeight,
          // Combo slots for the client's selection modal (Phase 3). Only present
          // on COMBO products; STANDARD carries an empty array.
          comboGroups: (product.comboGroups ?? []).map((g) => ({
            id: g.id,
            name: g.name,
            displayName: g.displayName,
            minSelect: g.minSelect,
            maxSelect: g.maxSelect,
            items: g.items
              .filter((it) => it.componentProduct.isAvailable !== false)
              .map((it) => ({
                id: it.id,
                componentProductId: it.componentProductId,
                name: it.componentProduct.name,
                image: it.componentProduct.image,
                quantity: it.quantity,
                priceDelta: Number(it.priceDelta),
                isDefault: it.isDefault,
              })),
          })),
          image: product.image,
          categoryId: product.categoryId,
          // Only surface a 3D model to customers once it is READY (a PENDING or
          // FAILED model must not render an AR button in the QR menu).
          model3dUrl:
            product.model3dStatus === "READY" ? product.model3dUrl : null,
          model3dUsdzUrl:
            product.model3dStatus === "READY" ? product.model3dUsdzUrl : null,
          // The ingredients video (videoUrl is only set once the fal task is READY).
          videoUrl: product.videoUrl ?? null,
          images: product.productImages.map((pi) => ({
            id: pi.image.id,
            url: pi.image.url,
            filename: pi.image.filename,
            order: pi.order,
          })),
          modifierGroups: product.modifierGroups.map((pmg) => ({
            ...pmg.group,
            modifiers: pmg.group.modifiers.map((mod) => ({
              ...mod,
              priceAdjustment: Number(mod.priceAdjustment),
            })),
          })),
        };
      }),
    }));

    // Classification collections (kategoriden bağımsız) — "Kampanyalar",
    // "Menüler", "Yeni" etc. Returned as top-level strips referencing available
    // product ids; the client maps them back to products in `categories`.
    const availableProductIds = new Set(
      transformedCategories.flatMap((c) => c.products.map((p) => p.id)),
    );
    const collectionRows = await this.prisma.menuCollection.findMany({
      where: { tenantId, isActive: true },
      orderBy: { displayOrder: "asc" },
      select: {
        id: true,
        name: true,
        slug: true,
        products: {
          orderBy: { displayOrder: "asc" },
          select: { productId: true },
        },
      },
    });
    const collections = collectionRows
      .map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        productIds: c.products
          .map((p) => p.productId)
          .filter((id) => availableProductIds.has(id)),
      }))
      .filter((c) => c.productIds.length > 0);

    // Get POS settings to check if customer ordering is enabled
    const posSettings = await this.posSettingsService.findByTenant(tenantId);
    const hasCoords = isValidCoordinates(tenant.latitude, tenant.longitude);

    return {
      tenant: {
        id: tenant.id,
        name: tenant.name,
        currency: tenant.currency,
        countryCode: tenant.countryCode,
        wifi: tenant.wifiSsid
          ? {
              ssid: tenant.wifiSsid,
            }
          : null,
        socialMedia: {
          instagram: tenant.socialInstagram,
          facebook: tenant.socialFacebook,
          twitter: tenant.socialTwitter,
          tiktok: tenant.socialTiktok,
          youtube: tenant.socialYoutube,
          whatsapp: tenant.socialWhatsapp,
        },
      },
      settings: {
        primaryColor: settings?.primaryColor ?? "#14532D",
        secondaryColor: settings?.secondaryColor ?? "#1C1917",
        backgroundColor: settings?.backgroundColor ?? "#F6F6F4",
        fontFamily: settings?.fontFamily ?? "Inter",
        logoUrl: settings?.logoUrl ?? null,
        showRestaurantInfo: settings?.showRestaurantInfo ?? true,
        showPrices: settings?.showPrices ?? true,
        showDescription: settings?.showDescription ?? true,
        showImages: settings?.showImages ?? true,
        layoutStyle: settings?.layoutStyle ?? "LIST",
        itemsPerRow: settings?.itemsPerRow ?? 2,
      },
      enableCustomerOrdering: posSettings.enableCustomerOrdering,
      enableTablelessMode: posSettings.enableTablelessMode,
      // Dine-in orders are geofenced only when the restaurant's location is on
      // file. Said here so guests of the others are never asked for theirs.
      requiresLocation: hasCoords,
      // Kendi online paket siparişi + WhatsApp sipariş (public, no secrets).
      enableOnlineDelivery: !!posSettings.enableOnlineDelivery,
      onlineDeliveryMinOrder: Number(posSettings.onlineDeliveryMinOrder ?? 0),
      onlineDeliveryNote: posSettings.onlineDeliveryNote ?? null,
      whatsappOrderNumber: posSettings.whatsappOrderNumber ?? null,
      enableOnlinePickup: !!posSettings.enableOnlinePickup,
      onlineDeliveryFee: Number(posSettings.onlineDeliveryFee ?? 0),
      onlineDeliveryFreeOver: Number(posSettings.onlineDeliveryFreeOver ?? 0),
      // The zone only applies when the restaurant's location is on file (the
      // same rule the order endpoint enforces), so only then is it public.
      onlineDeliveryRadiusKm: hasCoords
        ? Number(posSettings.onlineDeliveryRadiusKm ?? 0)
        : 0,
      deliveryOrigin:
        hasCoords && Number(posSettings.onlineDeliveryRadiusKm ?? 0) > 0
          ? { latitude: tenant.latitude, longitude: tenant.longitude }
          : null,
      // Self-pay shows only when the restaurant connected its own
      // PayTR/iyzico account (money never goes through HummyTummy).
      enableCustomerSelfPay:
        !!posSettings.enableCustomerSelfPay &&
        (await hasActiveMerchantGateway(this.prisma, tenantId)),
      categories: transformedCategories,
      collections,
    };
  }
}
