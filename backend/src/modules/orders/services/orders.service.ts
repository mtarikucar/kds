import { resolveOfflineTimestamp } from "../../../common/utils/offline-timestamp.util";
import { computeOrderCharges, includedTax } from "./order-charges.calculator";
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  forwardRef,
  Optional,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { createHash, randomUUID } from "crypto";
import { PrismaService } from "../../../prisma/prisma.service";
import { CreateOrderDto, CreateOrderItemDto } from "../dto/create-order.dto";
import { UpdateOrderDto } from "../dto/update-order.dto";
import { UpdateOrderStatusDto } from "../dto/update-order-status.dto";
import {
  OrderStatus,
  OrderType,
  StockMovementType,
} from "../../../common/constants/order-status.enum";
import { validateTransition } from "../../../common/utils/order-state-machine";
import { TableStatus } from "../../tables/dto/create-table.dto";
import { Logger } from "@nestjs/common";
import { KdsGateway } from "../../kds/kds.gateway";
import { DeliveryStatusSyncService } from "../../delivery-platforms/services/delivery-status-sync.service";
import { StockDeductionService } from "../../stock-management/services/stock-deduction.service";
import { SmsNotificationService } from "../../sms-settings/sms-notification.service";
import { TaxCalculationService } from "../../accounting/services/tax-calculation.service";
import { withTransaction, addBreadcrumb } from "../../../common/utils/tracing";
import { ReceiptSnapshotBuilder } from "./receipt-snapshot.builder";
import { OrderControlService } from "../../order-controls/order-control.service";
import type {
  ControlledAction,
  ControlDecision,
} from "../../order-controls/order-control.service";
import { ControlInput } from "../../order-controls/control-context.decorator";
import {
  OrderAuditType,
  OrderPermission,
} from "../../order-controls/order-controls.constants";
import { OrderPricingCalculator } from "./order-pricing.calculator";
import {
  explodeComboLine,
  ComboCatalog,
  ComboValidationError,
} from "./combo-pricing";
import { PAID_UNITS_MESSAGE, planOrderItems } from "./order-item-plan";
import type {
  OrderItemPlan,
  RequestedLine,
  StoredLine,
} from "./order-item-plan";
import { ReservationStatus } from "../../reservations/constants/reservation-status.enum";
import { OutboxService } from "../../outbox/outbox.service";
import { BranchScope, branchScope } from "../../../common/scoping/branch-scope";
import { MetricsService } from "../../../common/metrics/metrics.service";
import { captureSwallowedEmit } from "../../../common/observability/capture-swallowed-emit";
import { toIntCents } from "../../../common/money/to-int-cents";
import { ORDER_DETAIL_INCLUDE, buildFindAllWhere } from "./order-query.builder";
import { validateModifierSelections } from "../../../common/validators/modifier-selection.validator";

/**
 * Walk-in (POST /orders) guard window: refuse to open a new order on
 * a table whose next CONFIRMED reservation starts within this many
 * minutes. Matches the reservation-scheduler's auto-RESERVED window so
 * the two systems agree on "what counts as imminent".
 */
const RESERVATION_HOLD_WINDOW_MINUTES = 30;

