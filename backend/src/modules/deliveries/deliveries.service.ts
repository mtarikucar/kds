import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { KdsGateway } from "../kds/kds.gateway";
import { DeliveryStatusSyncService } from "../delivery-platforms/services/delivery-status-sync.service";
import { BranchScope, branchScope } from "../../common/scoping/branch-scope";
import { UserRole } from "../../common/constants/roles.enum";
import {
  OrderStatus,
  OrderType,
  PaymentStatus,
} from "../../common/constants/order-status.enum";
import { MobilePushService } from "../mobile-push/mobile-push.service";

/** Courier leg of a delivery order, separate from the kitchen status. */
export enum DeliveryStatus {
  ASSIGNED = "ASSIGNED",
  ON_THE_WAY = "ON_THE_WAY",
  DELIVERED = "DELIVERED",
}

const DELIVERY_ORDER_SELECT = {
  id: true,
  orderNumber: true,
  status: true,
  source: true,
  customerName: true,
  customerPhone: true,
  deliveryAddress: true,
  deliveryStatus: true,
  courierId: true,
  courier: { select: { id: true, firstName: true, lastName: true } },
  courierAssignedAt: true,
  dispatchedAt: true,
  deliveredAt: true,
  finalAmount: true,
  notes: true,
  createdAt: true,
  branchId: true,
  tenantId: true,
  payments: { select: { amount: true, status: true, method: true } },
  // Virtual brand badge/filter: the brand comes from the items' categories.
  orderItems: { select: { product: { select: { categoryId: true } } } },
} satisfies Prisma.OrderSelect;

type DeliveryRow = Prisma.OrderGetPayload<{
  select: typeof DELIVERY_ORDER_SELECT;
}>;

/**
 * Paket servis with the restaurant's own couriers: assign a courier, mark
 * "on the way" and "delivered", the courier's own list, and an end-of-shift
 * courier report (how many runs, how long, how much cash to hand in).
 */
@Injectable()
export class DeliveriesService {
  private readonly logger = new Logger(DeliveriesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly kdsGateway: KdsGateway,
    private readonly platformSync: DeliveryStatusSyncService,
    // Phone app notifications (global module); absent in bare specs.
    @Optional()
    private readonly mobilePush?: MobilePushService,
  ) {}

  /** Open delivery orders for the board, plus today's delivered ones. */
  async listBoard(scope: BranchScope) {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    // Un-dispatched orders older than two days are stale, not "open".
    const staleBefore = new Date(Date.now() - 48 * 3600 * 1000);
    const rows = await this.prisma.order.findMany({
      where: {
        ...branchScope(scope),
        type: OrderType.DELIVERY,
        status: {
          notIn: [OrderStatus.CANCELLED, OrderStatus.PENDING_APPROVAL],
        },
        OR: [
          { deliveryStatus: null, createdAt: { gte: staleBefore } },
          { deliveryStatus: { not: DeliveryStatus.DELIVERED } },
          { deliveredAt: { gte: startOfDay } },
        ],
      },
      select: DELIVERY_ORDER_SELECT,
      orderBy: { createdAt: "asc" },
      take: 300,
    });
    // Never-dispatched orders drop off once done: paid (e.g. collected at
    // the counter), or a platform order its own courier already took.
    return rows
      .filter(
        (r) =>
          r.deliveryStatus ||
          !(
            r.status === OrderStatus.PAID ||
            (r.source && r.status === OrderStatus.SERVED)
          ),
      )
      .map((r) => this.present(r));
  }

  /** The signed-in courier's own runs (open, plus delivered today). */
  async listMine(scope: BranchScope) {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const rows = await this.prisma.order.findMany({
      where: {
        ...branchScope(scope),
        courierId: scope.userId,
        status: { not: OrderStatus.CANCELLED },
        OR: [
          { deliveryStatus: { not: DeliveryStatus.DELIVERED } },
          { deliveredAt: { gte: startOfDay } },
        ],
      },
      select: DELIVERY_ORDER_SELECT,
      orderBy: { courierAssignedAt: "asc" },
      take: 100,
    });
    return rows.map((r) => this.present(r));
  }

