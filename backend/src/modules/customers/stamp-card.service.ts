import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { createHash, randomBytes, randomInt } from "crypto";
import { PrismaService } from "../../prisma/prisma.service";
import { pickTimeZone } from "../price-rules/price-rules.service";
import {
  activeStampMultiplier,
  baseStampsForOrder,
  resolveStampCardConfig,
  StampCardConfig,
} from "./stamp-card.config";
import { resolveWheelConfig } from "./wheel.config";

export const hashMemberToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

const TOKEN_RE = /^[a-f0-9]{48}$/;
const CODE_RE = /^\d{6}$/;

export interface StampCardView {
  enabled: boolean;
  stampsRequired: number;
  rewardLabel: string;
  stamps: number;
  rewardsAvailable: number;
  /** Stamps on the card towards the next reward (0..stampsRequired-1). */
  progress: number;
  bonusMultiplier: number;
  bonusWindows: StampCardConfig["bonusWindows"];
}

/**
 * Damga kartı: the guest's phone holds a random member token (no login),
 * the card shows a 6-digit code + QR the staff types/scans at the till.
 * Stamps come from paid orders linked to the card (automatic) or from staff
 * at the till; a full card is redeemed by staff for the reward.
 */
@Injectable()
export class StampCardService {
  private readonly logger = new Logger(StampCardService.name);

  constructor(private readonly prisma: PrismaService) {}

  async getConfig(tenantId: string): Promise<StampCardConfig> {
    const row = await this.prisma.posSettings.findFirst({
      where: { tenantId, branchId: null },
      select: { stampCardSettings: true },
    });
    return resolveStampCardConfig(row?.stampCardSettings);
  }

  async saveConfig(tenantId: string, input: unknown): Promise<StampCardConfig> {
    const cfg = resolveStampCardConfig(input);
    const existing = await this.prisma.posSettings.findFirst({
      where: { tenantId, branchId: null },
      select: { id: true },
    });
    if (existing) {
      await this.prisma.posSettings.update({
        where: { id: existing.id },
        data: { stampCardSettings: cfg as any },
      });
    } else {
      await this.prisma.posSettings.create({
        data: { tenantId, stampCardSettings: cfg as any },
      });
    }
    return cfg;
  }