import { PriceRulesService } from "../../price-rules/price-rules.service";
import { MobilePushService } from "../../mobile-push/mobile-push.service";
@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private prisma: PrismaService,
    private receiptSnapshotBuilder: ReceiptSnapshotBuilder,
    @Inject(forwardRef(() => KdsGateway))
    private kdsGateway: KdsGateway,
    @Optional()
    @Inject(forwardRef(() => DeliveryStatusSyncService))
    private deliveryStatusSync?: DeliveryStatusSyncService,
    @Optional()
    @Inject(forwardRef(() => StockDeductionService))
    private stockDeductionService?: StockDeductionService,
    @Optional()
    private smsNotificationService?: SmsNotificationService,
    @Optional()
    private taxCalculationService?: TaxCalculationService,
    // OutboxModule is @Global — Optional() because tests construct the
    // service directly without an outbox mock. When absent, emits silently
    // no-op (kds-routing falls back to the existing kdsGateway broadcast).
    @Optional()
    private outbox?: OutboxService,
    @Optional()
    private metrics?: MetricsService,
    // Pure line-item pricing math extracted from createInner()/update()
    // (wave-d2 split). @Optional with a zero-dep fallback so existing tests
    // that construct OrdersService directly (without listing the calculator
    // as a provider) keep the identical pricing behaviour.
    @Optional()
    pricingCalculator?: OrderPricingCalculator,
    // İndirim / iptal / ikram / kalem silme kontrolü. Optional so specs that
    // construct OrdersService positionally keep working; when absent no
    // control is enforced (production always wires it via OrdersModule).
    @Optional()
    private readonly orderControls?: OrderControlService,
    // Branch prices + happy hours (global PriceRulesModule). Optional so
    // positional specs keep catalog-only pricing.
    @Optional()
    private readonly priceRules?: PriceRulesService,
    // Phone app notifications (global module); absent in bare specs.
    @Optional()
    private readonly mobilePush?: MobilePushService,
  ) {
    this.pricingCalculator = pricingCalculator ?? new OrderPricingCalculator();
  }

  private pricingCalculator: OrderPricingCalculator;

  /**
   * Best-effort outbox emit so the new device-mesh KDS routing (and any
   * future consumer) sees the order lifecycle. Failures are swallowed so a
   * misconfigured outbox never breaks order creation — the existing
   * kdsGateway Socket.IO path continues to power the live KDS UI.
   */
  private emitOrderEvent(
    type:
      | "order.created.v1"
      | "order.updated.v1"
      | "order.completed.v1"
      | "order.cancelled.v1",
    order: any,
  ): void {
    this.metrics?.incCounter(
      "orders_lifecycle_total",
      "Order lifecycle events by type (created|updated|completed|cancelled)",
      { type },
    );
    if (!this.outbox) return;
    this.outbox
      .append({
        type,
        tenantId: order?.tenantId,
        payload: {
          orderId: order?.id,
          tenantId: order?.tenantId,
          branchId: (order as any)?.branchId ?? null,
          tableId: order?.tableId ?? null,
          status: order?.status,
          // finalAmount lands here as a Prisma.Decimal (DB type) almost
          // always, so the previous `typeof === 'number'` check was always
          // false and `totalCents` came out undefined. Normalise via
          // String() → integer cents to dodge the IEEE-754 conversion that
          // would otherwise lose precision on large orders.
          totalCents: toIntCents(order?.finalAmount),
        },
      })
      .catch(captureSwallowedEmit(this.logger, { module: "orders", op: type }));
  }

  /**
   * Block a destructive operation (item-set rewrite, item delete,
   * order cancel) while a customer is mid-PayTR on this order. The
   * customer's intent.itemsByOrder JSON snapshot is keyed on the
   * current OrderItem ids; deleting them would orphan the intent
   * and the webhook would fail post-charge — PayTR took the money,
   * we couldn't book it, manual refund required.
   *
   * If `targetOrderItemId` is given, only blocks when THAT item
   * appears in any pending intent's itemsByOrder. Otherwise any
   * pending intent on the order blocks.
   */
  private async ensureNoInFlightSelfPayIntent(
    tx: Prisma.TransactionClient,
    orderId: string,
    tenantId: string,
    targetOrderItemId?: string,
  ): Promise<void> {
    const pendingIntents = await tx.pendingSelfPayment.findMany({
      where: {
        tenantId,
        status: "PENDING",
        expiresAt: { gt: new Date() },
      },
      select: { itemsByOrder: true },
    });
    const conflicts = pendingIntents.some((intent) => {
      const buckets = intent.itemsByOrder as Array<{
        orderId: string;
        items?: Array<{ orderItemId: string; quantity: number }>;
      }>;
      if (!Array.isArray(buckets)) return false;
      return buckets.some((b) => {
        if (b?.orderId !== orderId) return false;
        if (!targetOrderItemId) return true;
        return (b.items ?? []).some((i) => i.orderItemId === targetOrderItemId);
      });
    });
    if (conflicts) {
      throw new ConflictException(
        "Bir misafir şu an telefonundan ödeme yapıyor. Ödeme bitince (en fazla 15 dakika) tekrar deneyin.",
      );
    }
  }

  private generateOrderNumber(): string {
    const timestamp = Date.now();
    const random = randomUUID().substring(0, 8).toUpperCase();
    return `ORD-${timestamp}-${random}`;
  }

  /**
   * Run an order-create call with retries on P2002(orderNumber). Under
   * multi-replica load two sub-ms POSTs can end up with the same Date.now()
   * + random suffix; schema unique catches it and we just roll a new
   * number. Bails with ConflictException after a handful of attempts
   * rather than looping forever.
   */
  /** Tenant POS settings that drive kuver / servis ücreti. */
  private async loadChargeSettings(tenantId: string) {
    const db: any = this.prisma as any;
    if (!db.posSettings?.findFirst) return null;
    return db.posSettings.findFirst({
      where: { tenantId, branchId: null },
      select: {
        coverChargePerGuest: true,
        serviceChargePercent: true,
        chargesTaxRate: true,
      },
    });
  }

  private async createWithOrderNumberRetry<T>(
    op: (orderNumber: string) => Promise<T>,
  ): Promise<T> {
    const maxAttempts = 3;
    let lastErr: unknown;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        return await op(this.generateOrderNumber());
      } catch (err) {
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === "P2002" &&
          Array.isArray((err.meta as any)?.target) &&
          (err.meta as any).target.includes("orderNumber")
        ) {
          lastErr = err;
          continue;
        }
        throw err;
      }
    }
    this.logger.error(
      `Failed to allocate order number after ${maxAttempts} tries: ${lastErr}`,
    );
    throw new BadRequestException(
      "Adisyon numarası alınamadı. Lütfen tekrar deneyin.",
    );
  }

  async create(
    scope: BranchScope,
    createOrderDto: CreateOrderDto,
    ctl: ControlInput = {},
  ) {
    if (
      createOrderDto.type === OrderType.DELIVERY &&
      !createOrderDto.deliveryAddress?.trim()
    ) {
      throw new BadRequestException("Paket siparişi için adres gerekli.");
    }
    const replayed = await this.findByIdempotencyKey(
      scope,
      createOrderDto.idempotencyKey,
    );
    if (replayed) return replayed;
    let created: Awaited<ReturnType<typeof this.createInner>>;
    try {
      created = await this.createInner(scope, createOrderDto, ctl);
    } catch (err) {
      // Double tap: both requests passed the lookup above and the unique
      // index let only the first one in. The second gets that same order.
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        const winner = await this.findByIdempotencyKey(
          scope,
          createOrderDto.idempotencyKey,
        );
        if (winner) return winner;
      }
      throw err;
    }
    // Outbox emit happens AFTER the transaction commits so consumers don't
    // see an order that later rolled back. Best-effort: a failed emit logs
    // a warning but never undoes a committed order.
    this.emitOrderEvent("order.created.v1", created);
    return created;
  }

  /** The order a client already created with this key in this branch. */
  private async findByIdempotencyKey(scope: BranchScope, key?: string) {
    if (!key) return null;
    return this.prisma.order.findFirst({
      where: { ...branchScope(scope), idempotencyKey: key },
      include: ORDER_DETAIL_INCLUDE,
    });
  }

  /**
   * Paket servis: find the customer by phone (creating one on first call)
   * and store the delivery address on them for the next phone order.
   * Best-effort — a customer write failure never blocks the order.
   */
  private async resolveDeliveryCustomer(
    tenantId: string,
    dto: CreateOrderDto,
  ): Promise<string | null> {
    if (dto.type !== OrderType.DELIVERY || !dto.customerPhone) return null;
    const address = dto.deliveryAddress?.trim() || undefined;
    try {
      const existing = await this.prisma.customer.findFirst({
        where: { tenantId, phone: dto.customerPhone },
        select: { id: true },
      });
      if (existing) {
        if (address) {
          await this.prisma.customer.update({
            where: { id: existing.id },
            data: { address },
          });
        }
        return existing.id;
      }
      const created = await this.prisma.customer.create({
        data: {
          tenantId,
          phone: dto.customerPhone,
          name: dto.customerName?.trim() || dto.customerPhone,
          ...(address ? { address } : {}),
        },
        select: { id: true },
      });
      return created.id;
    } catch (err: any) {
      this.logger.warn(
        `Delivery customer link failed for tenant ${tenantId}: ${err?.message}`,
      );
      return null;
    }
  }

  /**
   * Fill in the slot of every selection. A re-opened cart sends the stored
   * components without a slot, once per stored unit: a slot item that serves
   * two (or a line of three combos) appears that many times, so those repeats
   * are folded back into single choices.
   */
  static normalizeComboSelections(
    catalog: Pick<ComboCatalog, "groups">,
    selections:
      | Array<{ groupId: string; componentProductId: string }>
      | undefined,
    comboQuantity: number,
  ): Array<{ groupId: string; componentProductId: string }> | undefined {
    if (!selections) return undefined;
    if (selections.some((s) => s.groupId)) {
      return selections.map((sel) =>
        sel.groupId
          ? sel
          : {
              ...sel,
              groupId:
                catalog.groups.find((g) =>
                  g.items.some(
                    (it) => it.componentProductId === sel.componentProductId,
                  ),
                )?.id ?? "",
            },
      );
    }
    const counts = new Map<string, number>();
    for (const s of selections) {
      counts.set(
        s.componentProductId,
        (counts.get(s.componentProductId) ?? 0) + 1,
      );
    }
    const fold = (combos: number) => {
      const out: Array<{ groupId: string; componentProductId: string }> = [];
      for (const [componentProductId, n] of counts) {
        const group = catalog.groups.find((g) =>
          g.items.some((it) => it.componentProductId === componentProductId),
        );
        const perChoice =
          group?.items.find(
            (it) => it.componentProductId === componentProductId,
          )?.quantity ?? 1;
        const times = Math.max(1, Math.round(n / (perChoice * combos)));
        for (let i = 0; i < times; i++) {
          out.push({ groupId: group?.id ?? "", componentProductId });
        }
      }
      return out;
    };
    const fits = (sel: Array<{ groupId: string }>) =>
      catalog.groups.every((g) => {
        const n = sel.filter((s) => s.groupId === g.id).length;
        return n >= g.minSelect && n <= g.maxSelect;
      });
    const once = fold(1);
    if (fits(once) || comboQuantity === 1) return once;
    const perCombo = fold(comboQuantity);
    return fits(perCombo) ? perCombo : once;
  }

  /**
   * Explode COMBO order lines into a 0₺ parent grouping row + qty-1 children
   * that carry the money (spec §2/§4). Pure money math lives in combo-pricing;
   * this method resolves the server-side catalog, enforces availability, and
   * shapes the Prisma create rows. Children carry `parentOrderItemId` (the
   * parent's explicit uuid) but NOT `orderId` — the caller stamps that inside
   * the atomic $transaction once the order row exists.
   */
  private buildComboOrderItems(
    comboItems: Array<{
      productId: string;
      quantity: number;
      notes?: string;
      held?: boolean;
      course?: number;
      comboSelections?: Array<{ groupId: string; componentProductId: string }>;
    }>,
    productMap: Map<string, any>,
    now: Date,
  ): {
    parents: any[];
    children: any[];
    totalAmount: number;
    totalTaxAmount: number;
  } {
    const parents: any[] = [];
    const children: any[] = [];
    let totalAmount = 0;
    let totalTaxAmount = 0;

    for (const item of comboItems) {
      const product = productMap.get(item.productId);
      const groups = product?.comboGroups ?? [];
      if (groups.length === 0) {
        throw new BadRequestException(
          `"${product?.name ?? item.productId}" bir kombo ama içeriği tanımlı değil`,
        );
      }

      // Availability of the chosen components is enforced against the catalog.
      const availabilityById = new Map<string, boolean>();
      const catalog: ComboCatalog = {
        combo: {
          id: product.id,
          price: product.price,
          campaignPrice: product.campaignPrice,
          campaignStartAt: product.campaignStartAt,
          campaignEndAt: product.campaignEndAt,
        },
        groups: groups.map((g: any) => ({
          id: g.id,
          name: g.name,
          minSelect: g.minSelect,
          maxSelect: g.maxSelect,
          items: g.items.map((it: any) => {
            availabilityById.set(
              it.componentProduct.id,
              it.componentProduct.isAvailable !== false,
            );
            return {
              componentProductId: it.componentProductId,
              quantity: it.quantity,
              priceDelta: it.priceDelta,
              isDefault: it.isDefault,
              component: {
                id: it.componentProduct.id,
                price: it.componentProduct.price,
                taxRate: it.componentProduct.taxRate,
                campaignPrice: it.componentProduct.campaignPrice,
                campaignStartAt: it.componentProduct.campaignStartAt,
                campaignEndAt: it.componentProduct.campaignEndAt,
              },
            };
          }),
        })),
      };

      // Normalize selections: the POS reopen path (mapOrderItemsToCart) can
      // only reconstruct componentProductId from the stored children, not the
      // groupId — resolve an empty/unknown groupId by finding the slot that
      // offers that component. Lets update()/re-save re-explode a reopened
      // combo without losing which slot each component filled.
      // C2: absence must survive normalization (`?? []` would turn "field
      // absent" into "explicit empty"). Absent → combo defaults; a present
      // array (even empty/partial) is explicit — omitted groups add nothing,
      // required groups still validate.
      const normalizedSelections = OrdersService.normalizeComboSelections(
        catalog,
        item.comboSelections,
        item.quantity,
      );

      let exploded;
      try {
        exploded = explodeComboLine(
          catalog,
          normalizedSelections,
          item.quantity,
          now,
        );
      } catch (err) {
        if (err instanceof ComboValidationError) {
          throw new BadRequestException(err.message);
        }
        throw err;
      }

      // Reject a combo whose chosen component is out of stock / unavailable.
      const unavailable = exploded.children.find(
        (c) => availabilityById.get(c.productId) === false,
      );
      if (unavailable) {
        throw new BadRequestException(
          "Seçilen kombo bileşenlerinden biri şu an mevcut değil",
        );
      }

      const parentId = randomUUID();
      parents.push({
        id: parentId,
        productId: exploded.parent.productId,
        quantity: exploded.parent.quantity,
        unitPrice: 0,
        subtotal: 0,
        modifierTotal: 0,
        taxRate: 0,
        taxAmount: 0,
        listUnitPrice: exploded.parent.listUnitPrice,
        notes: item.notes,
        ...(item.held ? { held: true } : {}),
        ...(item.course ? { course: item.course } : {}),
      });
      for (const child of exploded.children) {
        children.push({
          ...(item.held ? { held: true } : {}),
          ...(item.course ? { course: item.course } : {}),
          parentOrderItemId: parentId,
          productId: child.productId,
          quantity: child.quantity,
          unitPrice: child.unitPrice,
          subtotal: child.subtotal,
          modifierTotal: 0,
          taxRate: child.taxRate,
          taxAmount: child.taxAmount,
          listUnitPrice: child.listUnitPrice,
        });
      }
      totalAmount += exploded.lineTotal;
      totalTaxAmount += exploded.lineTax;
    }

    return { parents, children, totalAmount, totalTaxAmount };
  }

  /**
   * Marş: send held items to the kitchen. Fires every held item, or only
   * those of one course. A READY/SERVED order goes back to PREPARING so it
   * reappears on the kitchen board with the newly fired lines. The direct
   * status write skips the status-change side effects on purpose: stock was
   * already handled when the order first entered the kitchen.
   */
  async fireHeldItems(scope: BranchScope, id: string, course?: number) {
    const order = await this.prisma.order.findFirst({
      where: { id, ...branchScope(scope) },
      select: { id: true, status: true },
    });
    if (!order) throw new NotFoundException("Adisyon bulunamadı.");
    if (
      order.status === OrderStatus.PAID ||
      order.status === OrderStatus.CANCELLED
    ) {
      throw new BadRequestException("Adisyon kapanmış.");
    }

    const firedAt = new Date();
    const { fired, itemIds } = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM orders WHERE id = ${id} AND "tenantId" = ${scope.tenantId} AND "branchId" = ${scope.branchId} FOR UPDATE
      `;
      const held = await tx.orderItem.findMany({
        where: { orderId: id, held: true, ...(course ? { course } : {}) },
        select: { id: true },
      });
      if (held.length === 0) {
        throw new BadRequestException(
          "Mutfağa gönderilecek bekleyen ürün yok.",
        );
      }
      const ids = held.map((h) => h.id);
      await tx.orderItem.updateMany({
        where: { id: { in: ids } },
        data: { held: false, firedAt },
      });
      if (
        order.status === OrderStatus.READY ||
        order.status === OrderStatus.SERVED
      ) {
        await tx.order.update({
          where: { id },
          data: { status: OrderStatus.PREPARING, preparingAt: firedAt },
        });
      }
      const reloaded = await tx.order.findUniqueOrThrow({
        where: { id },
        include: {
          // The POS shows this answer as is, so it needs what was paid too.
          payments: true,
          orderItems: {
            orderBy: ORDER_DETAIL_INCLUDE.orderItems.orderBy,
            include: {
              product: {
                select: {
                  id: true,
                  name: true,
                  price: true,
                  image: true,
                  categoryId: true,
                },
              },
              modifiers: { include: { modifier: true } },
            },
          },
          table: { select: { id: true, number: true, section: true } },
          user: { select: { id: true, firstName: true, lastName: true } },
        },
      });
      return { fired: reloaded, itemIds: ids };
    });

    let kitchenTicketSnapshot: unknown = null;
    try {
      kitchenTicketSnapshot =
        this.receiptSnapshotBuilder.buildKitchenTicketSnapshot({
          order: ReceiptSnapshotBuilder.toBuilderOrder(fired),
          onlyItemIds: new Set(itemIds),
        });
    } catch (err) {
      this.logger.warn(
        `Failed to build fire ticket for order ${fired.orderNumber}: ${(err as Error).message}`,
      );
    }

    this.kdsGateway.emitItemsFired(scope.tenantId, fired.branchId, {
      orderId: fired.id,
      orderNumber: fired.orderNumber,
      itemIds,
      course: course ?? null,
      kitchenTicketSnapshot,
    });
    this.kdsGateway.emitOrderUpdated(scope.tenantId, fired.branchId, fired);
    this.emitOrderEvent("order.updated.v1", fired);
    return fired;
  }

  /**
   * Validate requested lines against the catalog (tenant, availability,
   * option rules) and price them from the database: branch price, happy hour,
   * weight, options, ikram and combos. Used for a new order and for the lines
   * an edit adds to an open one.
   */
  private async priceNewLines(
    tenantId: string,
    branchId: string,
    items: CreateOrderItemDto[],
  ) {
    // Validate all products exist and belong to tenant.
    // Eager-load the modifier groups (active) → available modifiers so the
    // staff POS path enforces the SAME ModifierGroup required/min/max rules
    // the customer QR path enforces (see validateModifierSelections below).
    // The same product may be on several lines (different options, ikram,
    // weight), so compare against the distinct ids.
    const productIds = [...new Set(items.map((item) => item.productId))];
    const products = await this.prisma.product.findMany({
      where: {
        id: { in: productIds },
        tenantId,
      },
      include: {
        modifierGroups: {
          include: {
            group: {
              include: {
                modifiers: {
                  where: { isAvailable: true },
                  select: { id: true },
                },
              },
            },
          },
        },
        // Combo slots + their selectable components (spec §5). Only
        // populated for COMBO products; a STANDARD product carries none.
        comboGroups: {
          orderBy: { displayOrder: "asc" },
          include: {
            items: {
              orderBy: { displayOrder: "asc" },
              include: {
                componentProduct: {
                  select: {
                    id: true,
                    name: true,
                    price: true,
                    taxRate: true,
                    isAvailable: true,
                    campaignPrice: true,
                    campaignStartAt: true,
                    campaignEndAt: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    if (products.length !== productIds.length) {
      throw new BadRequestException(
        "Adisyondaki bir ürün artık menüde yok. Ekranı yenileyin.",
      );
    }

    // Check product availability
    const unavailableProducts = products.filter((p) => !p.isAvailable);
    if (unavailableProducts.length > 0) {
      throw new BadRequestException(
        `Şu an satışta olmayan ürün var: ${unavailableProducts.map((p) => p.name).join(", ")}`,
      );
    }

    // Validate modifiers if present
    const allModifierIds = items.flatMap((item) =>
      (item.modifiers || []).map((m) => m.modifierId),
    );

    const modifiers =
      allModifierIds.length > 0
        ? await this.prisma.modifier.findMany({
            where: {
              id: { in: allModifierIds },
              tenantId,
              isAvailable: true,
            },
            select: {
              id: true,
              name: true,
              priceAdjustment: true,
              groupId: true,
            },
          })
        : [];

    const modifierMap = new Map(modifiers.map((m) => [m.id, m]));

    // Validate all modifiers exist
    for (const modifierId of allModifierIds) {
      if (!modifierMap.has(modifierId)) {
        throw new BadRequestException(
          "Seçilen ek seçeneklerden biri artık yok ya da satışta değil. Ürünü yeniden ekleyin.",
        );
      }
    }

    // Validate each modifier is allowed on the product the client attached
    // it to. Without this check, a malicious client could attach a $100
    // "add caviar" modifier (defined for a steak) to a $2 drink, since the
    // modifier exists somewhere in the tenant and passes isAvailable. The
    // ProductModifierGroup junction is the source of truth for "which
    // groups apply to which product"; cross-reference each modifier's
    // groupId against that mapping.
    if (allModifierIds.length > 0) {
      const productGroupLinks = await this.prisma.productModifierGroup.findMany(
        {
          where: { productId: { in: productIds } },
          select: { productId: true, groupId: true },
        },
      );
      // Map productId → Set<groupId> for O(1) lookup per modifier.
      const allowedGroupsByProduct = new Map<string, Set<string>>();
      for (const link of productGroupLinks) {
        const s =
          allowedGroupsByProduct.get(link.productId) ?? new Set<string>();
        s.add(link.groupId);
        allowedGroupsByProduct.set(link.productId, s);
      }
      for (const item of items) {
        const allowed =
          allowedGroupsByProduct.get(item.productId) ?? new Set<string>();
        for (const m of item.modifiers ?? []) {
          const modifier = modifierMap.get(m.modifierId);
          if (!modifier) continue; // already caught above
          if (!allowed.has(modifier.groupId)) {
            throw new BadRequestException(
              `"${modifier.name}" bu ürüne eklenemez.`,
            );
          }
        }
      }
    }

    // M7 — enforce ModifierGroup required / minSelections / maxSelections
    // on the staff POS path, mirroring the customer QR path
    // (customer-orders.service.validateAndCalculateItems). Without this a
    // waiter could ring a steak with no cooking-temperature (required group
    // skipped) or stack a "max 2 sauces" group past its limit — producing
    // ambiguous kitchen tickets / unlimited free extras. Pure shared helper
    // over the eager-loaded product.modifierGroups → group → modifiers{id}.
    for (const item of items) {
      const product = products.find((p) => p.id === item.productId);
      if (!product) continue; // already caught above
      validateModifierSelections(
        product,
        (item.modifiers ?? []).map((m) => m.modifierId),
      );
    }

    // Build product price map from DB (never trust client-supplied prices).
    // Branch prices + happy hours fold into the campaign fields here so
    // the shared pricing math below charges what the menu shows.
    const pricedProducts = this.priceRules
      ? await this.priceRules.apply(tenantId, branchId, products)
      : products;
    const productMap = new Map(pricedProducts.map((p) => [p.id, p]));

    // Calculate totals with tax. STANDARD items go through the pure
    // OrderPricingCalculator (verbatim math, now campaign-aware). COMBO
    // items explode into a 0₺ parent + qty-1 children carrying the money
    // (spec §2/§4) — priced by buildComboOrderItems below. Children are
    // written in a second, atomic step (they need orderId).
    const now = new Date();
    const standardDtoItems = items.filter(
      (i) => productMap.get(i.productId)?.productType !== "COMBO",
    );
    const comboDtoItems = items.filter(
      (i) => productMap.get(i.productId)?.productType === "COMBO",
    );
    if (comboDtoItems.some((i: any) => i.complimentary)) {
      throw new BadRequestException(
        "Kombo ürünler ikram edilemez; kombonun içindeki ürünleri ayrı ayrı ikram edin.",
      );
    }
    const standard = this.pricingCalculator.priceItems(
      standardDtoItems,
      productMap,
      modifierMap,
      this.taxCalculationService,
      now,
    );
    const combo = this.buildComboOrderItems(
      comboDtoItems,
      productMap as any,
      now,
    );
    const round2 = (n: number) => Math.round(n * 100) / 100;
    const itemsTotal = round2(standard.totalAmount + combo.totalAmount);
    const totalTaxAmount = round2(
      standard.totalTaxAmount + combo.totalTaxAmount,
    );
    // One millisecond apart, so a bill always lists its lines in this order.
    const base = Date.now();
    const stamped = (rows: any[], offset: number): any[] =>
      rows.map((r, i) => ({ ...r, createdAt: new Date(base + offset + i) }));
    return {
      orderItems: stamped([...standard.orderItems, ...combo.parents], 0),
      comboChildren: stamped(combo.children, 500),
      itemsTotal,
      totalTaxAmount,
    };
  }

  private async createInner(
    scope: BranchScope,
    createOrderDto: CreateOrderDto,
    ctl: ControlInput = {},
  ) {
    const { tenantId, userId } = scope;
    return withTransaction(
      {
        name: "order.create",
        op: "order",
        tags: {
          "order.type": createOrderDto.type,
          "tenant.id": tenantId,
          "branch.id": scope.branchId,
          "user.id": userId,
          has_table: String(!!createOrderDto.tableId),
        },
        data: {
          itemCount: createOrderDto.items.length,
        },
      },
      async () => {
        addBreadcrumb("Starting order creation", "order", {
          type: createOrderDto.type,
          itemCount: createOrderDto.items.length,
        });

        // Validate table if provided
        let tableBranchId: string | null = null;
        if (createOrderDto.tableId) {
          const table = await this.prisma.table.findFirst({
            where: {
              id: createOrderDto.tableId,
              tenantId,
            },
            select: { id: true, branchId: true },
          });

          if (!table) {
            throw new BadRequestException("Masa bulunamadı.");
          }

          // v3.0.1 audit fix (round 2) — explicit cross-branch table
          // guard. BranchGuard only proves `X-Branch-Id` is in the
          // caller's allow-list; it does NOT cross-check the request
          // body's `tableId` against the resolved scope. A waiter
          // pinned to B1 could otherwise POST a body with a tableId
          // belonging to B2 (same tenant) and the order would land on
          // B2's books, bypassing the branch isolation contract. The
          // round-1 fix only stamped scope.branchId on tableless
          // orders; this round adds the equality assertion for the
          // tableId path. Without it, the idempotency lookup
          // (scope-keyed) and the create stamp (table-keyed) also
          // diverge — see the round-2 audit note on P2002→500.
          if (table.branchId && table.branchId !== scope.branchId) {
            throw new ForbiddenException(
              "Bu masa başka bir şubeye ait. Önce o şubeye geçin.",
            );
          }

          // HummyTummy Phase 3: capture the table's branch so the order
          // inherits it for branch-scoped reports and KDS routing.
          tableBranchId = table.branchId;

          // Reservation-overlap guard: refuse a walk-in if there's an
          // active CONFIRMED reservation on this table that either
          //   (a) is currently in-window (start <= now <= end), or
          //   (b) starts within the next 30 minutes.
          // Without this check a waiter could open an order on a table
          // that a customer reserved weeks ago; later when they arrive,
          // the reservation seat-flow would overwrite the order's table
          // and orphan the items. A SEATED reservation does not block: the
          // guest is at the table and this order is theirs.
          await this.assertNoReservationOverlap(
            tenantId,
            createOrderDto.tableId,
          );
        }

        // Validate against the catalog and price from the DB (client prices
        // are never trusted); shared with update().
        const priced = await this.priceNewLines(
          tenantId,
          tableBranchId ?? scope.branchId,
          createOrderDto.items,
        );
        // Top-level create rows = standard rows + combo parent rows. Combo
        // children are held back for the atomic second write.
        const { orderItems, comboChildren, itemsTotal, totalTaxAmount } =
          priced;

        // Cap the discount at the order total — discount > total would mint a
        // negative finalAmount and effectively pay the customer. DTO `@Min(0)`
        // blocks negative discounts but not over-discounts, and a free-form
        // admin field can hit this even on legit flows (typo, copy/paste).
        const requestedDiscount = createOrderDto.discount || 0;
        if (requestedDiscount > itemsTotal) {
          throw new BadRequestException(
            `İndirim (${requestedDiscount}) ürün toplamından (${itemsTotal}) fazla olamaz.`,
          );
        }
        // Kuver + servis ücreti (dine-in only), folded into the totals.
        const charges = computeOrderCharges({
          orderType: createOrderDto.type,
          guestCount: createOrderDto.guestCount,
          itemsTotal,
          itemsTax: totalTaxAmount,
          discount: requestedDiscount,
          settings: await this.loadChargeSettings(tenantId),
        });
        const totalAmount = charges.totalAmount;
        const discount = charges.discount;
        const finalAmount = charges.finalAmount;
        const adjustedTaxAmount = charges.taxAmount;

        // İndirim / ikram kontrolü — before anything is written.
        const compValue = OrdersService.compValueOf(orderItems as any[]);
        const createActions: ControlledAction[] = [];
        if (Number(discount) > 0) {
          createActions.push({
            permission: OrderPermission.ORDER_DISCOUNT,
            needsReason: false,
            discountPercent:
              itemsTotal > 0 ? (Number(discount) / itemsTotal) * 100 : 100,
          });
        }
        if (compValue.qty > 0) {
          createActions.push({
            permission: OrderPermission.ITEM_COMP,
            needsReason: true,
          });
        }
        const createDecision =
          this.orderControls && createActions.length > 0
            ? await this.orderControls.authorize(scope, createActions, ctl)
            : null;

        // Paket servis: a phone/address delivery order links (or creates)
        // the customer by phone and remembers the address for next time.
        const deliveryCustomerId = await this.resolveDeliveryCustomer(
          tenantId,
          createOrderDto,
        );

        // Create order with items — wrapped in a retry so two near-simultaneous
        // POSTs that happen to mint the same orderNumber don't both 500 out.
        const createdOrder = await this.createWithOrderNumberRetry(
          async (orderNumber) => {
            const createData: any = {
              orderNumber,
              type: createOrderDto.type,
              status: OrderStatus.PENDING,
              requiresApproval: false, // POS orders don't require approval
              totalAmount,
              discount,
              finalAmount,
              taxAmount: adjustedTaxAmount,
              guestCount: createOrderDto.guestCount ?? null,
              coverCharge: charges.coverCharge,
              serviceCharge: charges.serviceCharge,
              notes: createOrderDto.notes,
              customerName: createOrderDto.customerName,
              ...(createOrderDto.customerPhone
                ? { customerPhone: createOrderDto.customerPhone }
                : {}),
              ...(createOrderDto.deliveryAddress
                ? { deliveryAddress: createOrderDto.deliveryAddress.trim() }
                : {}),
              ...(deliveryCustomerId ? { customerId: deliveryCustomerId } : {}),
              userId,
              tenantId,
              idempotencyKey: createOrderDto.idempotencyKey,
              orderItems: {
                create: orderItems,
              },
            };
            // Offline POS replay: stamp the time the order was really taken.
            if (createOrderDto.offlineCreatedAt) {
              createData.createdAt = resolveOfflineTimestamp(
                createOrderDto.offlineCreatedAt,
              );
            }

            if (createOrderDto.tableId) {
              createData.tableId = createOrderDto.tableId;
            }
            // v3.0.1 audit fix — always stamp branchId from the caller's
            // BranchScope. Pre-fix only the tableId path inherited the
            // branch from the Table row, so tableless/counter/QR-self
            // orders ended up at branchId=null and disappeared from
            // every branchScope()-filtered read (KDS, reports, daily
            // totals).
            //
            // Post-round-2: the cross-branch guard above asserts
            // `table.branchId === scope.branchId` whenever the table's
            // branchId is non-null, so `tableBranchId` and
            // `scope.branchId` are provably equal in that case. The
            // `??` falls through only for legacy single-branch tables
            // whose `branchId` is still NULL (pre-v3 rows that escaped
            // the strict-branch backfill). The variable is kept rather
            // than collapsing to `scope.branchId` to keep the
            // "inherits from the seated table" intent legible — a
            // future audit re-reading this block sees the table-tier
            // first, the scope-tier fallback second.
            createData.branchId = tableBranchId ?? scope.branchId;

            // No combos → single atomic nested create (unchanged path).
            if (comboChildren.length === 0) {
              return this.prisma.order.create({
                data: createData,
                include: ORDER_DETAIL_INCLUDE,
              });
            }

            // Combos present → the qty-1 children need the order's id AND their
            // parent's id, which a single nested create can't wire (orderId is
            // NOT NULL, siblings can't connect to siblings-being-created). Do
            // it atomically: create the order + top-level rows (combo parents
            // carry an explicit id), then createMany the children with both
            // FKs, then re-read the full shape. A P2002 on orderNumber bubbles
            // out of the $transaction and is retried by the wrapper.
            return this.prisma.$transaction(async (tx) => {
              const order = await tx.order.create({ data: createData });
              await tx.orderItem.createMany({
                data: comboChildren.map((c) => ({
                  ...c,
                  orderId: order.id,
                })),
              });
              return tx.order.findUniqueOrThrow({
                where: { id: order.id },
                include: ORDER_DETAIL_INCLUDE,
              });
            });
          },
        );

        // Keep table.status in sync with order presence. updateStatus
        // already flips OCCUPIED on transitions into active states; the
        // create path used to skip this, leaving freshly-created PENDING
        // orders on AVAILABLE tables — a violation of the invariant
        // "table is OCCUPIED iff any active order references it".
        if (createdOrder.tableId) {
          await this.prisma.table.update({
            where: { id: createdOrder.tableId },
            data: { status: TableStatus.OCCUPIED },
          });
        }

        // Build the kitchen ticket snapshot now that the order has its
        // generated orderNumber. The snapshot is written via a separate
        // order.update call because the orderNumber is allocated by the
        // retry helper inside order.create — we can't include the snapshot
        // in the create payload without a chicken-and-egg problem.
        //
        // Note: this is a second query, not atomic with order.create. That
        // matches the existing pattern in this method (stockDeduction, sms
        // notifications also run as separate post-create operations).
        // Fail-soft: a builder error logs and leaves the snapshot null —
        // reprintability is a convenience, not source of truth.
        try {
          const kitchenTicketSnapshot =
            this.receiptSnapshotBuilder.buildKitchenTicketSnapshot({
              order: ReceiptSnapshotBuilder.toBuilderOrder(createdOrder),
            }) as unknown as Prisma.InputJsonValue;
          await this.prisma.order.update({
            where: { id: createdOrder.id },
            data: { kitchenTicketSnapshot },
          });
          (createdOrder as any).kitchenTicketSnapshot = kitchenTicketSnapshot;
        } catch (snapErr) {
          this.logger.warn(
            `Failed to build kitchen ticket snapshot for order ${createdOrder.orderNumber}: ${(snapErr as Error).message}`,
          );
          (createdOrder as any).kitchenTicketSnapshot = null;
        }

        // Emit new order to kitchen via WebSocket
        this.kdsGateway.emitNewOrder(
          tenantId,
          createdOrder.branchId,
          createdOrder,
        );
        this.mobilePush?.notifyBranch(
          "kitchenOrder",
          { tenantId, branchId: createdOrder.branchId },
          {
            table: (createdOrder as any).table?.number,
            items: (createdOrder as any).orderItems?.length,
            orderNumber: createdOrder.orderNumber,
          },
        );

        // Auto-deduct ingredients if configured (respects deductOnStatus setting)
        if (this.stockDeductionService) {
          try {
            const deductResult =
              await this.stockDeductionService.deductForOrder(
                createdOrder.id,
                tenantId,
                OrderStatus.PENDING,
              );
            if (deductResult?.lowStockAlerts?.length > 0) {
              this.kdsGateway.emitLowStockAlert(
                tenantId,
                createdOrder.branchId,
                deductResult.lowStockAlerts,
              );
            }
          } catch (error: any) {
            this.logger.error(
              `Ingredient deduction failed for order ${createdOrder.orderNumber}: ${error.message}`,
              error.stack,
            );
          }
        }

        // Decrement finished-good (menu-product) stock for stockTracked
        // products. This is the writer the POS currentStock badge / out-of-stock
        // gate depended on — without it the badge never moved after a sale.
        // Best-effort + post-commit: an oversell on a race is logged, never
        // blocks the already-created order (the POS card already gates on
        // currentStock===0, so this only matters under concurrency).
        try {
          await this.deductStockForOrder(createdOrder.id, tenantId);
        } catch (error: any) {
          this.logger.error(
            `Product stock deduction failed for order ${createdOrder.orderNumber}: ${error.message}`,
          );
        }

        if (createDecision && this.orderControls) {
          if (Number(discount) > 0) {
            await this.orderControls.recordSafe(scope, createDecision, {
              type: OrderAuditType.DISCOUNT,
              orderId: createdOrder.id,
              orderNumber: createdOrder.orderNumber,
              amount: Number(discount),
              details: { itemsTotal, previousDiscount: 0 },
            });
          }
          if (compValue.qty > 0) {
            await this.orderControls.recordSafe(scope, createDecision, {
              type: OrderAuditType.COMP,
              orderId: createdOrder.id,
              orderNumber: createdOrder.orderNumber,
              amount: compValue.amount,
              details: { lines: compValue.lines },
            });
          }
        }

        addBreadcrumb("Order created successfully", "order", {
          orderId: createdOrder.id,
          orderNumber: createdOrder.orderNumber,
        });

        // Send SMS to customer if phone available
        if (createdOrder.customerPhone && this.smsNotificationService) {
          this.smsNotificationService.notifyOrderCreated(tenantId, {
            customerPhone: createdOrder.customerPhone,
            orderNumber: createdOrder.orderNumber,
          });
        }

        return createdOrder;
      },
    );
  }

  async findAll(
    scope: BranchScope,
    tableId?: string,
    statuses?: OrderStatus[],
    startDate?: Date,
    endDate?: Date,
    take: number = 100,
    skip: number = 0,
    brandId?: string,
  ) {
    // WHERE assembly (branch-scope + optional tableId/status/date window)
    // moved VERBATIM into the pure buildFindAllWhere builder — no behaviour
    // change, just isolates the read-path shape from the query execution.
    const where = buildFindAllWhere(
      scope,
      tableId,
      statuses,
      startDate,
      endDate,
    );

    if (brandId) {
      // Virtual brand: an order belongs to a brand when one of its lines
      // comes from a category of that brand.
      where.orderItems = {
        some: { product: { category: { virtualBrandId: brandId } } },
      };
    }

    const orders = await this.prisma.order.findMany({
      where,
      include: ORDER_DETAIL_INCLUDE,
      orderBy: { createdAt: "desc" },
      take: Math.min(take, 500),
      skip,
    });

    return orders;
  }

  async findOne(scope: BranchScope, id: string) {
    const order = await this.prisma.order.findFirst({
      where: {
        id,
        ...branchScope(scope),
      },
      include: ORDER_DETAIL_INCLUDE,
    });

    if (!order) {
      throw new NotFoundException("Adisyon bulunamadı.");
    }

    return order;
  }

  /**
   * Tenant-only order lookup for SYSTEM callers (PaymentsService
   * cross-flow checks, webhook settlement, schedulers). HTTP handlers
   * must use `findOne(scope, id)` — the @CurrentScope() path is the
   * canonical branch-isolation boundary; this method intentionally
   * bypasses it because payment flows can legitimately reach across
   * the branch axis (e.g. a checkout endpoint settling an order whose
   * branch matches the caller's scope already via prior validation).
   *
   * Only call from server-internal code paths. Never expose to an
   * HTTP handler — the lint rule `controller-needs-scope-or-skip` is
   * the runtime gate for that.
   */
  async findOneByTenant(id: string, tenantId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id, tenantId },
      include: ORDER_DETAIL_INCLUDE,
    });
    if (!order) {
      throw new NotFoundException("Adisyon bulunamadı.");
    }
    return order;
  }

  /**
   * Value of the complimentary (ikram) lines in a priced item set: what the
   * guest would have paid at catalog price. Used for the audit amount.
   */
  static compValueOf(items: any[]): {
    qty: number;
    amount: number;
    lines: Array<{ productId: string; quantity: number; value: number }>;
  } {
    let qty = 0;
    let amount = 0;
    const lines: Array<{ productId: string; quantity: number; value: number }> =
      [];
    for (const it of items ?? []) {
      if (!it?.isComplimentary) continue;
      const q = Number(it.quantity) || 0;
      const unit = Number(it.listUnitPrice ?? 0);
      const value = Math.round(q * unit * 100) / 100;
      qty += q;
      amount += value;
      lines.push({ productId: it.productId, quantity: q, value });
    }
    return { qty, amount: Math.round(amount * 100) / 100, lines };
  }

  /**
   * Compare an update request with the stored order and list the controlled
   * actions it performs: a larger discount, fewer (non-ikram) units of a
   * product than before (kalem silme), or more ikram units than before.
   * Turning a paid line into ikram counts as ikram, not as a void.
   */
  private diffForControl(
    order: any,
    updateData: any,
    newItems: any[] | undefined,
  ): {
    actions: ControlledAction[];
    events: Array<{
      type: OrderAuditType;
      amount: number;
      details?: Record<string, unknown>;
    }>;
  } {
    const actions: ControlledAction[] = [];
    const events: Array<{
      type: OrderAuditType;
      amount: number;
      details?: Record<string, unknown>;
    }> = [];

    const oldDiscount = Number(order.discount ?? 0);
    if (updateData.discount !== undefined) {
      const newDiscount = Number(updateData.discount);
      if (newDiscount > oldDiscount + 0.004) {
        const total = Number(updateData.totalAmount ?? order.totalAmount) || 0;
        actions.push({
          permission: OrderPermission.ORDER_DISCOUNT,
          needsReason: false,
          discountPercent: total > 0 ? (newDiscount / total) * 100 : 100,
        });
        events.push({
          type: OrderAuditType.DISCOUNT,
          amount: Math.round((newDiscount - oldDiscount) * 100) / 100,
          details: { previousDiscount: oldDiscount, newDiscount },
        });
      }
    }

    if (newItems) {
      type Agg = { paid: number; comp: number; value: number; name?: string };
      const tally = (rows: any[], useSubtotal: boolean) => {
        const m = new Map<string, Agg>();
        for (const r of rows ?? []) {
          if (r.parentOrderItemId) continue; // combo children follow the parent
          const a = m.get(r.productId) ?? { paid: 0, comp: 0, value: 0 };
          const q = Number(r.quantity) || 0;
          if (r.isComplimentary) a.comp += q;
          else {
            a.paid += q;
            // A combo parent is 0₺; its children carry the money.
            if (useSubtotal) {
              a.value +=
                (Number(r.subtotal) || 0) +
                (rows ?? [])
                  .filter((k) => k.parentOrderItemId === r.id && r.id)
                  .reduce((v, k) => v + (Number(k.subtotal) || 0), 0);
            }
          }
          a.name = a.name ?? r.product?.name;
          m.set(r.productId, a);
        }
        return m;
      };
      const before = tally(order.orderItems ?? [], true);
      const after = tally(newItems, false);
      const voided: Array<Record<string, unknown>> = [];
      let voidAmount = 0;
      const comped: Array<Record<string, unknown>> = [];
      let compAmount = 0;
      const ids = new Set([...before.keys(), ...after.keys()]);
      for (const pid of ids) {
        const b = before.get(pid) ?? { paid: 0, comp: 0, value: 0 };
        const a = after.get(pid) ?? { paid: 0, comp: 0, value: 0 };
        const compInc = Math.max(0, a.comp - b.comp);
        const paidDec = Math.max(0, b.paid - a.paid);
        const voidQty = Math.max(0, paidDec - compInc);
        const unit = b.paid > 0 ? b.value / b.paid : 0;
        if (voidQty > 0) {
          const value = Math.round(voidQty * unit * 100) / 100;
          voidAmount += value;
          voided.push({
            productId: pid,
            name: b.name,
            quantity: voidQty,
            value,
          });
        }
        if (compInc > 0) {
          const line = newItems.find(
            (r) => r.productId === pid && r.isComplimentary,
          );
          const cUnit = Number(line?.listUnitPrice ?? 0);
          const value = Math.round(compInc * cUnit * 100) / 100;
          compAmount += value;
          comped.push({
            productId: pid,
            name: b.name,
            quantity: compInc,
            value,
          });
        }
      }
      if (voided.length > 0) {
        actions.push({
          permission: OrderPermission.ITEM_VOID,
          needsReason: true,
        });
        events.push({
          type: OrderAuditType.ITEM_VOID,
          amount: Math.round(voidAmount * 100) / 100,
          details: { lines: voided, orderStatus: order.status },
        });
      }
      if (comped.length > 0) {
        actions.push({
          permission: OrderPermission.ITEM_COMP,
          needsReason: true,
        });
        events.push({
          type: OrderAuditType.COMP,
          amount: Math.round(compAmount * 100) / 100,
          details: { lines: comped },
        });
      }
    }
    return { actions, events };
  }

  /**
   * Edit an open bill. Reads and prices outside the transaction, then writes
   * under the order's row lock only if nothing moved in between; when another
   * till or the kitchen was faster it starts over on the fresh bill.
   */
  async update(
    scope: BranchScope,
    id: string,
    updateOrderDto: UpdateOrderDto,
    ctl: ControlInput = {},
  ) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const updated = await this.updateOnce(scope, id, updateOrderDto, ctl);
      if (updated) return updated;
    }
    throw new ConflictException(
      "Adisyon şu anda başka bir cihazdan da değiştiriliyor. Lütfen tekrar deneyin.",
    );
  }

  /** Everything an edit's plan depends on, as one comparable string. */
  private static editFingerprint(
    order: any,
    lockedUnits: Map<string, number>,
  ): string {
    return JSON.stringify([
      order.status,
      String(order.discount),
      String(order.finalAmount),
      (order.orderItems ?? [])
        .map((i: any) =>
          [
            i.id,
            i.quantity,
            i.status ?? "",
            i.notes ?? "",
            !!i.held,
            i.course ?? "",
            !!i.isComplimentary,
          ].join("|"),
        )
        .sort(),
      [...lockedUnits].map(([k, v]) => `${k}:${v}`).sort(),
    ]);
  }

  /**
   * Units of each item that are already paid for, plus the ones a guest is
   * paying on their phone right now.
   */
  private async loadUnitLocks(
    db: PrismaService | Prisma.TransactionClient,
    orderId: string,
    tenantId: string,
  ): Promise<{
    paid: Map<string, number>;
    reserved: Map<string, number>;
    all: Map<string, number>;
  }> {
    const allocations = await db.orderItemPayment.findMany({
      where: {
        tenantId,
        orderItem: { orderId },
        payment: { status: "COMPLETED" },
      },
      select: { orderItemId: true, quantity: true },
    });
    const paid = new Map<string, number>();
    for (const a of allocations) {
      paid.set(a.orderItemId, (paid.get(a.orderItemId) ?? 0) + a.quantity);
    }
    const intents = await db.pendingSelfPayment.findMany({
      where: { tenantId, status: "PENDING", expiresAt: { gt: new Date() } },
      select: { itemsByOrder: true },
    });
    const reserved = new Map<string, number>();
    for (const intent of intents) {
      const buckets = intent.itemsByOrder as unknown as Array<{
        orderId: string;
        items?: Array<{ orderItemId: string; quantity: number }>;
      }>;
      if (!Array.isArray(buckets)) continue;
      for (const b of buckets) {
        if (b?.orderId !== orderId) continue;
        for (const i of b.items ?? []) {
          reserved.set(
            i.orderItemId,
            (reserved.get(i.orderItemId) ?? 0) + i.quantity,
          );
        }
      }
    }
    const all = new Map(paid);
    for (const [k, v] of reserved) all.set(k, (all.get(k) ?? 0) + v);
    return { paid, reserved, all };
  }

  /** How a requested combo line resolves to the components of one combo. */
  private async comboResolver(tenantId: string, items: RequestedLine[]) {
    const ids = [...new Set(items.map((i) => i.productId))];
    const products = await this.prisma.product.findMany({
      where: { id: { in: ids }, tenantId, productType: "COMBO" },
      select: {
        id: true,
        comboGroups: {
          select: {
            id: true,
            minSelect: true,
            maxSelect: true,
            items: {
              select: {
                componentProductId: true,
                quantity: true,
                isDefault: true,
              },
            },
          },
        },
      },
    });
    const byId = new Map((products ?? []).map((p) => [p.id, p]));
    return (line: RequestedLine): string[] | null => {
      const groups = byId.get(line.productId)?.comboGroups;
      if (!groups?.length) return null;
      const chosen = line.comboSelections
        ? OrdersService.normalizeComboSelections(
            { groups } as never,
            line.comboSelections,
            line.quantity,
          )!
        : groups.flatMap((g) =>
            g.items
              .filter((i) => i.isDefault)
              .map((i) => ({
                groupId: g.id,
                componentProductId: i.componentProductId,
              })),
          );
      return chosen.flatMap((c) => {
        const item = groups
          .find((g) => g.id === c.groupId)
          ?.items.find((i) => i.componentProductId === c.componentProductId);
        return Array<string>(item?.quantity ?? 1).fill(c.componentProductId);
      });
    };
  }

  /** Stable row ids per edit, so a retried request is recognised. */
  private static editRowId(key: string, index: number): string {
    const h = createHash("sha256").update(`${key}:${index}`).digest("hex");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
  }

  /** One attempt; null when the bill changed while it was being priced. */
  private async updateOnce(
    scope: BranchScope,
    id: string,
    updateOrderDto: UpdateOrderDto,
    ctl: ControlInput,
  ) {
    // Check if order exists and belongs to scope
    const order = await this.findOne(scope, id);

    // Don't allow updates to paid or cancelled orders
    if (
      order.status === OrderStatus.PAID ||
      order.status === OrderStatus.CANCELLED
    ) {
      throw new BadRequestException(
        "Ödenmiş ya da iptal edilmiş adisyon değiştirilemez.",
      );
    }

    const editKey = updateOrderDto.idempotencyKey;
    if (
      editKey &&
      order.orderItems.some(
        (i) => i.id === OrdersService.editRowId(`${id}:${editKey}`, 0),
      )
    ) {
      return order; // the same request, sent again after a lost answer
    }

    const updateData: any = {
      notes: updateOrderDto.notes,
      customerName: updateOrderDto.customerName,
      ...(updateOrderDto.customerPhone
        ? { customerPhone: updateOrderDto.customerPhone }
        : {}),
      ...(updateOrderDto.deliveryAddress?.trim()
        ? { deliveryAddress: updateOrderDto.deliveryAddress.trim() }
        : {}),
    };

    const locks = await this.loadUnitLocks(this.prisma, id, scope.tenantId);
    let plan: OrderItemPlan | null = null;
    let newRows: any[] = [];
    let newChildren: any[] = [];

    if (updateOrderDto.items && updateOrderDto.items.length > 0) {
      const requested = updateOrderDto.items as RequestedLine[];
      plan = planOrderItems({
        stored: order.orderItems as unknown as StoredLine[],
        requested,
        lockedUnits: locks.all,
        baseItems: updateOrderDto.baseItems,
        resolveCombo: await this.comboResolver(scope.tenantId, requested),
      });

      let addedTotal = 0;
      let addedTax = 0;
      if (plan.additions.length > 0) {
        const priced = await this.priceNewLines(
          scope.tenantId,
          order.branchId ?? scope.branchId,
          plan.additions.map(
            ({ line, quantity }) =>
              ({ ...line, quantity }) as CreateOrderItemDto,
          ),
        );
        const ids = new Map<string, string>();
        newRows = priced.orderItems.map((row, i) => {
          const rowId = editKey
            ? OrdersService.editRowId(`${id}:${editKey}`, i)
            : randomUUID();
          if (row.id) ids.set(row.id, rowId);
          return { ...row, id: rowId };
        });
        newChildren = priced.comboChildren.map((c) => ({
          ...c,
          parentOrderItemId: ids.get(c.parentOrderItemId),
        }));
        addedTotal = priced.itemsTotal;
        addedTax = priced.totalTaxAmount;
      }

      const round2 = (n: number) => Math.round(n * 100) / 100;
      const keptMoney = plan.rows.flatMap((r) => [r, ...r.children]);
      const itemsTotal = round2(
        keptMoney.reduce((s, r) => s + r.subtotal, 0) + addedTotal,
      );
      const totalTaxAmount = round2(
        keptMoney.reduce((s, r) => s + r.taxAmount, 0) + addedTax,
      );
      const rawDiscount =
        updateOrderDto.discount !== undefined
          ? updateOrderDto.discount
          : Number(order.discount);
      // The discount is capped at the items total inside computeOrderCharges:
      // shrinking the bill could otherwise leave a discount larger than it.
      const guestCount =
        updateOrderDto.guestCount !== undefined
          ? updateOrderDto.guestCount
          : ((order as any).guestCount ?? null);
      const charges = computeOrderCharges({
        orderType: order.type,
        guestCount,
        itemsTotal,
        itemsTax: totalTaxAmount,
        discount: rawDiscount,
        settings: await this.loadChargeSettings(scope.tenantId),
        deliveryFee: (order as any).deliveryFee,
      });

      updateData.totalAmount = charges.totalAmount;
      updateData.discount = charges.discount;
      updateData.finalAmount = charges.finalAmount;
      updateData.taxAmount = charges.taxAmount;
      updateData.guestCount = guestCount;
      updateData.coverCharge = charges.coverCharge;
      updateData.serviceCharge = charges.serviceCharge;

      // New food on a bill the kitchen had finished: back to the kitchen.
      const toKitchen =
        newRows.some((r) => !r.held) || plan.rows.some((r) => r.fired);
      if (
        toKitchen &&
        (order.status === OrderStatus.READY ||
          order.status === OrderStatus.SERVED)
      ) {
        updateData.status = OrderStatus.PREPARING;
        updateData.preparingAt = new Date();
      }
    } else if (
      updateOrderDto.discount !== undefined ||
      updateOrderDto.guestCount !== undefined
    ) {
      // Discount and/or guest-count change without an item rewrite: re-run
      // the charges on the stored items total.
      const totalsDiscount =
        updateOrderDto.discount !== undefined
          ? updateOrderDto.discount
          : Number(order.discount);
      if (
        Number((order as any).coverCharge ?? 0) > 0 ||
        Number((order as any).serviceCharge ?? 0) > 0 ||
        Number((order as any).deliveryFee ?? 0) > 0 ||
        updateOrderDto.guestCount !== undefined
      ) {
        const oldCharges =
          Number((order as any).coverCharge ?? 0) +
          Number((order as any).serviceCharge ?? 0) +
          Number((order as any).deliveryFee ?? 0);
        const itemsTotal =
          Math.round((Number(order.totalAmount) - oldCharges) * 100) / 100;
        const settings = await this.loadChargeSettings(scope.tenantId);
        const rate = settings?.chargesTaxRate ?? 10;
        const oldChargesTax = includedTax(oldCharges, rate);
        const oldDiscountRatio =
          itemsTotal > 0 ? Number(order.discount) / itemsTotal : 0;
        // Stored items KDV before any discount.
        const itemsTax =
          oldDiscountRatio < 1
            ? (Number(order.taxAmount) - oldChargesTax) / (1 - oldDiscountRatio)
            : 0;
        const guestCount =
          updateOrderDto.guestCount !== undefined
            ? updateOrderDto.guestCount
            : ((order as any).guestCount ?? null);
        const charges = computeOrderCharges({
          orderType: order.type,
          guestCount,
          itemsTotal,
          itemsTax: Math.max(0, itemsTax),
          discount: totalsDiscount,
          settings,
          deliveryFee: (order as any).deliveryFee,
        });
        updateData.totalAmount = charges.totalAmount;
        updateData.discount = charges.discount;
        updateData.finalAmount = charges.finalAmount;
        updateData.taxAmount = charges.taxAmount;
        updateData.guestCount = guestCount;
        updateData.coverCharge = charges.coverCharge;
        updateData.serviceCharge = charges.serviceCharge;
      } else {
        // Discount-only update: cap the value here (cheap), but defer
        // the allocation + self-pay-intent guards to INSIDE the tx —
        // outside-tx reads can miss a webhook that lands between the
        // check and the write. The tx-scoped guards are in the
        // transaction body below.
        const totalAmountDec = new Prisma.Decimal(order.totalAmount);
        const rawDiscount = new Prisma.Decimal(updateOrderDto.discount ?? 0);
        const cappedDiscount = rawDiscount.gt(totalAmountDec)
          ? totalAmountDec
          : rawDiscount;
        updateData.discount = cappedDiscount;
        const newFinalAmount = totalAmountDec.sub(cappedDiscount);
        updateData.finalAmount = newFinalAmount;
        // Re-derive the (KDV-inclusive) tax proportionally — the other three
        // money paths (createInner, items-rewrite at 905-908, removeItem) all
        // recompute taxAmount after a discount; the discount-only branch used to
        // leave order.taxAmount stale, so the printed fiş showed KDV for the
        // pre-discount total. taxAmount scales linearly with the discounted
        // total (taxAmount/finalAmount = grossTax/totalAmount is constant), so
        // newTax = currentTax × newFinal/oldFinal — exact even when a discount
        // already existed (a flat (1−ratio) on the stored tax would double-count).
        const oldFinalAmount = new Prisma.Decimal(order.finalAmount);
        updateData.taxAmount = oldFinalAmount.gt(0)
          ? new Prisma.Decimal(order.taxAmount)
              .mul(newFinalAmount)
              .div(oldFinalAmount)
              .toDecimalPlaces(2)
          : new Prisma.Decimal(0);
      }
    }

    // İndirim / ikram / kalem silme kontrolü: diff the request against the
    // stored order and ask for a reason / approval before anything is written.
    const control = this.diffForControl(
      order,
      updateData,
      plan
        ? [
            ...plan.rows.map((r) => ({
              ...r,
              productId: r.source.productId,
            })),
            ...newRows,
          ]
        : undefined,
    );
    const updateDecision =
      this.orderControls && control.actions.length > 0
        ? await this.orderControls.authorize(scope, control.actions, ctl)
        : null;

    const before = OrdersService.editFingerprint(order, locks.all);
    const updatedOrder = await this.prisma.$transaction(async (tx) => {
      // Payments, QR payments and other edits take the same row lock.
      await tx.$queryRaw`
        SELECT id FROM orders WHERE id = ${id} AND "tenantId" = ${scope.tenantId} AND "branchId" = ${scope.branchId} FOR UPDATE
      `;
      const current = await tx.order.findFirst({
        where: { id, ...branchScope(scope) },
        include: {
          orderItems: true,
          payments: {
            where: { status: "COMPLETED" },
            select: { amount: true },
          },
        },
      });
      const locksNow = await this.loadUnitLocks(tx, id, scope.tenantId);
      if (
        !current ||
        OrdersService.editFingerprint(current, locksNow.all) !== before
      ) {
        return null;
      }

      if (updateData.finalAmount !== undefined) {
        this.assertMoneyEditAllowed(current, updateData, locksNow);
      }
      if (plan) await this.writeItemPlan(tx, id, plan, newRows, newChildren);

      return tx.order.update({
        where: { id },
        data: updateData,
        include: ORDER_DETAIL_INCLUDE,
      });
    });
    if (!updatedOrder) return null;

    if (updateDecision && this.orderControls) {
      for (const ev of control.events) {
        await this.orderControls.recordSafe(scope, updateDecision, {
          ...ev,
          orderId: order.id,
          orderNumber: order.orderNumber,
        });
      }
    }

    if (plan) {
      await this.syncStockAfterEdit(id, scope.tenantId, updatedOrder.branchId);
      this.sendEditToKitchen(scope.tenantId, updatedOrder, {
        addedIds: [
          ...newRows.filter((r) => !r.held).map((r) => r.id as string),
          ...updatedOrder.orderItems
            .filter((i) =>
              newRows.some((r) => !r.held && r.id === i.parentOrderItemId),
            )
            .map((i) => i.id),
          ...plan.rows
            .filter((r) => r.fired)
            .flatMap((r) => [r.id, ...r.children.map((c) => c.source.id)]),
        ],
        voided: plan.voided,
      });
    }

    // Always emit to kitchen via WebSocket when order is updated
    // This ensures KDS updates even when only discount/notes/customerName change
    this.kdsGateway.emitOrderUpdated(
      scope.tenantId,
      updatedOrder.branchId,
      updatedOrder,
    );

    // Mesh-side consumers (kds-routing, webhooks-outbound) see the change via
    // the outbox. Distinct event type so consumers can opt into "any update"
    // vs. "completion" vs. "cancellation" without parsing payload bodies.
    this.emitOrderEvent("order.updated.v1", updatedOrder);

    return updatedOrder;
  }

  /**
   * Money already collected (or being collected on a guest's phone) limits
   * what an edit may do to the total.
   */
  private assertMoneyEditAllowed(
    current: any,
    next: {
      totalAmount?: unknown;
      discount?: unknown;
      finalAmount?: unknown;
      coverCharge?: unknown;
      serviceCharge?: unknown;
    },
    locks: { paid: Map<string, number>; reserved: Map<string, number> },
  ) {
    const collected = (current.payments ?? []).reduce(
      (s: Prisma.Decimal, p: any) => s.add(p.amount),
      new Prisma.Decimal(0),
    );
    if (
      collected.gt(0) &&
      new Prisma.Decimal(next.finalAmount as any).lt(collected)
    ) {
      throw new ConflictException(
        `Bu adisyonda ${collected.toFixed(2)} tahsil edildi; toplam bunun altına inemez. Önce ödemeyi iade edin.`,
      );
    }
    const discountMoved = !new Prisma.Decimal(next.discount as any)
      .sub(current.discount)
      .abs()
      .lt("0.005");
    if (discountMoved && locks.paid.size > 0) {
      throw new ConflictException(
        "Bu adisyonda ürün bazlı ödeme alındı; indirim artık değiştirilemez. Önce ödemeyi iade edin.",
      );
    }
    // The amount on the guest's payment page is fixed; the price of the items
    // they are paying for may not move underneath it.
    if (locks.reserved.size > 0) {
      const factor = (o: any) => {
        const items = new Prisma.Decimal(o.totalAmount ?? current.totalAmount)
          .sub(o.coverCharge ?? current.coverCharge ?? 0)
          .sub(o.serviceCharge ?? current.serviceCharge ?? 0)
          .sub(current.deliveryFee ?? 0);
        return items.gt(0)
          ? new Prisma.Decimal(o.finalAmount).div(items)
          : new Prisma.Decimal(1);
      };
      if (factor(next).sub(factor(current)).abs().gt("0.0005")) {
        throw new ConflictException(
          "Bir misafir şu an telefonundan ödeme yapıyor. Ödeme bitince (en fazla 15 dakika) tekrar deneyin.",
        );
      }
    }
  }

  /** Write a planned edit: only the rows that changed are touched. */
  private async writeItemPlan(
    tx: Prisma.TransactionClient,
    orderId: string,
    plan: OrderItemPlan,
    newRows: any[],
    newChildren: any[],
  ) {
    for (const row of plan.rows) {
      if (!row.changed) continue;
      const src = row.source;
      const data = {
        quantity: row.quantity,
        notes: row.notes,
        held: row.held,
        course: row.course,
        isComplimentary: row.isComplimentary,
        unitPrice: row.unitPrice,
        modifierTotal: row.modifierTotal,
        subtotal: row.subtotal,
        taxAmount: row.taxAmount,
        listUnitPrice: row.listUnitPrice,
        ...(row.fired ? { firedAt: new Date() } : {}),
      };
      if (row.splitFrom) {
        await tx.orderItem.create({
          data: {
            ...data,
            id: row.id,
            orderId,
            productId: src.productId,
            status: src.status ?? "PENDING",
            weightGrams: src.weightGrams ?? null,
            taxRate: src.taxRate ?? 10,
            ...(src.createdAt ? { createdAt: src.createdAt } : {}),
            ...(src.modifiers?.length
              ? {
                  modifiers: {
                    create: src.modifiers.map((m) => ({
                      modifierId: m.modifierId,
                      quantity: m.quantity,
                      priceAdjustment: m.priceAdjustment as any,
                    })),
                  },
                }
              : {}),
          },
        });
      } else {
        await tx.orderItem.update({ where: { id: row.id }, data });
      }
      if (row.children.length > 0) {
        await tx.orderItem.updateMany({
          where: { id: { in: row.children.map((c) => c.source.id) } },
          data: {
            parentOrderItemId: row.id,
            held: row.held,
            course: row.course,
            ...(row.fired ? { firedAt: new Date() } : {}),
          },
        });
        for (const c of row.children) {
          if (c.subtotal === Number(c.source.subtotal)) continue;
          await tx.orderItem.update({
            where: { id: c.source.id },
            data: {
              unitPrice: c.subtotal,
              subtotal: c.subtotal,
              taxAmount: c.taxAmount,
            },
          });
        }
      }
    }
    if (plan.deletedIds.length > 0) {
      await tx.orderItem.deleteMany({
        where: { id: { in: plan.deletedIds }, orderId },
      });
    }
    for (const row of newRows) {
      await tx.orderItem.create({ data: { ...row, orderId } });
    }
    if (newChildren.length > 0) {
      await tx.orderItem.createMany({
        data: newChildren.map((c) => ({ ...c, orderId })),
      });
    }
  }

  /** Bring stock in line with an edited bill. Best effort, like a new order. */
  private async syncStockAfterEdit(
    orderId: string,
    tenantId: string,
    branchId: string,
  ) {
    try {
      await this.deductStockForOrder(orderId, tenantId);
    } catch (error: any) {
      this.logger.error(
        `Product stock sync failed for order ${orderId}: ${error.message}`,
      );
    }
    try {
      const result = await this.stockDeductionService?.syncForOrder(
        orderId,
        tenantId,
      );
      if (result?.lowStockAlerts?.length) {
        this.kdsGateway.emitLowStockAlert(
          tenantId,
          branchId,
          result.lowStockAlerts,
        );
      }
    } catch (error: any) {
      this.logger.error(
        `Ingredient sync failed for order ${orderId}: ${error.message}`,
      );
    }
  }

  /**
   * Print what an edit changed: the added lines, and an İPTAL line for food
   * that was taken off after its ticket went out.
   */
  private sendEditToKitchen(
    tenantId: string,
    order: any,
    change: {
      addedIds: string[];
      voided: Array<{ source: StoredLine; quantity: number }>;
    },
  ) {
    // The kitchen has not seen a bill that still waits for approval.
    if (order.status === OrderStatus.PENDING_APPROVAL) return;
    const voided = change.voided.filter((v) => !v.source.held);
    if (change.addedIds.length === 0 && voided.length === 0) return;
    try {
      const ticket = this.receiptSnapshotBuilder.buildKitchenTicketSnapshot({
        order: ReceiptSnapshotBuilder.toBuilderOrder(order),
        onlyItemIds: new Set(change.addedIds),
      });
      for (const v of voided) {
        ticket.items.push({
          name: `İPTAL: ${v.source.product?.name ?? ""}`.trim(),
          quantity: v.quantity,
          modifiers: [],
          notes: v.source.notes ?? null,
        });
      }
      this.kdsGateway.emitItemsFired(tenantId, order.branchId, {
        orderId: order.id,
        orderNumber: order.orderNumber,
        itemIds: change.addedIds,
        course: null,
        kitchenTicketSnapshot: ticket,
      });
    } catch (err) {
      this.logger.warn(
        `Failed to send edit ticket for order ${order.orderNumber}: ${(err as Error).message}`,
      );
    }
  }

  async updateStatus(
    scope: BranchScope,
    id: string,
    updateStatusDto: UpdateOrderStatusDto,
    ctl: ControlInput = {},
    via: "pos" | "kds" = "pos",
  ) {
    // A bill becomes PAID only by taking (or closing) its payment, never by
    // a status write: that would show money that was not collected.
    if (updateStatusDto.status === OrderStatus.PAID) {
      throw new BadRequestException(
        "Adisyon yalnızca ödeme alınarak kapatılabilir.",
      );
    }
    // İptal: reason + permission (or a manager's approval PIN) first.
    const cancelDecision: ControlDecision | null =
      updateStatusDto.status === OrderStatus.CANCELLED && this.orderControls
        ? await this.orderControls.authorize(
            scope,
            [{ permission: OrderPermission.ORDER_CANCEL, needsReason: true }],
            ctl,
          )
        : null;
    let cancelledFrom: {
      status: string;
      finalAmount: any;
      orderNumber: string;
    } | null = null;

    // Use transaction to prevent race conditions on status transitions
    const updatedOrder = await this.prisma.$transaction(async (tx) => {
      // Same lock as payments and edits: a cancel can not slip in between a
      // payment's check and its write.
      await tx.$queryRaw`
        SELECT id FROM orders WHERE id = ${id} AND "tenantId" = ${scope.tenantId} AND "branchId" = ${scope.branchId} FOR UPDATE
      `;
      // Check if order exists and belongs to scope (tenant + branch)
      const order = await tx.order.findFirst({
        where: { id, ...branchScope(scope) },
        include: {
          orderItems: { include: { product: true } },
          table: true,
        },
      });

      if (!order) {
        throw new NotFoundException("Adisyon bulunamadı.");
      }

      // Prevent status updates for orders awaiting approval (must use approve endpoint)
      if (
        order.requiresApproval &&
        order.status === OrderStatus.PENDING_APPROVAL
      ) {
        throw new BadRequestException("Sipariş onay bekliyor; önce onaylayın.");
      }

      // Validate state transition using state machine (STRICT mode)
      validateTransition(order.status as OrderStatus, updateStatusDto.status);

      // Money that was collected needs a refund trail before the bill can go:
      // cancelling would keep the guest's money on an order that never was.
      if (updateStatusDto.status === OrderStatus.CANCELLED) {
        const collected = await tx.payment.count({
          where: { orderId: id, status: "COMPLETED" },
        });
        if (collected > 0) {
          throw new ConflictException(
            "Bu adisyonda alınmış ödeme var. İptal etmeden önce ödemeyi iade edin.",
          );
        }
        await this.ensureNoInFlightSelfPayIntent(tx, id, scope.tenantId);
      }

      // Build update data with status timestamps
      const statusUpdateData: any = { status: updateStatusDto.status };
      if (updateStatusDto.status === OrderStatus.PREPARING)
        statusUpdateData.preparingAt = new Date();
      if (updateStatusDto.status === OrderStatus.READY)
        statusUpdateData.readyAt = new Date();
      if (updateStatusDto.status === OrderStatus.CANCELLED) {
        statusUpdateData.cancelledAt = new Date();
        if (cancelDecision) {
          statusUpdateData.cancelledById = cancelDecision.actor.id;
          statusUpdateData.cancelReason = cancelDecision.reason;
        }
        cancelledFrom = {
          status: order.status,
          finalAmount: order.finalAmount,
          orderNumber: order.orderNumber,
        };
      }

      // Conditional write: include the observed `order.status` in the
      // where filter so two concurrent transitions can't both pass the
      // (stale) validateTransition above and both write. Mirrors the
      // race-safe pattern in customers/loyalty.service.ts:50-107.
      const writeResult = await tx.order.updateMany({
        where: { id, status: order.status },
        data: statusUpdateData,
      });
      if (writeResult.count === 0) {
        throw new BadRequestException(
          "Adisyonun durumu bu arada değişti. Ekranı yenileyip tekrar deneyin.",
        );
      }
      const updated = await tx.order.findUniqueOrThrow({
        where: { id },
        include: {
          orderItems: { include: { product: true } },
          table: true,
        },
      });

      // Ensure table status is synced with order status
      if (updated.tableId) {
        const activeStatuses = [
          OrderStatus.PENDING,
          OrderStatus.PREPARING,
          OrderStatus.READY,
          OrderStatus.SERVED,
        ];

        if (activeStatuses.includes(updateStatusDto.status as OrderStatus)) {
          await tx.table.update({
            where: { id: updated.tableId },
            data: { status: TableStatus.OCCUPIED },
          });
        } else if (updateStatusDto.status === OrderStatus.CANCELLED) {
          await this.releaseTableIfIdle(tx, updated.tableId, id);
        }
      }

      return updated;
    });

    if (cancelDecision && cancelledFrom && this.orderControls) {
      const from = cancelledFrom as {
        status: string;
        finalAmount: any;
        orderNumber: string;
      };
      await this.orderControls.recordSafe(scope, cancelDecision, {
        type: OrderAuditType.CANCEL,
        orderId: id,
        orderNumber: from.orderNumber,
        amount: Number(from.finalAmount ?? 0),
        details: { previousStatus: from.status, via },
      });
    }

    // Reverse finished-good (Product.currentStock) deductions on cancellation —
    // symmetric with deductStockForOrder so a cancelled stockTracked sale
    // restores its units (idempotent; no-op when nothing was deducted).
    if (updateStatusDto.status === OrderStatus.CANCELLED) {
      try {
        await this.reverseProductStockForOrder(id, scope.tenantId);
      } catch (error: any) {
        this.logger.error(
          `Product stock reversal failed for cancelled order ${id}: ${error.message}`,
        );
      }
    }

    // Reverse ingredient deductions on cancellation
    if (
      updateStatusDto.status === OrderStatus.CANCELLED &&
      this.stockDeductionService
    ) {
      try {
        await this.stockDeductionService.reverseForOrder(id, scope.tenantId);
      } catch (error: any) {
        this.logger.error(
          `CRITICAL: Stock reversal failed for cancelled order ${id}. Manual stock adjustment may be needed. Error: ${error.message}`,
          error.stack,
        );
        this.kdsGateway.emitStockReversalFailed(
          scope.tenantId,
          updatedOrder.branchId,
          {
            orderNumber: updatedOrder.orderNumber,
            message: `Stock reversal failed for order ${updatedOrder.orderNumber}. Please verify inventory.`,
          },
        );
      }
    }

    // Auto-deduct ingredients on status change (respects deductOnStatus setting)
    if (
      this.stockDeductionService &&
      updateStatusDto.status !== OrderStatus.CANCELLED
    ) {
      try {
        const deductResult = await this.stockDeductionService.deductForOrder(
          id,
          scope.tenantId,
          updateStatusDto.status,
        );
        if (deductResult?.lowStockAlerts?.length > 0) {
          this.kdsGateway.emitLowStockAlert(
            scope.tenantId,
            updatedOrder.branchId,
            deductResult.lowStockAlerts,
          );
        }
      } catch (error: any) {
        this.logger.error(
          `Ingredient deduction failed for order ${id} on status ${updateStatusDto.status}: ${error.message}`,
          error.stack,
        );
      }
    }

    // Emit status change via WebSocket
    this.kdsGateway.emitOrderStatusChange(
      scope.tenantId,
      updatedOrder.branchId,
      id,
      updateStatusDto.status,
    );

    // Sync status to delivery platform (if applicable)
    this.deliveryStatusSync
      ?.syncStatusToPlatform(id, updateStatusDto.status)
      .catch((err) => {
        this.logger.error(
          `Delivery platform sync failed for order ${id}: ${err.message}`,
        );
      });

    // Send SMS to customer on key status changes
    if (updatedOrder.customerPhone && this.smsNotificationService) {
      if (updateStatusDto.status === OrderStatus.PREPARING) {
        this.smsNotificationService.notifyOrderPreparing(scope.tenantId, {
          customerPhone: updatedOrder.customerPhone,
          orderNumber: updatedOrder.orderNumber,
        });
      } else if (updateStatusDto.status === OrderStatus.READY) {
        this.smsNotificationService.notifyOrderReady(scope.tenantId, {
          customerPhone: updatedOrder.customerPhone,
          orderNumber: updatedOrder.orderNumber,
        });
      } else if (updateStatusDto.status === OrderStatus.CANCELLED) {
        this.smsNotificationService.notifyOrderCancelled(scope.tenantId, {
          customerPhone: updatedOrder.customerPhone,
          orderNumber: updatedOrder.orderNumber,
        });
      }
    }

    // Outbox emit with the matching event type so kds-routing can clear the
    // KDS screen on completion / cancellation. The mesh consumer subscribes
    // to all three (created/updated/completed/cancelled) and dispatches a
    // `clear_order` command on the terminal transitions.
    // SERVED is the kitchen-side end, so it is "completed" on the mesh; PAID
    // is emitted by the payment flow.
    const status = updateStatusDto.status as OrderStatus;
    const eventType =
      status === OrderStatus.SERVED
        ? "order.completed.v1"
        : status === OrderStatus.CANCELLED
          ? "order.cancelled.v1"
          : "order.updated.v1";
    this.emitOrderEvent(eventType as any, updatedOrder);

    return updatedOrder;
  }

  async remove(scope: BranchScope, id: string, ctl: ControlInput = {}) {
    // Check if order exists and belongs to scope
    const order = await this.findOne(scope, id);

    // Only allow deletion of pending or cancelled orders
    if (
      order.status !== OrderStatus.PENDING &&
      order.status !== OrderStatus.CANCELLED
    ) {
      throw new BadRequestException(
        "Yalnızca mutfağa düşmemiş ya da iptal edilmiş adisyon silinebilir.",
      );
    }

    // A payment (even a refunded one) is an accounting record; deleting the
    // order would take it along.
    const payments = await this.prisma.payment.count({
      where: { orderId: id },
    });
    if (payments > 0) {
      throw new ConflictException(
        "Bu adisyonda ödeme kaydı var, silinemez. Gerekirse iptal edin.",
      );
    }

    // Stock goes back first: afterwards there is no order left to read.
    if (order.status !== OrderStatus.CANCELLED) {
      await this.releaseStock(id, scope.tenantId);
    }

    // Compound WHERE: scope (tenantId, branchId) IDOR guard + status
    // still in the delete-eligible set. If a concurrent state change
    // (a waiter moves the order to PREPARING between our findOne and
    // this delete) the count=0 result tells us to refuse the delete
    // rather than dropping a now-active kitchen order on the floor.
    const result = await this.prisma.$transaction(async (tx) => {
      const deleted = await tx.order.deleteMany({
        where: {
          id,
          ...branchScope(scope),
          status: { in: [OrderStatus.PENDING, OrderStatus.CANCELLED] },
          payments: { none: {} },
        },
      });
      if (deleted.count > 0 && order.tableId) {
        await this.releaseTableIfIdle(tx, order.tableId, id);
      }
      return deleted;
    });
    if (result.count === 0) {
      await this.syncStockAfterEdit(id, scope.tenantId, order.branchId);
      throw new BadRequestException(
        "Adisyonun durumu bu arada değişti; silinemedi.",
      );
    }
    if (this.orderControls) {
      // ADMIN/MANAGER only (route roles) — no approval, but the deletion is
      // logged with a snapshot because the order row itself is gone.
      const decision = await this.orderControls.authorize(scope, [], ctl);
      await this.orderControls.recordSafe(scope, decision, {
        type: OrderAuditType.ORDER_DELETE,
        orderId: order.id,
        orderNumber: order.orderNumber,
        amount: Number(order.finalAmount ?? 0),
        details: {
          status: order.status,
          cancelReason: (order as any).cancelReason ?? null,
          lines: (order.orderItems ?? []).map((i: any) => ({
            name: i.product?.name,
            quantity: i.quantity,
            subtotal: Number(i.subtotal),
          })),
        },
      });
    }
    // Kitchen and other tills drop the ticket.
    this.kdsGateway.emitOrderStatusChange(
      scope.tenantId,
      order.branchId,
      id,
      OrderStatus.CANCELLED,
    );
    if (order.status !== OrderStatus.CANCELLED) {
      this.emitOrderEvent("order.cancelled.v1", order);
    }
    return { id };
  }

  /** Free the table when no other open bill sits on it. */
  private async releaseTableIfIdle(
    tx: Prisma.TransactionClient,
    tableId: string,
    exceptOrderId: string,
  ) {
    const others = await tx.order.count({
      where: {
        tableId,
        id: { not: exceptOrderId },
        status: {
          in: [
            OrderStatus.PENDING,
            OrderStatus.PREPARING,
            OrderStatus.READY,
            OrderStatus.SERVED,
          ],
        },
      },
    });
    if (others === 0) {
      await tx.table.update({
        where: { id: tableId },
        data: { status: TableStatus.AVAILABLE },
      });
    }
  }

  /** Give back all product and ingredient stock an order holds. */
  private async releaseStock(orderId: string, tenantId: string) {
    try {
      await this.reverseProductStockForOrder(orderId, tenantId);
      await this.stockDeductionService?.reverseForOrder(orderId, tenantId);
    } catch (error: any) {
      this.logger.error(
        `Stock release failed for order ${orderId}: ${error.message}`,
      );
    }
  }

  /**
   * Remove a single OrderItem from an open order — used when a waiter
   * needs to cancel ONE customer's unpaid line without touching the
   * other customers' already-recorded per-item payments.
   *
   * Rules:
   *  - Order must be open (not PAID / CANCELLED / requiresApproval pending).
   *  - The target item must have zero COMPLETED OrderItemPayment rows. If
   *    even one unit has been paid for, refund first.
   *  - On success, order totals (totalAmount / finalAmount / taxAmount)
   *    are recomputed from the surviving items so the rest of the bill
   *    settles cleanly. Discount stays put.
   */
  async removeItem(
    scope: BranchScope,
    orderId: string,
    itemId: string,
    ctl: ControlInput = {},
  ) {
    const voidDecision: ControlDecision | null = this.orderControls
      ? await this.orderControls.authorize(
          scope,
          [{ permission: OrderPermission.ITEM_VOID, needsReason: true }],
          ctl,
        )
      : null;
    const { updated, voided } = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM orders WHERE id = ${orderId} AND "tenantId" = ${scope.tenantId} AND "branchId" = ${scope.branchId} FOR UPDATE
      `;
      const order = await tx.order.findFirst({
        where: { id: orderId, ...branchScope(scope) },
        include: {
          orderItems: { include: { product: { select: { name: true } } } },
          payments: {
            where: { status: "COMPLETED" },
            select: { amount: true },
          },
        },
      });
      if (!order) {
        throw new NotFoundException("Adisyon bulunamadı.");
      }
      if (
        order.status === OrderStatus.PAID ||
        order.status === OrderStatus.CANCELLED
      ) {
        throw new BadRequestException(
          "Ödenmiş ya da iptal edilmiş adisyon değiştirilemez.",
        );
      }
      if (
        order.requiresApproval &&
        order.status === OrderStatus.PENDING_APPROVAL
      ) {
        throw new BadRequestException("Sipariş onay bekliyor; önce onaylayın.");
      }

      const item = order.orderItems.find((i) => i.id === itemId);
      if (!item) {
        throw new NotFoundException("Bu ürün adisyonda yok.");
      }

      // Combo integrity: a combo CHILD can't be removed alone (it would leave a
      // combo missing a component, silently sold below package price). Remove
      // the whole combo via its 0₺ parent instead. Removing the PARENT
      // cascade-deletes its children (self-relation onDelete: Cascade), so the
      // set actually removed is {parent} ∪ {its children} — the total recompute
      // MUST exclude all of them (the pre-fix `filter(i.id !== itemId)` still
      // counted the cascaded children → a ghost total charging a combo with no
      // backing rows).
      if ((item as any).parentOrderItemId) {
        throw new BadRequestException(
          "Kombo bileşeni tek başına kaldırılamaz — komboyu (ana satırı) kaldırın",
        );
      }
      const comboChildIds = order.orderItems
        .filter((i) => (i as any).parentOrderItemId === itemId)
        .map((i) => i.id);
      const removedIds = new Set<string>([itemId, ...comboChildIds]);

      // Last-item guard, combo-aware: refuse if removing this (combo or single)
      // line would leave the order with zero items — cancel it instead.
      if (order.orderItems.every((i) => removedIds.has(i.id))) {
        throw new BadRequestException(
          "Adisyondaki son ürün silinemez; bunun yerine adisyonu iptal edin.",
        );
      }

      const allocations = await tx.orderItemPayment.count({
        where: { orderItemId: { in: [...removedIds] } },
      });
      if (allocations > 0) {
        throw new ConflictException(PAID_UNITS_MESSAGE);
      }

      // Also block when any removed item is reserved by a PENDING self-pay
      // intent — deleting it would orphan the intent's itemsByOrder snapshot.
      for (const rid of removedIds) {
        await this.ensureNoInFlightSelfPayIntent(
          tx,
          orderId,
          scope.tenantId,
          rid,
        );
      }

      // Delete the parent — the cascade removes its children in the same tx.
      await tx.orderItem.delete({ where: { id: itemId } });
      // A combo's money sits on its children.
      const voidedValue = order.orderItems
        .filter((i) => removedIds.has(i.id))
        .reduce((s, i) => s + Number(i.subtotal), 0);
      if (voidDecision && this.orderControls && !item.isComplimentary) {
        await this.orderControls.record(tx, scope, voidDecision, {
          type: OrderAuditType.ITEM_VOID,
          orderId,
          orderNumber: order.orderNumber,
          amount: voidedValue,
          details: {
            lines: [
              {
                productId: item.productId,
                quantity: item.quantity,
                value: voidedValue,
              },
            ],
            orderStatus: order.status,
            itemStatus: item.status,
          },
        });
      }

      // Recompute totals from the surviving items (EXCLUDING the cascaded combo
      // children) so the order math stays self-consistent.
      const remaining = order.orderItems.filter((i) => !removedIds.has(i.id));
      const newTotal = remaining.reduce<Prisma.Decimal>(
        (s, i) => s.add(new Prisma.Decimal(i.subtotal)),
        new Prisma.Decimal(0),
      );
      const grossTax = remaining.reduce<Prisma.Decimal>(
        (s, i) => s.add(new Prisma.Decimal(i.taxAmount)),
        new Prisma.Decimal(0),
      );
      // Re-run kuver / servis ücreti on the surviving items; the discount
      // stays capped at the items total.
      const charges = computeOrderCharges({
        orderType: order.type,
        guestCount: (order as any).guestCount ?? null,
        itemsTotal: newTotal.toNumber(),
        itemsTax: grossTax.toNumber(),
        discount: new Prisma.Decimal(order.discount).toNumber(),
        settings: await this.loadChargeSettings(scope.tenantId),
        deliveryFee: (order as any).deliveryFee,
      });

      const collected = (order.payments ?? []).reduce(
        (s, p) => s.add(p.amount),
        new Prisma.Decimal(0),
      );
      if (collected.gt(0) && collected.gt(charges.finalAmount)) {
        throw new ConflictException(
          `Bu adisyonda ${collected.toFixed(2)} tahsil edildi; toplam bunun altına inemez. Önce ödemeyi iade edin.`,
        );
      }

      const updated = await tx.order.update({
        where: { id: orderId },
        data: {
          totalAmount: charges.totalAmount,
          discount: charges.discount,
          finalAmount: charges.finalAmount,
          taxAmount: charges.taxAmount,
          coverCharge: charges.coverCharge,
          serviceCharge: charges.serviceCharge,
        },
        include: ORDER_DETAIL_INCLUDE,
      });

      return { updated, voided: item as unknown as StoredLine };
    });

    await this.syncStockAfterEdit(orderId, scope.tenantId, updated.branchId);
    this.sendEditToKitchen(scope.tenantId, updated, {
      addedIds: [],
      voided: [{ source: voided, quantity: voided.quantity }],
    });
    this.kdsGateway.emitOrderUpdated(scope.tenantId, updated.branchId, updated);
    this.emitOrderEvent("order.updated.v1", updated);
    return updated;
  }

  // The StockMovement.reason marker that ties an OUT movement to its order.
  // StockMovement has no orderId column, so reverseProductStockForOrder keys
  // both its "did we deduct?" lookup and its idempotency on these strings.
  private static productDeductReason(orderNumber: string) {
    return `Order ${orderNumber}`;
  }
  private static productReverseReason(orderNumber: string) {
    return `Order ${orderNumber} reversal`;
  }

  /**
   * Take the order's stock-tracked products off the shelf. Safe to call any
   * number of times and after every edit: only the difference with what this
   * order already took is moved.
   */
  async deductStockForOrder(orderId: string, tenantId: string) {
    return this.syncProductStock(orderId, tenantId);
  }

  /** Put back everything this order still holds (cancel / refund / delete). */
  async reverseProductStockForOrder(orderId: string, tenantId: string) {
    return this.syncProductStock(orderId, tenantId, { release: true });
  }

  private async syncProductStock(
    orderId: string,
    tenantId: string,
    opts: { release?: boolean } = {},
  ) {
    return this.prisma.$transaction(async (tx) => {
      // The order lock serialises two syncs of the same order (cancel and
      // refund firing together, a double tap on "kaydet").
      await tx.$queryRaw`
        SELECT id FROM orders WHERE id = ${orderId} AND "tenantId" = ${tenantId} FOR UPDATE
      `;
      const order = await tx.order.findFirst({
        where: { id: orderId, tenantId },
        select: {
          id: true,
          orderNumber: true,
          status: true,
          userId: true,
          branchId: true,
          tenantId: true,
          orderItems: {
            select: { productId: true, quantity: true, weightGrams: true },
          },
        },
      });
      if (!order) throw new NotFoundException("Adisyon bulunamadı.");

      const deductReason = OrdersService.productDeductReason(order.orderNumber);
      const reverseReason = OrdersService.productReverseReason(
        order.orderNumber,
      );
      const target = new Map<string, Prisma.Decimal>();
      const holdsStock =
        !opts.release &&
        order.status !== OrderStatus.CANCELLED &&
        order.status !== OrderStatus.PENDING_APPROVAL;
      if (holdsStock) {
        for (const item of order.orderItems) {
          // A weighed line is sold by the kilo.
          const qty = new Prisma.Decimal(item.quantity).mul(
            item.weightGrams
              ? new Prisma.Decimal(item.weightGrams).div(1000)
              : 1,
          );
          target.set(
            item.productId,
            (target.get(item.productId) ?? new Prisma.Decimal(0)).add(qty),
          );
        }
      }
      const taken = new Map<string, Prisma.Decimal>();
      const movements = await tx.stockMovement.findMany({
        where: { tenantId, reason: { in: [deductReason, reverseReason] } },
        select: { productId: true, type: true, quantity: true },
      });
      for (const m of movements) {
        const signed = new Prisma.Decimal(m.quantity).mul(
          m.type === StockMovementType.OUT ? 1 : -1,
        );
        taken.set(
          m.productId,
          (taken.get(m.productId) ?? new Prisma.Decimal(0)).add(signed),
        );
      }

      // Fixed order, so two orders sharing products can not deadlock.
      const productIds = [
        ...new Set([...target.keys(), ...taken.keys()]),
      ].sort();
      for (const productId of productIds) {
        const delta = (target.get(productId) ?? new Prisma.Decimal(0)).sub(
          taken.get(productId) ?? 0,
        );
        if (delta.isZero()) continue;
        await tx.$queryRaw`
          SELECT id FROM products WHERE id = ${productId} FOR UPDATE
        `;
        const product = await tx.product.findUnique({
          where: { id: productId },
          select: { currentStock: true, stockTracked: true },
        });
        if (!product || !product.stockTracked) continue;
        const current = new Prisma.Decimal(product.currentStock);

        // Never negative and never throws: a sale that really happened must
        // not fail on a wrong count. Only what was physically there is
        // recorded, so giving it back later can not mint stock.
        const moved = delta.gt(0)
          ? Prisma.Decimal.min(Prisma.Decimal.max(current, 0), delta)
          : delta;
        if (delta.gt(moved)) {
          this.logger.warn(
            `Oversell on order ${order.orderNumber}: product ${productId} needs ${delta} but ${current} in stock`,
          );
        }
        if (moved.isZero()) continue;
        const next = current.sub(moved);
        await tx.product.update({
          where: { id: productId },
          data: {
            currentStock: next,
            // Flip availability only when the shelf empties or refills, so a
            // product the manager switched off by hand stays off.
            ...(next.lte(0) ? { isAvailable: false } : {}),
            ...(current.lte(0) && next.gt(0) ? { isAvailable: true } : {}),
          },
        });
        await tx.stockMovement.create({
          data: {
            type: moved.gt(0) ? StockMovementType.OUT : StockMovementType.IN,
            quantity: moved.abs(),
            reason: moved.gt(0) ? deductReason : reverseReason,
            productId,
            // Null for QR / online / delivery orders (no staff actor).
            userId: order.userId ?? null,
            tenantId: order.tenantId,
            branchId: order.branchId,
          },
        });
      }
    });
  }

  async approveOrder(scope: BranchScope, orderId: string) {
    const tenantId = scope.tenantId;
    const userId = scope.userId;
    // Find the order
    const order = await this.prisma.order.findFirst({
      where: {
        id: orderId,
        ...branchScope(scope),
      },
      include: {
        orderItems: {
          include: {
            product: true,
            modifiers: {
              include: {
                modifier: true,
              },
            },
          },
        },
      },
    });

    if (!order) {
      throw new NotFoundException("Adisyon bulunamadı.");
    }

    if (order.status !== OrderStatus.PENDING_APPROVAL) {
      throw new BadRequestException("Bu sipariş onay beklemiyor.");
    }

    // Compound WHERE on the original PENDING_APPROVAL status + scope.
    // Without it, two waiters racing Approve vs Reject from two tablets
    // could each pass the status check above against PENDING_APPROVAL,
    // then the loser (say, Reject which sets CANCELLED) writes first and
    // the winner's Approve overwrites — landing the order at PENDING
    // with cancelledAt set from the reject path. Corrupt state. v3.0.0
    // adds branchId to the compound so a cross-branch coercion of
    // orderId also fails the claim.
    const claim = await this.prisma.order.updateMany({
      where: {
        id: orderId,
        ...branchScope(scope),
        status: OrderStatus.PENDING_APPROVAL,
      },
      data: {
        status: OrderStatus.PENDING,
        requiresApproval: false,
        approvedAt: new Date(),
        approvedById: userId,
      },
    });
    if (claim.count === 0) {
      throw new BadRequestException(
        "Siparişin durumu bu arada değişti. Ekranı yenileyip tekrar deneyin.",
      );
    }
    const updatedOrder = await this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: {
        orderItems: {
          include: {
            product: true,
            modifiers: {
              include: {
                modifier: {
                  include: {
                    group: true,
                  },
                },
              },
            },
          },
        },
        table: true,
        approvedBy: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
          },
        },
      },
    });

    // Mark table as occupied if this order has a table
    if (updatedOrder.tableId) {
      await this.prisma.table.update({
        where: { id: updatedOrder.tableId },
        data: { status: TableStatus.OCCUPIED },
      });
    }

    // Decrement finished-good (Product.currentStock) for stockTracked products
    // on the QR/customer self-order channel — these orders are created via
    // CustomerOrdersService (not OrdersService.create, so the create-path
    // deduct never ran) and only reach a deductable state at approval. POS
    // orders are created directly as PENDING and never pass through here, so
    // there is no double-deduction; deductStockForOrder is idempotent anyway.
    // Best-effort: an inventory hiccup must never block the approval.
    try {
      await this.deductStockForOrder(orderId, tenantId);
    } catch (error: any) {
      this.logger.error(
        `Product stock deduction failed on approval for order ${orderId}: ${error.message}`,
      );
    }

    // Emit WebSocket events for real-time updates
    // Emit as new order for kitchen and POS systems
    this.kdsGateway.emitNewOrder(tenantId, updatedOrder.branchId, updatedOrder);
    this.mobilePush?.notifyBranch(
      "kitchenOrder",
      { tenantId, branchId: updatedOrder.branchId },
      {
        table: (updatedOrder as any).table?.number,
        items: (updatedOrder as any).orderItems?.length,
        orderNumber: updatedOrder.orderNumber,
      },
    );
    // Also emit update event for any listening clients
    this.kdsGateway.emitOrderUpdated(
      tenantId,
      updatedOrder.branchId,
      updatedOrder,
    );

    // CRITICAL: Notify customer if this is a QR menu order
    if (updatedOrder.sessionId) {
      this.kdsGateway.emitCustomerOrderApproved(
        updatedOrder.sessionId,
        updatedOrder,
      );
    }

    // Sync approval to delivery platform (accepts the order on the platform)
    this.deliveryStatusSync
      ?.syncStatusToPlatform(orderId, OrderStatus.PENDING)
      .catch((err) => {
        this.logger.error(
          `Delivery platform sync failed for order ${orderId}: ${err.message}`,
        );
      });

    // Send SMS to customer
    if (updatedOrder.customerPhone && this.smsNotificationService) {
      this.smsNotificationService.notifyOrderApproved(tenantId, {
        customerPhone: updatedOrder.customerPhone,
        orderNumber: updatedOrder.orderNumber,
      });
    }

    return updatedOrder;
  }

  /**
   * Sync all table statuses based on their active orders.
   * Tables with active orders (PENDING, PREPARING, READY, SERVED) should be OCCUPIED.
   * Tables with no active orders should be AVAILABLE (unless RESERVED).
   */
  async syncTableStatuses(scope: BranchScope) {
    const tenantId = scope.tenantId;
    const activeStatuses = [
      OrderStatus.PENDING,
      OrderStatus.PREPARING,
      OrderStatus.READY,
      OrderStatus.SERVED,
    ];

    // v3.0.0 — sync is now branch-scoped: an ADMIN/MANAGER kicking sync
    // for branch A only sees branch A tables and branch A active orders.
    // Pre-v3 this was tenant-wide; an admin clicking "sync" from one
    // branch would cascade into recomputing every branch's tables.
    const tables = await this.prisma.table.findMany({
      where: { ...branchScope(scope) },
      select: { id: true, number: true, status: true },
    });

    // Single aggregation query: count active orders per table (eliminates N+1)
    const activeOrderCounts = await this.prisma.order.groupBy({
      by: ["tableId"],
      where: {
        ...branchScope(scope),
        status: { in: activeStatuses },
        tableId: { not: null },
      },
      _count: { id: true },
    });

    const activeCountMap = new Map(
      activeOrderCounts.map((r) => [r.tableId, r._count.id]),
    );

    const updates: {
      tableId: string;
      tableNumber: string;
      oldStatus: string;
      newStatus: string;
    }[] = [];

    for (const table of tables) {
      // Skip reserved tables
      if (table.status === TableStatus.RESERVED) {
        continue;
      }

      const activeCount = activeCountMap.get(table.id) || 0;
      const expectedStatus =
        activeCount > 0 ? TableStatus.OCCUPIED : TableStatus.AVAILABLE;

      if (table.status !== expectedStatus) {
        await this.prisma.table.update({
          where: { id: table.id },
          data: { status: expectedStatus },
        });

        updates.push({
          tableId: table.id,
          tableNumber: table.number,
          oldStatus: table.status,
          newStatus: expectedStatus,
        });
      }
    }

    return {
      message: `Synced ${updates.length} table(s)`,
      updates,
    };
  }

  /**
   * Refuses to open a walk-in order on a table whose next reservation
   * (CONFIRMED) is either active right now or starts within
   * the next {@link RESERVATION_HOLD_WINDOW_MINUTES} minutes.
   *
   * Date math note: reservations store `date` as a Postgres DATE and
   * `startTime`/`endTime` as HH:mm strings. We can't filter the
   * combined timestamp at the DB layer without a join+cast, so the
   * query pulls today's + tomorrow's CONFIRMED rows for the
   * table and the comparison happens in JS. The result set is tiny
   * (one table × at most a handful of bookings per day) so this stays
   * O(small) regardless of overall reservation volume.
   */
  private async assertNoReservationOverlap(
    tenantId: string,
    tableId: string,
  ): Promise<void> {
    const now = new Date();
    // DATE columns compare as UTC midnight of the local calendar day.
    const today = new Date(
      Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()),
    );
    const tomorrow = new Date(today.getTime() + 86_400_000);

    const candidates = await this.prisma.reservation.findMany({
      where: {
        tenantId,
        tableId,
        date: { in: [today, tomorrow] },
        status: ReservationStatus.CONFIRMED,
      },
      select: {
        id: true,
        date: true,
        startTime: true,
        endTime: true,
        customerName: true,
      },
    });

    const windowEnd = new Date(
      now.getTime() + RESERVATION_HOLD_WINDOW_MINUTES * 60_000,
    );
    for (const r of candidates) {
      const [sh, sm] = r.startTime.split(":").map(Number);
      const [eh, em] = r.endTime.split(":").map(Number);
      const at = (h: number, m: number) =>
        new Date(
          r.date.getUTCFullYear(),
          r.date.getUTCMonth(),
          r.date.getUTCDate(),
          h,
          m,
        );
      const start = at(sh, sm);
      const end = at(eh, em);
      // 22:00-01:00 ends the next day.
      if (end <= start) end.setDate(end.getDate() + 1);

      // Currently in-window OR starts soon. The "ends after now" guard
      // skips reservations whose window has already closed but the
      // status hasn't been bumped to NO_SHOW yet — a stale CONFIRMED
      // shouldn't block service for the next sitting.
      if (end > now && start <= windowEnd) {
        throw new BadRequestException(
          `Bu masa için ${r.startTime} saatinde ${r.customerName} adına rezervasyon var. ` +
            `Sipariş açmadan önce rezervasyonu "seat" edin ya da iptal edin.`,
        );
      }
    }
  }
}