  /** Couriers of this branch with how many runs each has open. */
  async listCouriers(scope: BranchScope) {
    const couriers = await this.prisma.user.findMany({
      where: {
        tenantId: scope.tenantId,
        role: UserRole.COURIER,
        status: "ACTIVE",
        ...(scope.branchId ? { primaryBranchId: scope.branchId } : {}),
      },
      select: { id: true, firstName: true, lastName: true },
      orderBy: { firstName: "asc" },
    });
    const open = await this.prisma.order.groupBy({
      by: ["courierId"],
      where: {
        tenantId: scope.tenantId,
        courierId: { in: couriers.map((c) => c.id) },
        deliveryStatus: {
          in: [DeliveryStatus.ASSIGNED, DeliveryStatus.ON_THE_WAY],
        },
      },
      _count: { _all: true },
    });
    const openBy = new Map(open.map((o) => [o.courierId, o._count._all]));
    return couriers.map((c) => ({ ...c, openRuns: openBy.get(c.id) ?? 0 }));
  }

  async assign(scope: BranchScope, orderId: string, courierId: string) {
    const order = await this.findDeliveryOrder(scope, orderId);
    if (order.deliveryStatus === DeliveryStatus.DELIVERED) {
      throw new BadRequestException("This order was already delivered");
    }
    const courier = await this.prisma.user.findFirst({
      where: {
        id: courierId,
        tenantId: scope.tenantId,
        role: UserRole.COURIER,
        status: "ACTIVE",
      },
      select: { id: true, primaryBranchId: true },
    });
    if (!courier) throw new BadRequestException("Courier not found");
    if (
      order.branchId &&
      courier.primaryBranchId &&
      courier.primaryBranchId !== order.branchId
    ) {
      throw new BadRequestException("Courier belongs to another branch");
    }
    const assigned = await this.write(order, {
      courierId,
      courierAssignedAt: new Date(),
      // Re-assigning an on-the-road run keeps it on the road.
      deliveryStatus:
        order.deliveryStatus === DeliveryStatus.ON_THE_WAY
          ? DeliveryStatus.ON_THE_WAY
          : DeliveryStatus.ASSIGNED,
    });
    if (order.courierId !== courierId) {
      this.mobilePush?.notifyUser("deliveryAssigned", courierId, {
        orderNumber: order.orderNumber,
      });
    }
    return assigned;
  }

  async unassign(scope: BranchScope, orderId: string) {
    const order = await this.findDeliveryOrder(scope, orderId);
    if (order.deliveryStatus === DeliveryStatus.DELIVERED) {
      throw new BadRequestException("This order was already delivered");
    }
    return this.write(order, {
      courierId: null,
      courierAssignedAt: null,
      dispatchedAt: null,
      deliveryStatus: null,
    });
  }

  async dispatch(scope: BranchScope, orderId: string) {
    const order = await this.findDeliveryOrder(scope, orderId);
    this.assertCourierMayAct(scope, order);
    if (!order.courierId) {
      throw new BadRequestException("Assign a courier first");
    }
    if (order.deliveryStatus === DeliveryStatus.DELIVERED) {
      throw new BadRequestException("This order was already delivered");
    }
    const result = await this.write(order, {
      deliveryStatus: DeliveryStatus.ON_THE_WAY,
      dispatchedAt: new Date(),
    });
    // Platform order delivered by our own courier → tell the platform.
    this.platformSync
      .syncCourierDispatch(order.id)
      .catch((e) => this.logger.warn(`courier dispatch sync: ${e?.message}`));
    return result;
  }

  async markDelivered(scope: BranchScope, orderId: string) {
    const order = await this.findDeliveryOrder(scope, orderId);
    this.assertCourierMayAct(scope, order);
    if (!order.courierId) {
      throw new BadRequestException("Assign a courier first");
    }
    if (order.deliveryStatus === DeliveryStatus.DELIVERED)
      return this.present(order);
    const now = new Date();
    const data: Prisma.OrderUncheckedUpdateInput = {
      deliveryStatus: DeliveryStatus.DELIVERED,
      deliveredAt: now,
      dispatchedAt: order.dispatchedAt ?? now,
    };
    // The food has reached the customer: an unpaid order is now "served",
    // so it shows up for payment collection like a served table.
    if (
      order.status !== OrderStatus.PAID &&
      order.status !== OrderStatus.SERVED
    ) {
      data.status = OrderStatus.SERVED;
    }
    return this.write(order, data);
  }

