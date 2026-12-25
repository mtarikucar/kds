import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  Inject,
  forwardRef,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomBytes } from "crypto";
import { PrismaService } from "../../../prisma/prisma.service";
import { PosSettingsService } from "../../pos-settings/pos-settings.service";
import { KdsGateway } from "../../kds/kds.gateway";
import { CustomersService } from "../../customers/customers.service";
import { CustomerSessionService } from "../../customers/customer-session.service";
import { StockDeductionService } from "../../stock-management/services/stock-deduction.service";
import { OutboxService } from "../../outbox/outbox.service";
import { randomUUID } from "crypto";
import {
  isCampaignActive,
  explodeComboLine,
  ComboCatalog,
  ComboValidationError,
} from "../../orders/services/combo-pricing";
import { captureSwallowedEmit } from "../../../common/observability/capture-swallowed-emit";
import { toIntCents } from "../../../common/money/to-int-cents";
import { CreateCustomerOrderDto } from "../dto/create-customer-order.dto";
import {
  CreateBillRequestDto,
  CreateWaiterRequestDto,
} from "../dto/waiter-request.dto";
import {
  OrderStatus,
  OrderType,
} from "../../../common/constants/order-status.enum";
import {
  calculateDistance,
  isLocationWithinRange,
  isValidCoordinates,
} from "../../../common/utils/geolocation.util";
import { BranchScope, branchScope } from "../../../common/scoping/branch-scope";
import { PriceRulesService } from "../../price-rules/price-rules.service";
import { ErrorCode } from "../../../common/interfaces/error-response.interface";
import { includedTax } from "../../orders/services/order-charges.calculator";
import { computeOnlineDeliveryFee } from "./online-delivery.util";
import { MobilePushService } from "../../mobile-push/mobile-push.service";

@Injectable()
export class CustomerOrdersService {
  private readonly logger = new Logger(CustomerOrdersService.name);

  constructor(
    private prisma: PrismaService,
    private posSettingsService: PosSettingsService,
    private kdsGateway: KdsGateway,
    private customersService: CustomersService,
    private customerSessionService: CustomerSessionService,
    @Optional()
    @Inject(forwardRef(() => StockDeductionService))
    private stockDeductionService?: StockDeductionService,
    // OutboxModule is @Global. Optional so unit tests construct the service
    // bare; when absent the durable emit no-ops and only the live kdsGateway
    // broadcast fires (the pre-v3 behaviour).
    @Optional()
    private outbox?: OutboxService,
    // Branch prices + happy hours (global module); absent in bare specs.
    @Optional()
    private readonly priceRules?: PriceRulesService,
    // Phone app notifications (global module); absent in bare specs.
    @Optional()
    private readonly mobilePush?: MobilePushService,
  ) {}

  /**
   * Durable order.created.v1 emit for a customer (QR) order. Customer orders
   * are created directly here (not via OrdersService), so without this they
   * fire ONLY the ephemeral kdsGateway broadcast — missing both replay and
   * the kds-routing physical-device fan-out that normal orders get. Best-effort
   * (matches OrdersService.emitOrderEvent): the live UI broadcast is the
   * fast-path; this is the durable backstop.
   */
  private emitOrderCreated(order: any): void {
    if (!this.outbox) return;
    this.outbox
      .append({
        type: "order.created.v1",
        tenantId: order?.tenantId,
        payload: {
          orderId: order?.id,
          tenantId: order?.tenantId,
          branchId: order?.branchId ?? null,
          tableId: order?.tableId ?? null,
          status: order?.status,
          totalCents: toIntCents(order?.finalAmount),
        },
      })
      .catch(
        captureSwallowedEmit(this.logger, {
          module: "customer-orders",
          op: "order.created.v1",
        }),
      );
  }

  private generateOrderNumber(): string {
    const timestamp = Date.now().toString(36).toUpperCase();
    const random = randomBytes(4).toString("hex").toUpperCase();
    return `ORD-${timestamp}-${random}`;
  }

  // ========================================
  // CUSTOMER ORDERS
  // ========================================

