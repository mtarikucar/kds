import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import { BranchScope } from "../../../common/scoping/branch-scope";
import { CreateCollectionDto } from "./customer-account.dto";

const CUSTOMER_SUMMARY = {
  id: true,
  name: true,
  phone: true,
  accountBalance: true,
  creditLimit: true,
} as const;

@Injectable()
export class CustomerAccountService {
  constructor(private readonly prisma: PrismaService) {}

  /** Customers who owe money (or hold credit), largest debt first. */
  async listOpen(tenantId: string) {
    return this.prisma.customer.findMany({
      where: { tenantId, NOT: { accountBalance: 0 } },
      select: CUSTOMER_SUMMARY,
      orderBy: { accountBalance: "desc" },
      take: 500,
    });
  }

  /** Balance, limit and the latest ledger rows (newest first). */
  async getAccount(tenantId: string, customerId: string, limit = 100) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, tenantId },
      select: CUSTOMER_SUMMARY,
    });
    if (!customer) throw new NotFoundException("Customer not found");
    const entries = await this.prisma.customerAccountEntry.findMany({
      where: { tenantId, customerId },
      orderBy: { createdAt: "desc" },
      take: Math.min(Math.max(limit, 1), 500),
    });
    return { customer, entries };
  }

  async setCreditLimit(
    tenantId: string,
    customerId: string,
    creditLimit: number | null | undefined,
  ) {
    const found = await this.prisma.customer.findFirst({
      where: { id: customerId, tenantId },
      select: { id: true },
    });
    if (!found) throw new NotFoundException("Customer not found");
    return this.prisma.customer.update({
      where: { id: customerId },
      data: { creditLimit: creditLimit ?? null },
      select: CUSTOMER_SUMMARY,
    });
  }

  /**
   * Record money received against the balance. A cash collection also lands
   * in the cash drawer as an approved CASH_IN, so the shift's expected cash
   * includes it and the drawer still balances at close.
   */
  async collect(
    scope: BranchScope,
    customerId: string,
    dto: CreateCollectionDto,
  ) {
    const amount = new Prisma.Decimal(dto.amount);
    try {
      return await this.prisma.$transaction(async (tx) => {
        if (dto.idempotencyKey) {
          const existing = await tx.customerAccountEntry.findFirst({
            where: {
              tenantId: scope.tenantId,
              customerId,
              idempotencyKey: dto.idempotencyKey,
            },
          });
          if (existing) return existing;
        }
        const customer = await tx.customer.findFirst({
          where: { id: customerId, tenantId: scope.tenantId },
          select: { id: true, name: true },
        });
        if (!customer) throw new NotFoundException("Customer not found");

        const updated = await tx.customer.update({
          where: { id: customerId },
          data: { accountBalance: { decrement: amount } },
          select: { accountBalance: true },
        });
        if (new Prisma.Decimal(updated.accountBalance).lt(0)) {
          throw new BadRequestException(
            `Collection exceeds the balance (${new Prisma.Decimal(updated.accountBalance).add(amount).toFixed(2)})`,
          );
        }

        const entry = await tx.customerAccountEntry.create({
          data: {
            tenantId: scope.tenantId,
            branchId: scope.branchId,
            customerId,
            type: "COLLECTION",
            amount,
            balanceAfter: updated.accountBalance,
            method: dto.method,
            note: dto.note ?? null,
            createdById: scope.userId,
            idempotencyKey: dto.idempotencyKey ?? null,
          },
        });

        if (dto.method === "CASH") {
          await tx.cashDrawerMovement.create({
            data: {
              type: "CASH_IN",
              amount,
              reason: "CUSTOMER_ACCOUNT_COLLECTION",
              notes: `Cari tahsilat: ${customer.name}`,
              userId: scope.userId,
              tenantId: scope.tenantId,
              branchId: scope.branchId,
              approvalStatus: "APPROVED",
            },
          });
        }
        return entry;
      });
    } catch (err) {
      // Concurrent retry with the same key: return the row that won.
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002" &&
        dto.idempotencyKey
      ) {
        const existing = await this.prisma.customerAccountEntry.findFirst({
          where: {
            tenantId: scope.tenantId,
            customerId,
            idempotencyKey: dto.idempotencyKey,
          },
        });
        if (existing) return existing;
      }
      throw err;
    }
  }
}
