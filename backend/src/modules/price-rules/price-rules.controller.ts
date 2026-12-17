import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Request,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { PrismaService } from "../../prisma/prisma.service";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { TenantGuard } from "../auth/guards/tenant.guard";
import { Roles } from "../auth/decorators/roles.decorator";
import { UserRole } from "../../common/constants/roles.enum";
import { PriceRulesService } from "./price-rules.service";

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export class BranchPriceEntryDto {
  @IsUUID()
  branchId: string;

  /** null removes the branch price (back to the catalog price). */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(10_000_000)
  price: number | null;
}

export class SetBranchPricesDto {
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => BranchPriceEntryDto)
  prices: BranchPriceEntryDto[];
}

export class HappyHourDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  name: string;

  @IsArray()
  @ArrayMaxSize(7)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  daysOfWeek: number[];

  @Matches(HHMM)
  startTime: string;

  @Matches(HHMM)
  endTime: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(90)
  discountPercent: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID("all", { each: true })
  categoryIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID("all", { each: true })
  productIds?: string[];

  @IsOptional()
  @IsUUID()
  branchId?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

/**
 * Branch prices (şube bazlı fiyat) and happy hours. Both feed the existing
 * campaign-aware pricing, so POS, QR menu and order totals agree.
 */
@ApiTags("price-rules")
@ApiBearerAuth()
@Controller("price-rules")
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
export class PriceRulesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: PriceRulesService,
  ) {}

  @Get("products/:productId/branch-prices")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Branch prices of a product" })
  async getBranchPrices(
    @Request() req,
    @Param("productId", ParseUUIDPipe) productId: string,
  ) {
    await this.assertProduct(req.tenantId, productId);
    return this.prisma.productBranchPrice.findMany({
      where: { tenantId: req.tenantId, productId },
      select: { branchId: true, price: true },
    });
  }

  @Put("products/:productId/branch-prices")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Set or clear branch prices of a product" })
  async setBranchPrices(
    @Request() req,
    @Param("productId", ParseUUIDPipe) productId: string,
    @Body() dto: SetBranchPricesDto,
  ) {
    const tenantId = req.tenantId;
    await this.assertProduct(tenantId, productId);
    const branchIds = [...new Set(dto.prices.map((p) => p.branchId))];
    const owned = await this.prisma.branch.count({
      where: { id: { in: branchIds }, tenantId },
    });
    if (owned !== branchIds.length) {
      throw new BadRequestException("Unknown branch");
    }
    await this.prisma.$transaction(
      dto.prices.map((p) =>
        p.price === null || p.price === undefined
          ? this.prisma.productBranchPrice.deleteMany({
              where: { tenantId, productId, branchId: p.branchId },
            })
          : this.prisma.productBranchPrice.upsert({
              where: {
                productId_branchId: { productId, branchId: p.branchId },
              },
              create: {
                tenantId,
                productId,
                branchId: p.branchId,
                price: p.price,
              },
              update: { price: p.price },
            }),
      ),
    );
    this.rules.invalidate(tenantId);
    return this.getBranchPrices(req, productId);
  }

  @Get("happy-hours")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "List happy hours" })
  listHappyHours(@Request() req) {
    return this.prisma.happyHourRule.findMany({
      where: { tenantId: req.tenantId },
      orderBy: [{ startTime: "asc" }, { name: "asc" }],
    });
  }

  @Post("happy-hours")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Create a happy hour" })
  async createHappyHour(@Request() req, @Body() dto: HappyHourDto) {
    const data = await this.validated(req.tenantId, dto);
    const row = await this.prisma.happyHourRule.create({
      data: { ...data, tenantId: req.tenantId },
    });
    this.rules.invalidate(req.tenantId);
    return row;
  }

  @Patch("happy-hours/:id")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Update a happy hour" })
  async updateHappyHour(
    @Request() req,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: HappyHourDto,
  ) {
    const data = await this.validated(req.tenantId, dto);
    const res = await this.prisma.happyHourRule.updateMany({
      where: { id, tenantId: req.tenantId },
      data,
    });
    if (res.count === 0) throw new NotFoundException("Happy hour not found");
    this.rules.invalidate(req.tenantId);
    return this.prisma.happyHourRule.findFirstOrThrow({
      where: { id, tenantId: req.tenantId },
    });
  }

  @Delete("happy-hours/:id")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Delete a happy hour" })
  async deleteHappyHour(
    @Request() req,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    const res = await this.prisma.happyHourRule.deleteMany({
      where: { id, tenantId: req.tenantId },
    });
    if (res.count === 0) throw new NotFoundException("Happy hour not found");
    this.rules.invalidate(req.tenantId);
    return { deleted: true };
  }

  private async assertProduct(tenantId: string, productId: string) {
    const p = await this.prisma.product.findFirst({
      where: { id: productId, tenantId },
      select: { id: true },
    });
    if (!p) throw new NotFoundException("Product not found");
  }

  private async validated(tenantId: string, dto: HappyHourDto) {
    if (dto.startTime === dto.endTime) {
      throw new BadRequestException("Start and end time must differ");
    }
    if (dto.daysOfWeek.length === 0) {
      throw new BadRequestException("Pick at least one day");
    }
    const categoryIds = [...new Set(dto.categoryIds ?? [])];
    const productIds = [...new Set(dto.productIds ?? [])];
    const [cats, prods, branch] = await Promise.all([
      categoryIds.length
        ? this.prisma.category.count({
            where: { id: { in: categoryIds }, tenantId },
          })
        : 0,
      productIds.length
        ? this.prisma.product.count({
            where: { id: { in: productIds }, tenantId },
          })
        : 0,
      dto.branchId
        ? this.prisma.branch.count({ where: { id: dto.branchId, tenantId } })
        : 1,
    ]);
    if (cats !== categoryIds.length || prods !== productIds.length || !branch) {
      throw new BadRequestException("Unknown category, product or branch");
    }
    return {
      name: dto.name.trim(),
      daysOfWeek: [...new Set(dto.daysOfWeek)].sort(),
      startTime: dto.startTime,
      endTime: dto.endTime,
      discountPercent: dto.discountPercent,
      categoryIds,
      productIds,
      branchId: dto.branchId ?? null,
      isActive: dto.isActive ?? true,
    };
  }
}
