import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomInt } from "crypto";
import { PrismaService } from "../../prisma/prisma.service";
import { StampCardService } from "./stamp-card.service";
import { pickSlice, resolveWheelConfig, WheelConfig } from "./wheel.config";

// No 0/O, 1/I/L: the code is read aloud and typed at the till.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ";
const DAY = 86_400_000;
export const WHEEL_CODE_RE = /^[A-Z2-9]{6}$/;

/**
 * Çarkıfelek: "QR'ı okut, çarkı çevir". The guest (member token on the
 * phone) spins once per cooldown; the server draws the slice. A win gets a
 * 6-character code to show at the till, valid for `validDays`.
 */
@Injectable()
export class WheelService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly members: StampCardService,
  ) {}

  async getConfig(tenantId: string): Promise<WheelConfig> {
    const row = await this.prisma.posSettings.findFirst({
      where: { tenantId, branchId: null },
      select: { wheelSettings: true },
    });
    return resolveWheelConfig(row?.wheelSettings);
  }

  async saveConfig(tenantId: string, input: unknown): Promise<WheelConfig> {
    const cfg = resolveWheelConfig(input);
    const existing = await this.prisma.posSettings.findFirst({
      where: { tenantId, branchId: null },
      select: { id: true },
    });
    if (existing) {
      await this.prisma.posSettings.update({
        where: { id: existing.id },
        data: { wheelSettings: cfg as any },
      });
    } else {
      await this.prisma.posSettings.create({
        data: { tenantId, wheelSettings: cfg as any },
      });
    }
    return cfg;
  }

  private publicSlices(cfg: WheelConfig) {
    return cfg.slices.map((s) => ({ label: s.label, win: s.win }));
  }

  /** Wheel for the guest: slices, and (with a card) when they can spin next. */
  async guestView(tenantId: string, token?: string) {
    const cfg = await this.getConfig(tenantId);
    if (!cfg.enabled) return { enabled: false as const };
    const base = {
      enabled: true as const,
      slices: this.publicSlices(cfg),
      cooldownDays: cfg.cooldownDays,
      validDays: cfg.validDays,
    };
    if (!token) return { ...base, nextSpinAt: null, prizes: [] };
    const c = await this.members.customerByToken(tenantId, token);
    const [last, prizes] = await Promise.all([
      this.prisma.wheelSpin.findFirst({
        where: { tenantId, customerId: c.id },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      }),
      this.prisma.wheelSpin.findMany({
        where: {
          tenantId,
          customerId: c.id,
          isWin: true,
          status: "ISSUED",
          expiresAt: { gt: new Date() },
        },
        orderBy: { createdAt: "desc" },
        take: 5,
        select: { prizeLabel: true, code: true, expiresAt: true },
      }),
    ]);
    const next = last
      ? new Date(last.createdAt.getTime() + cfg.cooldownDays * DAY)
      : null;
    return {
      ...base,
      nextSpinAt: next && next > new Date() ? next : null,
      prizes,
    };
  }

  private newCode(): string {
    let code = "";
    for (let i = 0; i < 6; i++) code += ALPHABET[randomInt(ALPHABET.length)];
    // Always contains a letter, so it never looks like a 6-digit card code.
    if (!/[A-Z]/.test(code)) {
      code = code.slice(0, 5) + LETTERS[randomInt(LETTERS.length)];
    }
    return code;
  }

  async spin(tenantId: string, token: string) {
    const cfg = await this.getConfig(tenantId);
    if (!cfg.enabled) throw new BadRequestException("The wheel is off");
    const c = await this.members.customerByToken(tenantId, token);
    const index = pickSlice(cfg.slices, randomInt(1_000_000) / 1_000_000);
    const slice = cfg.slices[index];
    const now = new Date();

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const row = await this.prisma.$transaction(
          async (tx) => {
            const last = await tx.wheelSpin.findFirst({
              where: { tenantId, customerId: c.id },
              orderBy: { createdAt: "desc" },
              select: { createdAt: true },
            });
            if (
              last &&
              now.getTime() - last.createdAt.getTime() < cfg.cooldownDays * DAY
            ) {
              const next = new Date(
                last.createdAt.getTime() + cfg.cooldownDays * DAY,
              );
              throw new BadRequestException({
                message: "You already spun the wheel",
                errorCode: "WHEEL_COOLDOWN",
                nextSpinAt: next.toISOString(),
              });
            }
            return tx.wheelSpin.create({
              data: {
                tenantId,
                customerId: c.id,
                prizeLabel: slice.label,
                isWin: slice.win,
                code: slice.win ? this.newCode() : null,
                status: slice.win ? "ISSUED" : "NONE",
                expiresAt: slice.win
                  ? new Date(now.getTime() + cfg.validDays * DAY)
                  : null,
              },
            });
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
        return {
          index,
          label: row.prizeLabel,
          win: row.isWin,
          code: row.code,
          expiresAt: row.expiresAt,
          nextSpinAt: new Date(now.getTime() + cfg.cooldownDays * DAY),
        };
      } catch (err) {
        // Code clash (P2002) or a serialization retry (P2034): try again.
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          (err.code === "P2002" || err.code === "P2034") &&
          attempt < 2
        ) {
          continue;
        }
        throw err;
      }
    }
    throw new BadRequestException("Try again");
  }

  // ---------------------------------------------------------------- staff

  async findPrize(tenantId: string, code: string) {
    const clean = String(code ?? "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");
    if (!WHEEL_CODE_RE.test(clean))
      throw new BadRequestException("Prize code is 6 characters");
    const spin = await this.prisma.wheelSpin.findFirst({
      where: { tenantId, code: clean },
      select: {
        code: true,
        prizeLabel: true,
        status: true,
        expiresAt: true,
        redeemedAt: true,
        customer: { select: { name: true } },
      },
    });
    if (!spin) throw new NotFoundException("No prize with this code");
    const expired = !!spin.expiresAt && spin.expiresAt < new Date();
    return {
      code: spin.code,
      prizeLabel: spin.prizeLabel,
      customerName: spin.customer.name,
      status: spin.status === "ISSUED" && expired ? "EXPIRED" : spin.status,
      expiresAt: spin.expiresAt,
      redeemedAt: spin.redeemedAt,
    };
  }

  async redeemPrize(tenantId: string, code: string, userId?: string) {
    const p = await this.findPrize(tenantId, code);
    if (p.status !== "ISSUED") {
      throw new BadRequestException(
        p.status === "EXPIRED"
          ? "This prize has expired"
          : "This prize was already used",
      );
    }
    const claim = await this.prisma.wheelSpin.updateMany({
      where: {
        tenantId,
        code: p.code,
        status: "ISSUED",
        expiresAt: { gt: new Date() },
      },
      data: { status: "REDEEMED", redeemedAt: new Date(), redeemedBy: userId },
    });
    if (claim.count !== 1)
      throw new BadRequestException("This prize was already used");
    return { ...p, status: "REDEEMED", redeemedAt: new Date() };
  }
}
