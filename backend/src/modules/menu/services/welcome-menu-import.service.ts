import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../../prisma/prisma.service";

/**
 * One free AI menu import per business.
 *
 * Typing a whole menu by hand is where new signups stall; reading it off a
 * photo, PDF or link is the fastest way to a working POS. That path is a paid
 * feature with prepaid credits, so a brand-new free-core tenant used to hit a
 * 403 on exactly the step that would have got them going. Every tenant now
 * gets ONE AI parse without the entitlement and without spending a credit.
 *
 * Claimed atomically (`updateMany ... where welcomeMenuImportUsedAt IS NULL`),
 * so two parallel uploads cannot both ride the free one; a parse that fails
 * gives it back, because the operator got nothing.
 */
@Injectable()
export class WelcomeMenuImportService {
  constructor(private readonly prisma: PrismaService) {}

  async isAvailable(tenantId: string): Promise<boolean> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { welcomeMenuImportUsedAt: true },
    });
    return !!tenant && tenant.welcomeMenuImportUsedAt === null;
  }

  /** Spend the free import. True when this call got it. */
  async take(tenantId: string): Promise<boolean> {
    const res = await this.prisma.tenant.updateMany({
      where: { id: tenantId, welcomeMenuImportUsedAt: null },
      data: { welcomeMenuImportUsedAt: new Date() },
    });
    return res.count === 1;
  }

  /** Give it back after a parse that produced nothing. */
  async giveBack(tenantId: string): Promise<void> {
    await this.prisma.tenant.updateMany({
      where: { id: tenantId },
      data: { welcomeMenuImportUsedAt: null },
    });
  }

  /**
   * Run one AI parse on the free allowance if it is still there; otherwise
   * hand control to `paid` (entitlement check + credit claim).
   */
  async runFreeOr<T>(
    tenantId: string,
    free: () => Promise<T>,
    paid: () => Promise<T>,
  ): Promise<T> {
    if (!(await this.take(tenantId))) return paid();
    try {
      return await free();
    } catch (err) {
      await this.giveBack(tenantId).catch(() => undefined);
      throw err;
    }
  }
}
