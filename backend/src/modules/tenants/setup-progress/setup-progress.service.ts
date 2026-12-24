import { PEOPLE_ONLY } from "../../../common/constants/device-account";
import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../../prisma/prisma.service";
import { UserRole } from "../../../common/constants/roles.enum";

/**
 * What a new business has done so far on the way to its first order. Drives
 * the dashboard's setup checklist, the first-order coach and the quick-setup
 * page. Counts only — cheap enough to poll while the coach is on screen.
 *
 * "Set up" matches SetupReminderService: at least MIN_PRODUCTS products and
 * one order.
 */
export const MIN_PRODUCTS = 3;

export interface SetupProgress {
  products: number;
  tables: number;
  orders: number;
  paidOrders: number;
  staff: number;
  /** The quick-setup checklist is done: menu, a table and a first order. */
  ready: boolean;
}

@Injectable()
export class SetupProgressService {
  constructor(private readonly prisma: PrismaService) {}

  async get(tenantId: string): Promise<SetupProgress> {
    const [products, tables, orders, paidOrders, staff] = await Promise.all([
      this.prisma.product.count({ where: { tenantId } }),
      this.prisma.table.count({ where: { tenantId } }),
      this.prisma.order.count({ where: { tenantId } }),
      this.prisma.order.count({ where: { tenantId, status: "PAID" } }),
      this.prisma.user.count({
        where: { tenantId, role: { not: UserRole.ADMIN }, ...PEOPLE_ONLY },
      }),
    ]);
    return {
      products,
      tables,
      orders,
      paidOrders,
      staff,
      ready: products >= MIN_PRODUCTS && tables > 0 && orders > 0,
    };
  }
}