  /**
   * `opts.kiosk`: the order comes from a staff-installed self-order kiosk
   * (a first-party screen). The venue chose to run it, so the QR-menu
   * switches (customer ordering, tableless mode) don't gate it.
   */
  async createOrder(
    dto: CreateCustomerOrderDto,
    opts: { kiosk?: boolean } = {},
  ) {
    // tenantId is resolved from the server-trusted session record, never
    // from the request body — mirrors the customer-public controller fix.
    const session = await this.customerSessionService.requireSession(
      dto.sessionId,
    );
    const tenantId = session.tenantId;

    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        id: true,
        latitude: true,
        longitude: true,
        locationRadius: true,
        status: true,
      },
    });
    if (!tenant) throw new NotFoundException("Tenant not found");
    if (tenant.status !== "ACTIVE")
      throw new ForbiddenException("Tenant is not active");

    const posSettings = await this.posSettingsService.findByTenant(tenantId);
    if (!posSettings.enableCustomerOrdering && !opts.kiosk) {
      throw new ForbiddenException(
        "Customer ordering is currently disabled. Please contact staff to place your order.",
      );
    }

    // Kendi online paket siparişi: the guest is at home, so no table and no
    // geofence; name, phone and address are required instead.
    const isDelivery = dto.type === OrderType.DELIVERY && !opts.kiosk;
    // Online gel-al: same "guest is not at a table" shape as delivery, minus
    // the address. Stored as a TAKEAWAY order with the guest's name/phone.
    const isPickup = dto.fulfillment === "PICKUP" && !opts.kiosk && !isDelivery;
    if (isPickup) {
      if (!posSettings.enableOnlinePickup) {
        throw new ForbiddenException(
          "Bu işletme şu an online gel-al siparişi almıyor.",
        );
      }
      if (dto.tableId) {
        throw new BadRequestException("Gel-al siparişte masa seçilmez.");
      }
      if (!dto.customerPhone || (dto.customerName ?? "").trim().length < 2) {
        throw new BadRequestException(
          "Gel-al sipariş için ad ve telefon gerekli.",
        );
      }
    }
    if (isDelivery) {
      if (!posSettings.enableOnlineDelivery) {
        throw new ForbiddenException(
          "Bu işletme şu an online paket sipariş almıyor.",
        );
      }
      if (dto.tableId) {
        throw new BadRequestException("Paket siparişte masa seçilmez.");
      }
      if (
        !dto.customerPhone ||
        (dto.customerName ?? "").trim().length < 2 ||
        (dto.deliveryAddress ?? "").trim().length < 10
      ) {
        throw new BadRequestException(
          "Paket sipariş için ad, telefon ve açık adres gerekli.",
        );
      }
      // Teslimat alanı: only enforceable when the restaurant's own map
      // location is on file; the settings screen says so.
      const radiusKm = Number(posSettings.onlineDeliveryRadiusKm ?? 0);
      if (
        radiusKm > 0 &&
        isValidCoordinates(tenant.latitude, tenant.longitude)
      ) {
        if (!isValidCoordinates(dto.latitude, dto.longitude)) {
          throw new BadRequestException({
            statusCode: 400,
            error: "Delivery Location Required",
            errorCode: ErrorCode.DELIVERY_LOCATION_REQUIRED,
            message:
              "Teslimat alanını kontrol etmek için teslimat konumunu paylaşın.",
          });
        }
        const distanceKm =
          calculateDistance(
            dto.latitude!,
            dto.longitude!,
            tenant.latitude!,
            tenant.longitude!,
          ) / 1000;
        if (distanceKm > radiusKm) {
          throw new BadRequestException({
            statusCode: 400,
            error: "Delivery Out Of Zone",
            errorCode: ErrorCode.DELIVERY_OUT_OF_ZONE,
            deliveryZone: {
              distanceKm: Math.round(distanceKm * 10) / 10,
              radiusKm,
            },
            message: `Bu adres teslimat alanı dışında (${(Math.round(distanceKm * 10) / 10).toFixed(1)} km, sınır ${radiusKm} km).`,
          });
        }
      }
    }

    if (
      !isDelivery &&
      !isPickup &&
      isValidCoordinates(tenant.latitude, tenant.longitude)
    ) {
      if (!isValidCoordinates(dto.latitude, dto.longitude)) {
        // A guest reads this on their own phone, in their own language. The
        // object body carries the machine-readable code the SPA localizes
        // (errors:apiCodes.*); the Turkish prose stays only as the fallback
        // for clients that don't know the code yet.
        throw new BadRequestException({
          statusCode: 400,
          error: "Location Required",
          errorCode: ErrorCode.LOCATION_REQUIRED,
          message:
            "Konum bilgisi gerekli. Lütfen tarayıcı konum iznini etkinleştirin.",
        });
      }
      const locationCheck = isLocationWithinRange(
        dto.latitude!,
        dto.longitude!,
        tenant.latitude!,
        tenant.longitude!,
        tenant.locationRadius,
      );
      if (!locationCheck.isWithinRange) {
        throw new BadRequestException({
          statusCode: 400,
          error: "Location Out Of Range",
          errorCode: ErrorCode.LOCATION_OUT_OF_RANGE,
          // The pre-code message spelled out the distance and the radius, and
          // that is the only part of the refusal a guest can act on ("walk
          // 40m" vs "you are in the wrong city"). Ship the numbers as data so
          // a localized string can say it too, instead of losing them the
          // moment the client stops rendering the Turkish sentence.
          geofence: {
            distanceMeters: locationCheck.distance,
            radiusMeters: tenant.locationRadius,
          },
          message: `Sipariş vermek için restoran konumunda olmanız gerekiyor. Mevcut mesafe: ${locationCheck.distance}m (maksimum: ${tenant.locationRadius}m)`,
        });
      }
    }

    // v3.0.0 — every Order is branch-scoped. With a tableId we read
    // table.branchId; for tableless mode we fall back to the tenant's
    // first active branch (the "main counter" for single-branch
    // tenants; multi-branch tenants who enable tableless mode in
    // practice configure one specific branch per QR menu URL).
    let orderType: OrderType;
    let branchId: string;
    if (dto.tableId) {
      const table = await this.prisma.table.findFirst({
        where: { id: dto.tableId, tenantId },
        select: { id: true, branchId: true },
      });
      if (!table) throw new NotFoundException("Table not found");
      orderType = dto.type || OrderType.DINE_IN;
      branchId = table.branchId;
    } else {
      if (
        !posSettings.enableTablelessMode &&
        !opts.kiosk &&
        !isDelivery &&
        !isPickup
      ) {
        throw new BadRequestException(
          "Tableless ordering is not enabled. Please scan a table QR code to place your order.",
        );
      }
      orderType = isPickup ? OrderType.TAKEAWAY : dto.type || OrderType.COUNTER;
      // A branch-bound caller (e.g. a partner display screen) can pin the
      // branch explicitly. Validate it belongs to the tenant + is active
      // (tenant-scoped, so no cross-tenant routing); otherwise fall back to
      // the tenant's first active branch. Without this, a tableless screen
      // installed at a non-first branch silently writes orders to the OLDEST
      // branch (wrong KDS/stock/revenue) on multi-branch tenants.
      if (dto.branchId) {
        const bound = await this.prisma.branch.findFirst({
          where: { id: dto.branchId, tenantId, status: "active" },
          select: { id: true },
        });
        if (!bound) {
          throw new BadRequestException(
            "Invalid or inactive branch for this tenant.",
          );
        }
        branchId = bound.id;
      } else {
        const mainBranch = await this.prisma.branch.findFirst({
          where: { tenantId, status: "active" },
          orderBy: { createdAt: "asc" },
          select: { id: true },
        });
        if (!mainBranch) {
          throw new BadRequestException(
            "Tenant has no active branch — cannot accept tableless orders.",
          );
        }
        branchId = mainBranch.id;
      }
    }

    const priced = await this.validateAndCalculateItems(
      dto.items,
      tenantId,
      branchId,
    );

    const totalAmount = priced.totalAmount;
    if (
      isDelivery &&
      totalAmount.lessThan(posSettings.onlineDeliveryMinOrder ?? 0)
    ) {
      throw new BadRequestException(
        `Paket sipariş için en az ${new Prisma.Decimal(
          posSettings.onlineDeliveryMinOrder,
        ).toFixed(2)} TL'lik sipariş gerekli.`,
      );
    }
    const discount = new Prisma.Decimal(0);
    // Teslimat ücreti (flat, KDV-inclusive), waived above the free-delivery
    // basket. Folded into the order totals the same way kuver/servis are.
    const deliveryFee = isDelivery
      ? computeOnlineDeliveryFee(
          totalAmount.toNumber(),
          posSettings.onlineDeliveryFee,
          posSettings.onlineDeliveryFreeOver,
        )
      : 0;
    const grandTotal = totalAmount.add(deliveryFee);
    const finalAmount = grandTotal.sub(discount);
    // QR rail now persists per-order KDV (was 0 → Z-report undercounted QR).
    const taxAmount = new Prisma.Decimal(priced.totalTaxAmount).add(
      includedTax(deliveryFee, posSettings.chargesTaxRate ?? 10),
    );

    // A guest who opened their stamp card (or identified) in this visit is
    // already linked to the session; their order counts towards that card.
    // Otherwise a phone typed for delivery/pickup finds/creates the customer
    // (the phone itself stays on the order as its contact either way).
    let customerId: string | null = (session as any).customerId ?? null;
    if (!customerId && dto.customerPhone) {
      const customer = await this.customersService.findOrCreateByPhone(
        dto.customerPhone,
        tenantId,
      );
      customerId = customer.id;
    }

    const orderInclude = {
      orderItems: {
        include: {
          product: true,
          modifiers: {
            include: { modifier: { include: { group: true } } },
          },
        },
      },
      table: true,
    } satisfies Prisma.OrderInclude;

    const maxAttempts = 3;
    let lastErr: unknown;
    let createdOrder;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const orderNumber = this.generateOrderNumber();
      try {
        const createData: any = {
          orderNumber,
          tenantId,
          branchId,
          tableId: dto.tableId || null,
          sessionId: dto.sessionId,
          customerPhone: dto.customerPhone,
          customerId,
          status: OrderStatus.PENDING_APPROVAL,
          requiresApproval: true,
          type: orderType,
          totalAmount: grandTotal,
          deliveryFee,
          discount,
          finalAmount,
          taxAmount,
          notes: dto.notes,
          ...(isDelivery
            ? {
                customerName: dto.customerName!.trim(),
                deliveryAddress: dto.deliveryAddress!.trim(),
              }
            : {}),
          ...(isPickup ? { customerName: dto.customerName!.trim() } : {}),
          orderItems: { create: priced.topLevel },
        };
        if (priced.comboChildren.length === 0) {
          createdOrder = await this.prisma.order.create({
            data: createData,
            include: orderInclude,
          });
        } else {
          // Combos: children need orderId + parentOrderItemId, so create the
          // order + top-level rows, then createMany children atomically.
          createdOrder = await this.prisma.$transaction(async (tx) => {
            const o = await tx.order.create({ data: createData });
            await tx.orderItem.createMany({
              data: priced.comboChildren.map((c) => ({
                ...c,
                orderId: o.id,
              })),
            });
            return tx.order.findUniqueOrThrow({
              where: { id: o.id },
              include: orderInclude,
            });
          });
        }
        break;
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
    if (!createdOrder) {
      this.logger.error(`Order number allocation failed: ${lastErr}`);
      throw new ConflictException(
        "Could not allocate an order number — please retry",
      );
    }

    // Durable backstop first (replay + kds-routing device fan-out), then the
    // ephemeral live-UI broadcast.
    this.emitOrderCreated(createdOrder);
    // emitNewOrderWithCustomer(tenantId, branchId, order, sessionId?). The
    // branchId arg was previously omitted, so `createdOrder` bound to branchId
    // and the sessionId arg was undefined — the kitchen broadcast hit the
    // wrong room and customer:order-created never fired. branchId is resolved
    // above and in scope here.
    this.kdsGateway.emitNewOrderWithCustomer(
      tenantId,
      branchId,
      createdOrder,
      dto.sessionId,
    );
    this.mobilePush?.notifyBranch(
      "orderToApprove",
      { tenantId, branchId },
      {
        table: createdOrder.table?.number,
        items: createdOrder.orderItems?.length,
        orderNumber: createdOrder.orderNumber,
      },
    );

    // Customer orders start in PENDING_APPROVAL — stock is not deducted until
    // staff approve via OrdersService.approveOrder. We still emit a low-stock
    // signal if the tenant has configured deduction at an earlier status.
    if (this.stockDeductionService) {
      try {
        const deductResult = await this.stockDeductionService.deductForOrder(
          createdOrder.id,
          tenantId,
          OrderStatus.PENDING_APPROVAL,
        );
        if (deductResult?.lowStockAlerts?.length) {
          this.kdsGateway.emitLowStockAlert(
            tenantId,
            branchId,
            deductResult.lowStockAlerts,
          );
        }
      } catch (err: any) {
        this.logger.error(
          `Stock deduction (PENDING_APPROVAL) failed for order ${createdOrder.orderNumber}: ${err.message}`,
          err.stack,
        );
      }
    }

    return createdOrder;
  }

  async getSessionOrders(sessionId: string) {
    const session = await this.customerSessionService.requireSession(sessionId);
    return this.prisma.order.findMany({
      where: { sessionId, tenantId: session.tenantId },
      include: {
        orderItems: {
          include: {
            product: true,
            modifiers: { include: { modifier: { include: { group: true } } } },
          },
        },
        table: true,
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
  }

  async getOrderById(orderId: string, sessionId: string) {
    const session = await this.customerSessionService.requireSession(sessionId);
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, sessionId, tenantId: session.tenantId },
      include: {
        orderItems: {
          include: {
            product: true,
            modifiers: { include: { modifier: { include: { group: true } } } },
          },
        },
        table: true,
        approvedBy: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    if (!order) throw new NotFoundException("Order not found");
    return order;
  }

  // ========================================
  // WAITER REQUESTS
  // ========================================

  async createWaiterRequest(dto: CreateWaiterRequestDto) {
    const session = await this.customerSessionService.requireSession(
      dto.sessionId,
    );
    const tenantId = session.tenantId;

    // v3.0.0 — derive branchId from the table the request is bound
    // to (always set in the QR-scan flow). If a future caller lands
    // here without a tableId the request would be ambiguous between
    // multiple branches, so we refuse rather than silently picking
    // one — keeps the WaiterRequest stream branch-correct.
    let branchId: string;
    if (dto.tableId) {
      const table = await this.prisma.table.findFirst({
        where: { id: dto.tableId, tenantId },
        select: { id: true, branchId: true },
      });
      if (!table) throw new NotFoundException("Table not found");
      branchId = table.branchId;
    } else {
      throw new BadRequestException(
        "tableId is required to call a waiter — request is otherwise ambiguous across branches.",
      );
    }

    // Dedup. The earlier version ANDed `status active` with `createdAt
    // recent`, which broke the common case: a still-PENDING waiter
    // request older than 60s would fail the AND, and the next customer
    // tap would create a SECOND active row — the POS tray ended up with
    // two open requests for the same table and the staff acknowledged
    // both. Switch to OR so:
    //   - any PENDING/ACKNOWLEDGED row dedupes regardless of age, AND
    //   - any row (incl. COMPLETED) in the last 60s also dedupes,
    //     throttling re-requests right after a waiter just finished one.
    // Mirrors createBillRequest below.
    const oneMinAgo = new Date(Date.now() - 60_000);
    const existing = await this.prisma.waiterRequest.findFirst({
      where: {
        sessionId: dto.sessionId,
        tenantId,
        OR: [
          { status: { in: ["PENDING", "ACKNOWLEDGED"] } },
          { createdAt: { gte: oneMinAgo } },
        ],
      },
      include: { table: true },
    });
    if (existing) return existing;

    // v2.8.98 — wrap the create in a P2002 catch. The partial unique
    // index `waiter_requests_session_active_uniq` (sessionId, tenantId)
    // WHERE status='PENDING' closes the last race window that the
    // findFirst+create pair leaves open: two customer taps landing
    // millisecond-apart both pass the pre-check, both call .create(),
    // and the DB index rejects the loser. Return the winner's row so
    // the caller still gets a 200.
    let waiterRequest;
    try {
      waiterRequest = await this.prisma.waiterRequest.create({
        data: {
          tenantId,
          branchId,
          tableId: dto.tableId || null,
          sessionId: dto.sessionId,
          message: dto.message,
          status: "PENDING",
        },
        include: { table: true },
      });
    } catch (err: any) {
      if (err?.code === "P2002") {
        const winner = await this.prisma.waiterRequest.findFirst({
          where: { sessionId: dto.sessionId, tenantId, status: "PENDING" },
          include: { table: true },
        });
        if (winner) return winner;
      }
      throw err;
    }

    this.kdsGateway.emitWaiterRequest(
      tenantId,
      waiterRequest.branchId,
      waiterRequest,
    );
    this.mobilePush?.notifyBranch(
      "waiterCall",
      { tenantId, branchId: waiterRequest.branchId },
      { table: waiterRequest.table?.number },
    );
    return waiterRequest;
  }

  async getSessionWaiterRequests(sessionId: string) {
    const session = await this.customerSessionService.requireSession(sessionId);
    return this.prisma.waiterRequest.findMany({
      where: { sessionId, tenantId: session.tenantId },
      include: {
        table: true,
        acknowledgedBy: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
  }

  async getActiveWaiterRequests(scope: BranchScope) {
    // Iter-86: cap matches the per-session listings above (50 is plenty
    // for any single dashboard tick on an event-night tenant; 200 here
    // gives headroom for a large chain summary while still bounding
    // the payload + PII surface).
    //
    // v3 branch-scope: fence on (tenantId, branchId) — a previous
    // tenant-only filter leaked every branch's active requests into
    // each branch dashboard.
    return this.prisma.waiterRequest.findMany({
      where: {
        ...branchScope(scope),
        status: { in: ["PENDING", "ACKNOWLEDGED"] },
      },
      include: {
        table: true,
        acknowledgedBy: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
      orderBy: { createdAt: "asc" },
      take: 200,
    });
  }

  async acknowledgeWaiterRequest(
    id: string,
    userId: string,
    scope: BranchScope,
  ) {
    // v3 branch-scope: the updateMany fence is (id, tenantId, branchId)
    // so a request id belonging to another branch is never acted on —
    // updateMany simply matches zero rows and we surface the same
    // "not found" error a stranger id would get.
    const result = await this.prisma.waiterRequest.updateMany({
      where: { id, ...branchScope(scope), status: "PENDING" },
      data: {
        status: "ACKNOWLEDGED",
        acknowledgedById: userId,
        acknowledgedAt: new Date(),
      },
    });
    if (result.count !== 1) {
      throw new BadRequestException(
        "Waiter request not found or already acknowledged",
      );
    }
    const updated = await this.prisma.waiterRequest.findFirstOrThrow({
      where: { id, ...branchScope(scope) },
      include: {
        table: true,
        acknowledgedBy: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
    });
    this.kdsGateway.emitWaiterRequestUpdated(
      scope.tenantId,
      updated.branchId,
      updated,
    );
    return updated;
  }

  async completeWaiterRequest(id: string, userId: string, scope: BranchScope) {
    // v3 branch-scope: every read/write below is fenced on
    // (tenantId, branchId) so a cross-branch id is treated as not found.
    const request = await this.prisma.waiterRequest.findFirst({
      where: { id, ...branchScope(scope) },
    });
    if (!request) throw new NotFoundException("Waiter request not found");
    if (request.status === "COMPLETED") {
      throw new BadRequestException("Waiter request is already completed");
    }

    // Iter-86: complete with TWO disjoint updateMany predicates so a
    // race between the findFirst snapshot above and the write below
    // cannot corrupt the acknowledger audit trail.
    //
    // Pre-fix shape used a single `acknowledgedById: request.ack || userId`
    // — if a concurrent acknowledgeWaiterRequest call landed between
    // the read and the write, our null snapshot OR'd to userId,
    // overwriting the actual acknowledger's id with the completer's.
    // The row then claimed "acknowledged by the completer" forever
    // even though the real acknowledger was someone else.
    //
    // Both updateMany calls scope to a STATUS predicate, so they
    // never both match. The whole pair runs inside one $transaction
    // — racer either sees PENDING (branch 1 wins) or ACKNOWLEDGED
    // (branch 2 wins, preserves existing ack metadata) but never
    // overwrites a non-null acknowledger.
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      // Branch 1: row was still PENDING — complete + stamp the ack
      // metadata from this user (the completer is implicitly also
      // the acknowledger when nobody acknowledged separately).
      const fromPending = await tx.waiterRequest.updateMany({
        where: { id, ...branchScope(scope), status: "PENDING" },
        data: {
          status: "COMPLETED",
          completedAt: now,
          acknowledgedById: userId,
          acknowledgedAt: now,
        },
      });
      if (fromPending.count === 1) return;

      // Branch 2: someone already acknowledged — just close it. Do
      // NOT touch acknowledgedById / acknowledgedAt; that is the
      // load-bearing change.
      const fromAcked = await tx.waiterRequest.updateMany({
        where: { id, ...branchScope(scope), status: "ACKNOWLEDGED" },
        data: { status: "COMPLETED", completedAt: now },
      });
      if (fromAcked.count !== 1) {
        throw new BadRequestException(
          "Waiter request not found or already completed",
        );
      }
    });

    const updated = await this.prisma.waiterRequest.findFirstOrThrow({
      where: { id, ...branchScope(scope) },
      include: {
        table: true,
        acknowledgedBy: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
    });
    this.kdsGateway.emitWaiterRequestUpdated(
      scope.tenantId,
      updated.branchId,
      updated,
    );
    return updated;
  }

  // ========================================
  // BILL REQUESTS
  // ========================================

  async createBillRequest(dto: CreateBillRequestDto) {
    const session = await this.customerSessionService.requireSession(
      dto.sessionId,
    );
    const tenantId = session.tenantId;
    // Puanla ödeme needs to know whose points: the guest must have
    // identified with their phone in this session.
    if (dto.paymentMethod === "POINTS" && !session.customerId) {
      throw new BadRequestException(
        "Puanla ödemek için önce telefon numaranızla giriş yapın.",
      );
    }

    let branchId: string;
    if (dto.tableId) {
      const table = await this.prisma.table.findFirst({
        where: { id: dto.tableId, tenantId },
        select: { id: true, branchId: true },
      });
      if (!table) throw new NotFoundException("Table not found");
      branchId = table.branchId;
    } else {
      throw new BadRequestException(
        "tableId is required to request the bill — request is otherwise ambiguous across branches.",
      );
    }

    // Coalesce: returning a PENDING/ACKNOWLEDGED row covers the common
    // "waiter hasn't gotten to me yet" case (ANY age — a slow staff
    // member shouldn't open the door to dup rows). The second OR clause
    // catches the "immediately after COMPLETED" tap-spam case with a
    // 60s throttle window. createWaiterRequest above uses the same
    // shape — see the comment block there for the bug that motivated
    // OR over AND.
    const oneMinAgo = new Date(Date.now() - 60_000);
    const existing = await this.prisma.billRequest.findFirst({
      where: {
        sessionId: dto.sessionId,
        tenantId,
        OR: [
          { status: { in: ["PENDING", "ACKNOWLEDGED"] } },
          { createdAt: { gte: oneMinAgo } },
        ],
      },
      include: { table: true },
    });
    if (existing) {
      // Guest changed their mind ("actually, card"): update the open
      // request so the waiter brings the right thing.
      if (
        dto.paymentMethod &&
        existing.paymentMethod !== dto.paymentMethod &&
        (existing.status === "PENDING" || existing.status === "ACKNOWLEDGED")
      ) {
        const updated = await this.prisma.billRequest.update({
          where: { id: existing.id },
          data: { paymentMethod: dto.paymentMethod },
          include: { table: true },
        });
        const [enriched] = await this.withPointsCustomer([updated], tenantId);
        this.kdsGateway.emitBillRequestUpdated(
          tenantId,
          updated.branchId,
          enriched,
        );
        return enriched;
      }
      return existing;
    }

    // v2.8.98 — see createWaiterRequest above; same partial-unique
    // race close (bill_requests_session_active_uniq).
    let billRequest;
    try {
      billRequest = await this.prisma.billRequest.create({
        data: {
          tenantId,
          branchId,
          tableId: dto.tableId || null,
          sessionId: dto.sessionId,
          paymentMethod: dto.paymentMethod ?? null,
          status: "PENDING",
        },
        include: { table: true },
      });
    } catch (err: any) {
      if (err?.code === "P2002") {
        const winner = await this.prisma.billRequest.findFirst({
          where: { sessionId: dto.sessionId, tenantId, status: "PENDING" },
          include: { table: true },
        });
        if (winner) return winner;
      }
      throw err;
    }

    const [enriched] = await this.withPointsCustomer([billRequest], tenantId);
    this.kdsGateway.emitBillRequest(tenantId, billRequest.branchId, enriched);
    this.mobilePush?.notifyBranch(
      "billRequest",
      { tenantId, branchId: billRequest.branchId },
      { table: billRequest.table?.number },
    );
    return enriched;
  }

  async getSessionBillRequests(sessionId: string) {
    const session = await this.customerSessionService.requireSession(sessionId);
    return this.prisma.billRequest.findMany({
      where: { sessionId, tenantId: session.tenantId },
      include: {
        table: true,
        acknowledgedBy: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
  }

  async getActiveBillRequests(scope: BranchScope) {
    // Iter-86: same cap rationale as getActiveWaiterRequests above.
    // v3 branch-scope: fence on (tenantId, branchId) — same cross-branch
    // leak close as getActiveWaiterRequests.
    const rows = await this.prisma.billRequest.findMany({
      where: {
        ...branchScope(scope),
        status: { in: ["PENDING", "ACKNOWLEDGED"] },
      },
      include: {
        table: true,
        acknowledgedBy: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
      orderBy: { createdAt: "asc" },
      take: 200,
    });
    return this.withPointsCustomer(rows, scope.tenantId);
  }

  /**
   * For "pay with my points" requests, attach the guest's customer record
   * (name, phone, balance) so the waiter knows whose points to use.
   */
  private async withPointsCustomer<
    T extends { paymentMethod: string | null; sessionId: string },
  >(rows: T[], tenantId: string) {
    const ids = rows
      .filter((r) => r.paymentMethod === "POINTS")
      .map((r) => r.sessionId);
    if (ids.length === 0) return rows;
    const sessions = await this.prisma.customerSession.findMany({
      where: { sessionId: { in: ids }, tenantId },
      select: {
        sessionId: true,
        customer: {
          select: { id: true, name: true, phone: true, loyaltyPoints: true },
        },
      },
    });
    const bySession = new Map(sessions.map((x) => [x.sessionId, x.customer]));
    return rows.map((r) =>
      r.paymentMethod === "POINTS"
        ? { ...r, pointsCustomer: bySession.get(r.sessionId) ?? null }
        : r,
    );
  }

  async acknowledgeBillRequest(id: string, userId: string, scope: BranchScope) {
    // v3 branch-scope: (id, tenantId, branchId) fence — a cross-branch
    // id matches zero rows and surfaces "not found".
    const result = await this.prisma.billRequest.updateMany({
      where: { id, ...branchScope(scope), status: "PENDING" },
      data: {
        status: "ACKNOWLEDGED",
        acknowledgedById: userId,
        acknowledgedAt: new Date(),
      },
    });
    if (result.count !== 1) {
      throw new BadRequestException(
        "Bill request not found or already acknowledged",
      );
    }
    const updated = await this.prisma.billRequest.findFirstOrThrow({
      where: { id, ...branchScope(scope) },
      include: {
        table: true,
        acknowledgedBy: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
    });
    this.kdsGateway.emitBillRequestUpdated(
      scope.tenantId,
      updated.branchId,
      updated,
    );
    return updated;
  }

  async completeBillRequest(id: string, userId: string, scope: BranchScope) {
    // v3 branch-scope: every read/write fenced on (tenantId, branchId).
    const request = await this.prisma.billRequest.findFirst({
      where: { id, ...branchScope(scope) },
    });
    if (!request) throw new NotFoundException("Bill request not found");
    if (request.status === "COMPLETED") {
      throw new BadRequestException("Bill request is already completed");
    }

    // Iter-86: same TOCTOU fix as completeWaiterRequest above. Split
    // into two status-scoped updateMany calls inside a transaction so
    // a concurrent acknowledge cannot have its acknowledger id
    // overwritten by the completer.
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const fromPending = await tx.billRequest.updateMany({
        where: { id, ...branchScope(scope), status: "PENDING" },
        data: {
          status: "COMPLETED",
          completedAt: now,
          acknowledgedById: userId,
          acknowledgedAt: now,
        },
      });
      if (fromPending.count === 1) return;

      const fromAcked = await tx.billRequest.updateMany({
        where: { id, ...branchScope(scope), status: "ACKNOWLEDGED" },
        data: { status: "COMPLETED", completedAt: now },
      });
      if (fromAcked.count !== 1) {
        throw new BadRequestException(
          "Bill request not found or already completed",
        );
      }
    });
    const updated = await this.prisma.billRequest.findFirstOrThrow({
      where: { id, ...branchScope(scope) },
      include: {
        table: true,
        acknowledgedBy: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
    });
    this.kdsGateway.emitBillRequestUpdated(
      scope.tenantId,
      updated.branchId,
      updated,
    );
    return updated;
  }

  // ========================================
  // HELPERS
  // ========================================

  private async validateAndCalculateItems(
    items: CreateCustomerOrderDto["items"],
    tenantId: string,
    branchId?: string | null,
  ) {
    const productIds = items.map((i) => i.productId);
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds }, tenantId, isAvailable: true },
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

    // Set-based check catches both "unknown product" and "duplicated productId"
    // more correctly than length equality.
    if (products.length !== new Set(productIds).size) {
      throw new BadRequestException(
        "One or more products are invalid or unavailable",
      );
    }

    // Tartılı satış: weighed at the counter, so not orderable from the QR menu.
    const weighed = products.find((p) => p.soldByWeight);
    if (weighed) {
      throw new BadRequestException(
        `"${weighed.name}" kilo ile satılıyor; lütfen kasaya sipariş verin.`,
      );
    }
    // Branch price + happy hour, same as the menu the diner saw.
    const pricedProducts = this.priceRules
      ? await this.priceRules.apply(tenantId, branchId, products)
      : products;
    const productMap = new Map(pricedProducts.map((p) => [p.id, p]));

    for (const item of items) {
      const product = productMap.get(item.productId);
      if (!product) continue;

      const itemModifierIds = (item.modifiers || []).map((m) => m.modifierId);

      // deep-review H13/M14 — enforce modifier-belongs-to-product on the
      // public QR path, mirroring the staff guard in orders.service
      // (createInner cross-references each modifier's group against the
      // product's ProductModifierGroup). Without this a customer could
      // attach a modifier defined for ANOTHER product (e.g. one with a
      // negative/promo priceAdjustment, or a free add-on) to lower the
      // line total — a direct underpay vector on the unauthenticated
      // path — and produce wrong kitchen tickets. The product fetch
      // already eager-loads active groups → modifiers{id} filtered by
      // isAvailable:true (lines 808-820), so the allowed set costs no
      // extra query and already excludes inactive groups / unavailable
      // modifiers. Reject before the pricing pass at 887-899.
      const allowedModifierIds = new Set<string>();
      for (const pmg of product.modifierGroups) {
        if (!pmg.group.isActive) continue;
        for (const m of pmg.group.modifiers) allowedModifierIds.add(m.id);
      }
      for (const id of itemModifierIds) {
        if (!allowedModifierIds.has(id)) {
          throw new BadRequestException(
            `Modifier ${id} is not allowed on product "${product.name}"`,
          );
        }
      }

      for (const pmg of product.modifierGroups) {
        const group = pmg.group;
        if (!group.isActive) continue;
        const groupModifierIds = group.modifiers.map((m) => m.id);
        const selectedCount = itemModifierIds.filter((id) =>
          groupModifierIds.includes(id),
        ).length;
        if (group.isRequired || group.minSelections > 0) {
          const minRequired = group.isRequired
            ? Math.max(1, group.minSelections)
            : group.minSelections;
          if (selectedCount < minRequired) {
            throw new BadRequestException(
              `Product "${product.name}" requires at least ${minRequired} selection(s) from "${group.displayName}"`,
            );
          }
        }
        // Upper bound too — a 0-priced "extra sauce" entry shouldn't be
        // selectable 100 times just because only `minSelections` was
        // enforced. `maxSelections <= 0` means "no upper bound".
        if (group.maxSelections > 0 && selectedCount > group.maxSelections) {
          throw new BadRequestException(
            `Product "${product.name}" allows at most ${group.maxSelections} selection(s) from "${group.displayName}"`,
          );
        }
      }
    }

    const allModifierIds = items.flatMap((i) =>
      (i.modifiers || []).map((m) => m.modifierId),
    );
    const modifiers =
      allModifierIds.length > 0
        ? await this.prisma.modifier.findMany({
            where: { id: { in: allModifierIds }, tenantId, isAvailable: true },
            select: { id: true, priceAdjustment: true },
          })
        : [];
    const modifierMap = new Map(modifiers.map((m) => [m.id, m]));

    // Build ready-to-create OrderItem rows. STANDARD items now carry
    // campaign-aware pricing AND per-line KDV (taxRate/taxAmount) — the QR rail
    // previously wrote neither, so QR sales showed 0 tax on the Z-report. COMBO
    // items explode into a 0₺ parent + qty-1 children carrying the money
    // (spec §2/§4), byte-identical to the POS rail via the shared pure module.
    const now = new Date();
    const extractTax = (grossInclusive: Prisma.Decimal, rate: number) =>
      grossInclusive
        .mul(rate)
        .div(100 + rate)
        .toDecimalPlaces(2);

    const topLevel: any[] = [];
    const comboChildren: any[] = [];
    let totalAmount = new Prisma.Decimal(0);
    let totalTaxAmount = new Prisma.Decimal(0);

    for (const item of items) {
      const product = productMap.get(item.productId);
      if (!product)
        throw new BadRequestException(`Product ${item.productId} not found`);

      // ── COMBO ──────────────────────────────────────────────────────────
      if ((product as any).productType === "COMBO") {
        const groups = (product as any).comboGroups ?? [];
        if (groups.length === 0) {
          throw new BadRequestException({
            statusCode: 400,
            error: "Combo Not Configured",
            errorCode: ErrorCode.COMBO_NOT_CONFIGURED,
            message: `"${product.name}" bir kombo ama içeriği tanımlı değil`,
          });
        }
        const availabilityById = new Map<string, boolean>();
        const catalog: ComboCatalog = {
          combo: {
            id: product.id,
            price: product.price,
            campaignPrice: (product as any).campaignPrice,
            campaignStartAt: (product as any).campaignStartAt,
            campaignEndAt: (product as any).campaignEndAt,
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

        let exploded;
        try {
          // C2: pass comboSelections through UNCOALESCED. `?? []` used to
          // turn "field absent" into "explicit empty", and the resolver's old
          // per-group default fallback re-added (and charged) a deselected
          // optional default. Absent → defaults; present (even empty/partial)
          // → explicit intent, omitted groups add nothing.
          exploded = explodeComboLine(
            catalog,
            item.comboSelections,
            item.quantity,
            now,
          );
        } catch (err) {
          if (err instanceof ComboValidationError) {
            throw new BadRequestException(err.message);
          }
          throw err;
        }
        const unavailable = exploded.children.find(
          (c) => availabilityById.get(c.productId) === false,
        );
        if (unavailable) {
          throw new BadRequestException({
            statusCode: 400,
            error: "Combo Item Unavailable",
            errorCode: ErrorCode.COMBO_ITEM_UNAVAILABLE,
            message: "Seçilen kombo bileşenlerinden biri şu an mevcut değil",
          });
        }

        const parentId = randomUUID();
        topLevel.push({
          id: parentId,
          productId: exploded.parent.productId,
          quantity: exploded.parent.quantity,
          unitPrice: 0,
          modifierTotal: 0,
          subtotal: 0,
          taxRate: 0,
          taxAmount: 0,
          listUnitPrice: exploded.parent.listUnitPrice,
          notes: item.notes,
          status: "PENDING",
        });
        for (const child of exploded.children) {
          comboChildren.push({
            parentOrderItemId: parentId,
            productId: child.productId,
            quantity: child.quantity,
            unitPrice: child.unitPrice,
            modifierTotal: 0,
            subtotal: child.subtotal,
            taxRate: child.taxRate,
            taxAmount: child.taxAmount,
            listUnitPrice: child.listUnitPrice,
            status: "PENDING",
          });
        }
        totalAmount = totalAmount.add(exploded.lineTotal);
        totalTaxAmount = totalTaxAmount.add(exploded.lineTax);
        continue;
      }

      // ── STANDARD ───────────────────────────────────────────────────────
      const campaignOn = isCampaignActive(product as any, now);
      const effectiveUnit = campaignOn
        ? new Prisma.Decimal((product as any).campaignPrice)
        : new Prisma.Decimal(product.price);
      const listUnitPrice = campaignOn
        ? new Prisma.Decimal(product.price)
        : undefined;
      const quantity = new Prisma.Decimal(item.quantity);
      let modifierTotal = new Prisma.Decimal(0);

      const validatedModifiers = (item.modifiers || []).map((mod) => {
        const modifier = modifierMap.get(mod.modifierId);
        if (!modifier) {
          throw new BadRequestException(`Modifier ${mod.modifierId} not found`);
        }
        const priceAdjustment = new Prisma.Decimal(modifier.priceAdjustment);
        modifierTotal = modifierTotal.add(priceAdjustment.mul(mod.quantity));
        return {
          modifierId: mod.modifierId,
          quantity: mod.quantity,
          priceAdjustment,
        };
      });

      const itemTotal = effectiveUnit.add(modifierTotal).mul(quantity);
      const rate = product.taxRate ?? 10;
      const taxAmount = extractTax(itemTotal, rate);
      totalAmount = totalAmount.add(itemTotal);
      totalTaxAmount = totalTaxAmount.add(taxAmount);

      topLevel.push({
        productId: item.productId,
        quantity: item.quantity,
        unitPrice: effectiveUnit,
        modifierTotal,
        subtotal: itemTotal,
        taxRate: rate,
        taxAmount,
        listUnitPrice,
        notes: item.notes,
        status: "PENDING",
        modifiers:
          validatedModifiers.length > 0
            ? { create: validatedModifiers }
            : undefined,
      });
    }

    return { topLevel, comboChildren, totalAmount, totalTaxAmount };
  }
}
