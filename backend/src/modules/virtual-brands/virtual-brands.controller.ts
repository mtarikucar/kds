import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Request,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from "class-validator";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { TenantGuard } from "../auth/guards/tenant.guard";
import { Roles } from "../auth/decorators/roles.decorator";
import { UserRole } from "../../common/constants/roles.enum";
import { OrderStatus } from "../../common/constants/order-status.enum";
import {
  getTenantTimezone,
  rangeEnd,
  rangeStart,
} from "../../common/helpers/timezone.helper";

export class CreateVirtualBrandDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name: string;

  @IsOptional()
  @IsString()
  @Matches(/^#[0-9a-fA-F]{6}$/)
  color?: string;
}

export class UpdateVirtualBrandDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @IsString()
  @Matches(/^#[0-9a-fA-F]{6}$/)
  color?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export interface BrandSalesRow {
  brandId: string | null;
  name: string | null;
  color: string | null;
  revenue: number;
  quantity: number;
  orderCount: number;
}

/**
 * Virtual brands (cloud kitchen): several delivery brands cooked in one
 * kitchen. A brand owns categories; an order belongs to the brands of the
 * categories its items come from. That drives the brand filter on order
 * lists and the per-brand sales report below.
 */
@ApiTags("virtual-brands")
@ApiBearerAuth()
@Controller("virtual-brands")
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
export class VirtualBrandsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER, UserRole.KITCHEN)
  @ApiOperation({ summary: "List virtual brands" })
  list(@Request() req) {
    return this.prisma.virtualBrand.findMany({
      where: { tenantId: req.tenantId },
      include: { _count: { select: { categories: true } } },
      orderBy: { name: "asc" },
    });
  }

  @Post()
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Create a virtual brand" })
  async create(@Request() req, @Body() dto: CreateVirtualBrandDto) {
    try {
      return await this.prisma.virtualBrand.create({
        data: {
          tenantId: req.tenantId,
          name: dto.name.trim(),
          color: dto.color ?? null,
        },
      });
    } catch (e) {
      throw this.mapError(e);
    }
  }

  @Patch(":id")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Update a virtual brand" })
  async update(
    @Request() req,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateVirtualBrandDto,
  ) {
    try {
      const res = await this.prisma.virtualBrand.updateMany({
        where: { id, tenantId: req.tenantId },
        data: {
          ...(dto.name !== undefined && { name: dto.name.trim() }),
          ...(dto.color !== undefined && { color: dto.color }),
          ...(dto.isActive !== undefined && { isActive: dto.isActive }),
        },
      });
      if (res.count === 0) throw new NotFoundException("Brand not found");
    } catch (e) {
      throw this.mapError(e);
    }
    return this.prisma.virtualBrand.findFirstOrThrow({
      where: { id, tenantId: req.tenantId },
    });
  }

  @Delete(":id")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({
    summary: "Delete a virtual brand (its categories move to the main brand)",
  })
  async remove(@Request() req, @Param("id", ParseUUIDPipe) id: string) {
    const res = await this.prisma.virtualBrand.deleteMany({
      where: { id, tenantId: req.tenantId },
    });
    if (res.count === 0) throw new NotFoundException("Brand not found");
    return { deleted: true };
  }

  @Get("sales")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Paid sales per virtual brand in a date window" })
  async sales(
    @Request() req,
    @Query("startDate") startDate?: string,
    @Query("endDate") endDate?: string,
    @Query("branchId") branchId?: string,
  ): Promise<BrandSalesRow[]> {
    const tz = await getTenantTimezone(this.prisma, req.tenantId);
    const end = endDate ? rangeEnd(endDate, tz) : new Date();
    const start = startDate
      ? rangeStart(startDate, tz)
      : new Date(end.getTime() - 30 * 86_400_000);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw new BadRequestException("startDate/endDate must be ISO dates");
    }
    const scope = req.scope;
    const allowed: string[] = req.user?.allowedBranchIds ?? [];
    const wildcard = scope?.role === UserRole.ADMIN && allowed.length === 0;
    const branch = wildcard
      ? branchId
      : branchId && allowed.includes(branchId)
        ? branchId
        : scope?.branchId;
    return brandSales(this.prisma, req.tenantId, start, end, branch);
  }

  private mapError(e: unknown) {
    if (
      e instanceof Prisma.PrismaClientKnownRequestError &&
      e.code === "P2002"
    ) {
      return new ConflictException("A brand with this name already exists");
    }
    return e;
  }
}

/**
 * Sum PAID order lines per brand. Combo parents carry 0₺ (money is on the
 * component lines) so they are skipped, like the top-products report.
 */
export async function brandSales(
  prisma: Pick<PrismaService, "orderItem" | "virtualBrand">,
  tenantId: string,
  start: Date,
  end: Date,
  branchId?: string,
): Promise<BrandSalesRow[]> {
  const items = await prisma.orderItem.findMany({
    where: {
      product: { productType: { not: "COMBO" } },
      order: {
        tenantId,
        ...(branchId ? { branchId } : {}),
        status: OrderStatus.PAID,
        createdAt: { gte: start, lte: end },
      },
    },
    select: {
      orderId: true,
      quantity: true,
      subtotal: true,
      product: { select: { category: { select: { virtualBrandId: true } } } },
    },
  });
  const brands = await prisma.virtualBrand.findMany({
    where: { tenantId },
    select: { id: true, name: true, color: true },
  });
  const byId = new Map(brands.map((b) => [b.id, b]));
  const rows = new Map<
    string,
    { revenue: Prisma.Decimal; quantity: number; orders: Set<string> }
  >();
  for (const it of items) {
    const key = it.product?.category?.virtualBrandId ?? "";
    const row = rows.get(key) ?? {
      revenue: new Prisma.Decimal(0),
      quantity: 0,
      orders: new Set<string>(),
    };
    row.revenue = row.revenue.add(it.subtotal ?? 0);
    row.quantity += it.quantity;
    row.orders.add(it.orderId);
    rows.set(key, row);
  }
  return [...rows.entries()]
    .map(([key, r]) => {
      const b = key ? byId.get(key) : undefined;
      return {
        brandId: key || null,
        name: b?.name ?? null,
        color: b?.color ?? null,
        revenue: r.revenue.toDecimalPlaces(2).toNumber(),
        quantity: r.quantity,
        orderCount: r.orders.size,
      };
    })
    .sort((a, b) => b.revenue - a.revenue);
}
