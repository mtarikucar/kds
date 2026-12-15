import { Injectable, Logger, OnModuleInit, Optional } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import {
  DomainEvent,
  DomainEventBus,
} from "../outbox/domain-event-bus.service";
import { KdsGateway } from "../kds/kds.gateway";

const TYPES = {
  "caller.incoming.v1": "incoming",
  "caller.answered.v1": "answered",
  "caller.ended.v1": "ended",
  "caller.missed.v1": "missed",
} as const;

interface CallerOutboxPayload {
  callerEventId: string;
  providerId: string;
  callId: string;
  e164?: string | null;
  customerId?: string | null;
}

/**
 * Turns caller outbox events into the live POS popup. On a ring it looks the
 * number up (customer name, saved delivery address, recent orders) and pushes
 * `caller:event` to the POS rooms of the call's branch, or of every branch
 * when the line isn't tied to one.
 */
@Injectable()
export class CallerPopupRelay implements OnModuleInit {
  private readonly logger = new Logger(CallerPopupRelay.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bus: DomainEventBus,
    @Optional() private readonly gateway?: KdsGateway,
  ) {}

  onModuleInit(): void {
    for (const type of Object.keys(TYPES)) {
      this.bus.on(type, (e) =>
        this.relay(e as DomainEvent<CallerOutboxPayload>),
      );
    }
  }

  async relay(event: DomainEvent<CallerOutboxPayload>): Promise<void> {
    if (!this.gateway || !event.tenantId) return;
    const kind = TYPES[event.type as keyof typeof TYPES];
    const tenantId = event.tenantId;
    const p = event.payload;

    const row = await this.prisma.callerEvent.findFirst({
      where: { id: p.callerEventId, tenantId },
      select: { branchId: true, occurredAt: true },
    });
    const branchIds = row?.branchId
      ? [row.branchId]
      : (
          await this.prisma.branch.findMany({
            where: { tenantId },
            select: { id: true },
          })
        ).map((b) => b.id);
    if (branchIds.length === 0) return;

    let customer: {
      id: string;
      name: string;
      address: string | null;
      notes: string | null;
    } | null = null;
    let recentOrders: Array<{
      id: string;
      orderNumber: string;
      finalAmount: unknown;
      createdAt: Date;
      type: string;
    }> = [];
    let orderCount = 0;

    // Only the ring carries the lookup; the later events just update state.
    if (kind === "incoming" && p.e164) {
      customer = p.customerId
        ? await this.prisma.customer.findFirst({
            where: { id: p.customerId, tenantId },
            select: { id: true, name: true, address: true, notes: true },
          })
        : null;
      const orderWhere = {
        tenantId,
        OR: [
          { customerPhone: p.e164 },
          ...(customer ? [{ customerId: customer.id }] : []),
        ],
      };
      [recentOrders, orderCount] = await Promise.all([
        this.prisma.order.findMany({
          where: orderWhere,
          select: {
            id: true,
            orderNumber: true,
            finalAmount: true,
            createdAt: true,
            type: true,
          },
          orderBy: { createdAt: "desc" },
          take: 3,
        }),
        this.prisma.order.count({ where: orderWhere }),
      ]);
    }

    this.gateway.emitCallerEvent(tenantId, branchIds, {
      callerEventId: p.callerEventId,
      callId: p.callId,
      providerId: p.providerId,
      kind,
      phone: p.e164 ?? null,
      occurredAt: row?.occurredAt ?? new Date(),
      customer,
      orderCount,
      recentOrders: recentOrders.map((o) => ({
        ...o,
        finalAmount: String(o.finalAmount),
      })),
    });
    this.logger.debug(`caller:event ${kind} → ${branchIds.length} branch(es)`);
  }
}