  private async timeZone(tenantId: string): Promise<string> {
    const t = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { timezone: true },
    });
    return pickTimeZone(null, t?.timezone);
  }

  async currentMultiplier(tenantId: string, cfg?: StampCardConfig) {
    const c = cfg ?? (await this.getConfig(tenantId));
    if (!c.bonusWindows.length) return 1;
    return activeStampMultiplier(c, new Date(), await this.timeZone(tenantId));
  }

  view(
    cfg: StampCardConfig,
    stamps: number,
    multiplier: number,
  ): StampCardView {
    return {
      enabled: cfg.enabled,
      stampsRequired: cfg.stampsRequired,
      rewardLabel: cfg.rewardLabel,
      stamps,
      rewardsAvailable: Math.floor(stamps / cfg.stampsRequired),
      progress: stamps % cfg.stampsRequired,
      bonusMultiplier: multiplier,
      bonusWindows: cfg.bonusWindows,
    };
  }

  /** A unique 6-digit code within the business. */
  private async newCode(tenantId: string): Promise<string> {
    for (let i = 0; i < 20; i++) {
      const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
      const clash = await this.prisma.customer.findFirst({
        where: { tenantId, stampCode: code },
        select: { id: true },
      });
      if (!clash) return code;
    }
    throw new BadRequestException("Could not create a card code, try again");
  }

  // ---------------------------------------------------------------- guest

  /**
   * Create the guest's card. Returns the raw member token once; only its
   * hash is stored. A phone number is not required (and is never used to
   * look a card up, so nobody can open someone else's card by phone).
   */
  async join(tenantId: string, name?: string) {
    // The member token is shared by the stamp card and the çarkıfelek: either
    // program being on lets a guest create one.
    const row = await this.prisma.posSettings.findFirst({
      where: { tenantId, branchId: null },
      select: { stampCardSettings: true, wheelSettings: true },
    });
    const cfg = resolveStampCardConfig(row?.stampCardSettings);
    if (!cfg.enabled && !resolveWheelConfig(row?.wheelSettings).enabled) {
      throw new BadRequestException("This business has no stamp card");
    }
    const token = randomBytes(24).toString("hex");
    const code = await this.newCode(tenantId);
    const clean = (name ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
    const customer = await this.prisma.customer.create({
      data: {
        tenantId,
        name: clean || "Damga kartı misafiri",
        stampCode: code,
        memberTokenHash: hashMemberToken(token),
        tags: ["Damga kartı"],
      },
      select: { id: true, name: true, stampCount: true, stampCode: true },
    });
    const multiplier = await this.currentMultiplier(tenantId, cfg);
    return {
      token,
      code: customer.stampCode,
      name: customer.name,
      card: this.view(cfg, 0, multiplier),
    };
  }

  async customerByToken(tenantId: string, token: string) {
    if (typeof token !== "string" || !TOKEN_RE.test(token)) {
      throw new UnauthorizedException("Invalid card");
    }
    const customer = await this.prisma.customer.findFirst({
      where: { tenantId, memberTokenHash: hashMemberToken(token) },
      select: { id: true, name: true, stampCount: true, stampCode: true },
    });
    if (!customer) throw new UnauthorizedException("Invalid card");
    return customer;
  }

  async getGuestCard(tenantId: string, token: string) {
    const cfg = await this.getConfig(tenantId);
    const c = await this.customerByToken(tenantId, token);
    const recent = await this.prisma.stampTransaction.findMany({
      where: { customerId: c.id, tenantId },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { type: true, delta: true, createdAt: true },
    });
    return {
      code: c.stampCode,
      name: c.name,
      card: this.view(
        cfg,
        c.stampCount,
        await this.currentMultiplier(tenantId, cfg),
      ),
      recent,
    };
  }

  // ---------------------------------------------------------------- staff

  async findByCode(tenantId: string, code: string) {
    const clean = String(code ?? "").replace(/\D/g, "");
    if (!CODE_RE.test(clean)) {
      throw new BadRequestException("Card code is 6 digits");
    }
    const customer = await this.prisma.customer.findFirst({
      where: { tenantId, stampCode: clean },
      select: {
        id: true,
        name: true,
        phone: true,
        stampCount: true,
        stampCode: true,
      },
    });
    if (!customer) throw new NotFoundException("No card with this code");
    const cfg = await this.getConfig(tenantId);
    return {
      customer: {
        id: customer.id,
        name: customer.name,
        phone: customer.phone,
        code: customer.stampCode,
      },
      card: this.view(
        cfg,
        customer.stampCount,
        await this.currentMultiplier(tenantId, cfg),
      ),
    };
  }

  /** Staff adds stamps at the till (the double-stamp window applies). */
  async addStampsByCode(
    tenantId: string,
    code: string,
    count: number,
    userId?: string,
  ) {
    const { customer } = await this.findByCode(tenantId, code);
    const cfg = await this.getConfig(tenantId);
    if (!cfg.enabled) throw new BadRequestException("Stamp card is off");
    const n = Math.round(Number(count));
    if (!Number.isFinite(n) || n < 1 || n > 20) {
      throw new BadRequestException("Add 1-20 stamps at a time");
    }
    const multiplier = await this.currentMultiplier(tenantId, cfg);
    const delta = n * multiplier;
    const balance = await this.applyDelta(tenantId, customer.id, delta, {
      type: "STAFF",
      userId,
      note: multiplier > 1 ? `x${multiplier} damga saati` : undefined,
    });
    return {
      added: delta,
      multiplier,
      card: this.view(cfg, balance, multiplier),
    };
  }

  /** Staff hands over the reward: takes one full card's stamps off. */
  async redeemByCode(tenantId: string, code: string, userId?: string) {
    const { customer } = await this.findByCode(tenantId, code);
    const cfg = await this.getConfig(tenantId);
    const balance = await this.prisma.$transaction(
      async (tx) => {
        const fresh = await tx.customer.findFirst({
          where: { id: customer.id, tenantId },
          select: { stampCount: true },
        });
        if (!fresh || fresh.stampCount < cfg.stampsRequired) {
          throw new BadRequestException("The card is not full yet");
        }
        const after = fresh.stampCount - cfg.stampsRequired;
        const claim = await tx.customer.updateMany({
          where: { id: customer.id, tenantId, stampCount: fresh.stampCount },
          data: { stampCount: after },
        });
        if (claim.count !== 1) {
          throw new BadRequestException("Card changed, try again");
        }
        await tx.stampTransaction.create({
          data: {
            tenantId,
            customerId: customer.id,
            type: "REDEEM",
            delta: -cfg.stampsRequired,
            balanceAfter: after,
            userId,
            note: cfg.rewardLabel.slice(0, 120),
          },
        });
        return after;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return {
      redeemed: cfg.rewardLabel,
      card: this.view(
        cfg,
        balance,
        await this.currentMultiplier(tenantId, cfg),
      ),
    };
  }

  // ---------------------------------------------------------------- orders

  /**
   * Post-payment: stamps for a PAID order linked to a customer who has a
   * card. Idempotent per (customer, order).
   */
  async creditOrder(orderId: string, tenantId: string): Promise<number> {
    const cfg = await this.getConfig(tenantId);
    if (!cfg.enabled) return 0;
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, tenantId },
      select: {
        status: true,
        customerId: true,
        orderItems: {
          select: {
            productId: true,
            quantity: true,
            status: true,
            isComplimentary: true,
            product: { select: { categoryId: true } },
          } as any,
        },
      },
    });
    if (!order?.customerId || order.status !== "PAID") return 0;
    const customer = await this.prisma.customer.findFirst({
      where: { id: order.customerId, tenantId },
      select: { id: true, stampCode: true },
    });
    if (!customer?.stampCode) return 0; // not a stamp-card member
    // Fast path for retries; the unique (customer, order, type) index is the
    // real guard against a concurrent double credit (the txn rolls back).
    const done = await this.prisma.stampTransaction.findFirst({
      where: { customerId: customer.id, orderId, type: "ORDER" },
      select: { id: true },
    });
    if (done) return 0;
    const items = ((order as any).orderItems ?? []).map((i: any) => ({
      productId: i.productId,
      categoryId: i.product?.categoryId ?? null,
      quantity: Number(i.quantity) || 0,
      countable: i.status !== "CANCELLED" && i.isComplimentary !== true,
    }));
    const base = baseStampsForOrder(cfg, items);
    if (base <= 0) return 0;
    const delta = base * (await this.currentMultiplier(tenantId, cfg));
    try {
      await this.applyDelta(tenantId, customer.id, delta, {
        type: "ORDER",
        orderId,
      });
      return delta;
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        return 0; // already credited (retry / race)
      }
      throw err;
    }
  }

  private async applyDelta(
    tenantId: string,
    customerId: string,
    delta: number,
    meta: { type: string; orderId?: string; userId?: string; note?: string },
  ): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.customer.update({
        where: { id: customerId },
        data: { stampCount: { increment: delta } },
        select: { stampCount: true, tenantId: true },
      });
      if (updated.tenantId !== tenantId) {
        throw new NotFoundException("Customer not found");
      }
      await tx.stampTransaction.create({
        data: {
          tenantId,
          customerId,
          type: meta.type,
          delta,
          balanceAfter: updated.stampCount,
          orderId: meta.orderId,
          userId: meta.userId,
          note: meta.note,
        },
      });
      return updated.stampCount;
    });
  }
}
