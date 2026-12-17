import { Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { withAdvisoryLock } from "../../common/scheduling/advisory-lock";
import { LoyaltyTransactionType } from "./loyalty.service";
import { loadLoyaltyConfig } from "./loyalty-config";

/**
 * Doğum günü puanı: every morning, customers whose birthday is today (Turkey
 * time) get the business's birthday bonus once a year. The yearly
 * guard lives in the bonus row's metadata, checked in the same transaction.
 */
@Injectable()
export class BirthdayBonusService {
  private readonly logger = new Logger(BirthdayBonusService.name);

  constructor(private readonly prisma: PrismaService) {}

  @Cron("0 9 * * *", { timeZone: "Europe/Istanbul" })
  async runDaily(): Promise<void> {
    await withAdvisoryLock(
      this.prisma,
      "loyalty.birthdayBonus",
      async () => {
        const n = await this.runOnce();
        if (n > 0) this.logger.log(`birthday bonus given to ${n} customer(s)`);
      },
      this.logger,
    );
  }

  /** Returns how many customers got the bonus. */
  async runOnce(now = new Date()): Promise<number> {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Istanbul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    const year = get("year");
    const month = get("month");
    const day = get("day");

    // Birthdays are stored as a date; compare month/day only.
    const due = await this.prisma.$queryRaw<
      { id: string; tenantId: string }[]
    >(Prisma.sql`
      SELECT "id", "tenantId" FROM "customers"
      WHERE "birthday" IS NOT NULL
        AND EXTRACT(MONTH FROM "birthday") = ${month}
        AND EXTRACT(DAY FROM "birthday") = ${day}
      LIMIT 5000
    `);

    let given = 0;
    for (const c of due) {
      try {
        const ok = await this.giveOnce(c.id, c.tenantId, year);
        if (ok) given++;
      } catch (err: any) {
        this.logger.warn(
          `birthday bonus failed for customer=${c.id}: ${err?.message ?? err}`,
        );
      }
    }
    return given;
  }

  private giveOnce(customerId: string, tenantId: string, year: number) {
    return this.prisma.$transaction(
      async (tx) => {
        const points = (await loadLoyaltyConfig(tx, tenantId)).birthdayBonus;
        if (points <= 0) return false;
        const already = await tx.loyaltyTransaction.findFirst({
          where: {
            customerId,
            tenantId,
            type: LoyaltyTransactionType.BONUS,
            metadata: { path: ["birthdayYear"], equals: year },
          },
          select: { id: true },
        });
        if (already) return false;
        const customer = await tx.customer.findFirst({
          where: { id: customerId, tenantId },
          select: { loyaltyPoints: true },
        });
        if (!customer) return false;
        await tx.customer.updateMany({
          where: { id: customerId, tenantId },
          data: { loyaltyPoints: { increment: points } },
        });
        await tx.loyaltyTransaction.create({
          data: {
            tenantId,
            customerId,
            type: LoyaltyTransactionType.BONUS,
            points,
            description: `Doğum günü puanı: ${points} puan`,
            balanceBefore: customer.loyaltyPoints,
            balanceAfter: customer.loyaltyPoints + points,
            metadata: { kind: "birthday", birthdayYear: year },
          },
        });
        return true;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
}
