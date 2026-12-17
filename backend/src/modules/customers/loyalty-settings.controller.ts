import { Body, Controller, Get, Put, Request, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  IsNumber,
  IsOptional,
  Max,
  Min,
  ValidateNested,
} from "class-validator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { TenantGuard } from "../auth/guards/tenant.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { Roles } from "../auth/decorators/roles.decorator";
import { UserRole } from "../../common/constants/roles.enum";
import { PrismaService } from "../../prisma/prisma.service";
import {
  loadLoyaltyConfig,
  resolveLoyaltyConfig,
  serializeLoyaltyConfig,
  TIER_ORDER,
} from "./loyalty-config";

class TierRuleDto {
  @IsOptional() @IsNumber() @Min(0) @Max(10_000_000) threshold?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(10) multiplier?: number;
}

class TiersDto {
  @IsOptional() @ValidateNested() @Type(() => TierRuleDto) BRONZE?: TierRuleDto;
  @IsOptional() @ValidateNested() @Type(() => TierRuleDto) SILVER?: TierRuleDto;
  @IsOptional() @ValidateNested() @Type(() => TierRuleDto) GOLD?: TierRuleDto;
  @IsOptional()
  @ValidateNested()
  @Type(() => TierRuleDto)
  PLATINUM?: TierRuleDto;
}

export class UpdateLoyaltySettingsDto {
  @IsOptional() @IsNumber() @Min(0) @Max(1000) pointsPerCurrencyUnit?: number;
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(100)
  currencyPerPoint?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000) minRedeemPoints?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000) welcomeBonus?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000) birthdayBonus?: number;
  @IsOptional() @ValidateNested() @Type(() => TiersDto) tiers?: TiersDto;
}

/**
 * Sadakat kuralları: earn rate, point value, minimum spend, welcome and
 * birthday bonuses, tier thresholds and multipliers. Stored on the
 * tenant-default PosSettings row.
 */
@ApiTags("customers")
@ApiBearerAuth()
@Controller("loyalty-settings")
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
export class LoyaltySettingsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER)
  @ApiOperation({ summary: "This business's loyalty rules" })
  async get(@Request() req: any) {
    return serializeLoyaltyConfig(
      await loadLoyaltyConfig(this.prisma, req.tenantId),
    );
  }

  @Put()
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "Change the loyalty rules (ADMIN)" })
  async put(@Request() req: any, @Body() dto: UpdateLoyaltySettingsDto) {
    const tenantId: string = req.tenantId;
    const stored = {
      pointsPerCurrencyUnit: dto.pointsPerCurrencyUnit,
      currencyPerPoint: dto.currencyPerPoint,
      minRedeemPoints: dto.minRedeemPoints,
      welcomeBonus: dto.welcomeBonus,
      birthdayBonus: dto.birthdayBonus,
      tiers: Object.fromEntries(
        TIER_ORDER.map((k) => [k, { ...(dto.tiers?.[k] ?? {}) }]),
      ),
    };
    // Normalise through the resolver so what we store is what applies
    // (out-of-range or misordered values come back as the defaults).
    const resolved = serializeLoyaltyConfig(resolveLoyaltyConfig(stored));
    const existing = await this.prisma.posSettings.findFirst({
      where: { tenantId, branchId: null },
      select: { id: true },
    });
    if (existing) {
      await this.prisma.posSettings.update({
        where: { id: existing.id },
        data: { loyaltySettings: resolved as any },
      });
    } else {
      await this.prisma.posSettings.create({
        data: { tenantId, loyaltySettings: resolved as any },
      });
    }
    return resolved;
  }
}