  /** Name, address and phone of a known customer, for phone-order prefill. */
  async lookupCustomer(scope: BranchScope, phone: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { tenantId: scope.tenantId, phone },
      select: {
        id: true,
        name: true,
        phone: true,
        address: true,
        totalOrders: true,
      },
    });
    if (!customer) return null;
    const lastOrder = await this.prisma.order.findFirst({
      where: {
        tenantId: scope.tenantId,
        customerId: customer.id,
        deliveryAddress: { not: null },
      },
      orderBy: { createdAt: "desc" },
      select: { deliveryAddress: true, createdAt: true },
    });
    return {
      ...customer,
      address: customer.address ?? lastOrder?.deliveryAddress ?? null,
      lastOrderAt: lastOrder?.createdAt ?? null,
    };
  }

  /**
   * Per-courier summary for a period: runs, delivered, average minutes from
   * leaving to delivery, total value, and the unpaid amount the courier
   * should hand in (cash collected at the door).
   */
  async courierReport(scope: BranchScope, from?: string, to?: string) {
    const start = from
      ? new Date(from)
      : new Date(new Date().setHours(0, 0, 0, 0));
    const end = to ? new Date(to) : new Date();
    if (start > end) throw new BadRequestException("from must be before to");
    const rows = await this.prisma.order.findMany({
      where: {
        ...branchScope(scope),
        courierId: { not: null },
        courierAssignedAt: { gte: start, lte: end },
        status: { not: OrderStatus.CANCELLED },
      },
      select: DELIVERY_ORDER_SELECT,
    });
    const byCourier = new Map<string, ReturnType<typeof emptyLine>>();
    for (const r of rows) {
      const key = r.courierId as string;
      const line = byCourier.get(key) ?? emptyLine(r.courier);
      line.runs += 1;
      const p = this.present(r);
      line.totalAmount = round2(line.totalAmount + p.finalAmount);
      line.unpaidAmount = round2(line.unpaidAmount + p.remainingDue);
      if (r.deliveryStatus === DeliveryStatus.DELIVERED) {
        line.delivered += 1;
        if (r.dispatchedAt && r.deliveredAt) {
          line._minutes.push(
            (r.deliveredAt.getTime() - r.dispatchedAt.getTime()) / 60000,
          );
        }
      }
      byCourier.set(key, line);
    }
    return {
      from: start.toISOString(),
      to: end.toISOString(),
      couriers: [...byCourier.values()].map(({ _minutes, ...l }) => ({
        ...l,
        averageMinutes: _minutes.length
          ? Math.round(_minutes.reduce((a, b) => a + b, 0) / _minutes.length)
          : null,
      })),
    };
  }

  // ── helpers ──────────────────────────────────────────────────────────

  private async findDeliveryOrder(scope: BranchScope, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, ...branchScope(scope) },
      select: DELIVERY_ORDER_SELECT,
    });
    if (!order) throw new NotFoundException("Order not found");
    if (order.status === OrderStatus.CANCELLED) {
      throw new BadRequestException("Order is cancelled");
    }
    return order;
  }

  /** A courier may only move their own runs; staff may move any. */
  private assertCourierMayAct(scope: BranchScope, order: DeliveryRow) {
    if (scope.role === UserRole.COURIER && order.courierId !== scope.userId) {
      throw new ForbiddenException(
        "This delivery is assigned to another courier",
      );
    }
  }

  private async write(
    order: DeliveryRow,
    data: Prisma.OrderUncheckedUpdateInput,
  ) {
    const updated = await this.prisma.order.update({
      where: { id: order.id },
      data,
      select: DELIVERY_ORDER_SELECT,
    });
    // A light status event (not order:updated, whose payload replaces the
    // cached order wholesale and would drop its items on the POS).
    if (updated.branchId) {
      try {
        this.kdsGateway.emitOrderStatusChange(
          updated.tenantId,
          updated.branchId,
          updated.id,
          updated.status,
        );
      } catch (e: any) {
        this.logger.warn(`delivery emit failed: ${e?.message}`);
      }
    }
    return this.present(updated);
  }

  private present(r: DeliveryRow) {
    const finalAmount = Number(r.finalAmount);
    const paid = r.payments
      .filter((p) => p.status === PaymentStatus.COMPLETED)
      .reduce((s, p) => s + Number(p.amount), 0);
    const { payments: _p, ...rest } = r;
    return {
      ...rest,
      finalAmount,
      paidAmount: round2(paid),
      remainingDue: round2(Math.max(0, finalAmount - paid)),
    };
  }
}

function emptyLine(courier: DeliveryRow["courier"]) {
  return {
    courierId: courier?.id ?? null,
    courierName: courier
      ? `${courier.firstName ?? ""} ${courier.lastName ?? ""}`.trim()
      : "",
    runs: 0,
    delivered: 0,
    totalAmount: 0,
    unpaidAmount: 0,
    _minutes: [] as number[],
  };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
