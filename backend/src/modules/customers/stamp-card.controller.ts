import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Query,
  Request,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { Public } from "../auth/decorators/public.decorator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { TenantGuard } from "../auth/guards/tenant.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { Roles } from "../auth/decorators/roles.decorator";
import { UserRole } from "../../common/constants/roles.enum";
import { StampCardService } from "./stamp-card.service";
import { CustomerSessionService } from "./customer-session.service";

class StampBonusWindowDto {
  @IsArray()
  @ArrayMaxSize(7)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  daysOfWeek: number[];
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) startTime: string;
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) endTime: string;
  @IsInt() @Min(2) @Max(5) multiplier: number;
}

export class StampCardSettingsDto {
  @IsBoolean() enabled: boolean;
  @IsInt() @Min(2) @Max(30) stampsRequired: number;
  @IsString() @MaxLength(60) rewardLabel: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID("all", { each: true })
  productIds?: string[];
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID("all", { each: true })
  categoryIds?: string[];
  @IsOptional() @IsInt() @Min(1) @Max(20) maxStampsPerOrder?: number;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => StampBonusWindowDto)
  bonusWindows?: StampBonusWindowDto[];
}

class AddStampsDto {
  @IsInt() @Min(1) @Max(20) count: number;
}

class JoinStampCardDto {
  @IsUUID() tenantId: string;
  @IsOptional() @IsString() @MaxLength(60) name?: string;
  @IsOptional() @IsString() @MaxLength(128) sessionId?: string;
}

class LinkStampCardDto {
  @IsString() @MaxLength(128) sessionId: string;
  @IsString() @MaxLength(64) token: string;
}

/** Staff side: settings and the till ("kodu göster" → add stamp / reward). */
@ApiTags("stamp-card")
@ApiBearerAuth()
@Controller("stamp-card")
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
export class StampCardController {
  constructor(private readonly stamps: StampCardService) {}

  @Get("settings")
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER)
  @ApiOperation({ summary: "Stamp card rules" })
  getSettings(@Request() req: any) {
    return this.stamps.getConfig(req.tenantId);
  }

  @Put("settings")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Change the stamp card rules" })
  saveSettings(@Request() req: any, @Body() dto: StampCardSettingsDto) {
    return this.stamps.saveConfig(req.tenantId, dto);
  }

  @Get("cards/:code")
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER)
  @Throttle({
    short: { ttl: 10_000, limit: 10 },
    long: { ttl: 60_000, limit: 60 },
  })
  @ApiOperation({ summary: "Look up a guest's card by the code they show" })
  find(@Request() req: any, @Param("code") code: string) {
    return this.stamps.findByCode(req.tenantId, code);
  }

  @Post("cards/:code/stamps")
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER)
  @ApiOperation({ summary: "Add stamps at the till" })
  add(
    @Request() req: any,
    @Param("code") code: string,
    @Body() dto: AddStampsDto,
  ) {
    return this.stamps.addStampsByCode(
      req.tenantId,
      code,
      dto.count,
      req.user?.id,
    );
  }

  @Post("cards/:code/redeem")
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER)
  @ApiOperation({ summary: "Give the reward of a full card" })
  redeem(@Request() req: any, @Param("code") code: string) {
    return this.stamps.redeemByCode(req.tenantId, code, req.user?.id);
  }
}

/** Guest side (QR menu / installed app): no login, a device token. */
@ApiTags("stamp-card")
@Public()
@Controller("customer-public/stamp-card")
export class StampCardPublicController {
  constructor(
    private readonly stamps: StampCardService,
    private readonly sessions: CustomerSessionService,
  ) {}

  @Get("info")
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiOperation({ summary: "Is the stamp card on, and its rules" })
  async info(@Query("tenantId") tenantId: string) {
    const cfg = await this.stamps.getConfig(String(tenantId ?? ""));
    if (!cfg.enabled) return { enabled: false };
    const m = await this.stamps.currentMultiplier(tenantId, cfg);
    return this.stamps.view(cfg, 0, m);
  }

  @Post("join")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: "Create the guest's stamp card on this phone" })
  async join(@Body() dto: JoinStampCardDto) {
    const res = await this.stamps.join(dto.tenantId, dto.name);
    if (dto.sessionId) {
      await this.linkQuietly(dto.sessionId, dto.tenantId, res.token);
    }
    return res;
  }

  // Repeated here (class is already @Public) so per-method route audits see it.
  @Public()
  @Get("me")
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiOperation({ summary: "The guest's own card (device token)" })
  me(@Query("tenantId") tenantId: string, @Query("token") token: string) {
    return this.stamps.getGuestCard(
      String(tenantId ?? ""),
      String(token ?? ""),
    );
  }

  @Post("link")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({
    summary: "Attach the card to this visit so paid orders earn stamps",
  })
  async link(@Body() dto: LinkStampCardDto) {
    const session = await this.sessions.requireSession(dto.sessionId);
    const customer = await this.stamps.customerByToken(
      session.tenantId,
      dto.token,
    );
    if (session.customerId !== customer.id) {
      await this.sessions.linkCustomerToSession(dto.sessionId, customer.id);
    }
    return { linked: true };
  }

  private async linkQuietly(
    sessionId: string,
    tenantId: string,
    token: string,
  ) {
    try {
      const session = await this.sessions.requireSession(sessionId);
      if (session.tenantId !== tenantId) return;
      const c = await this.stamps.customerByToken(tenantId, token);
      await this.sessions.linkCustomerToSession(sessionId, c.id);
    } catch {
      /* best-effort: the card works without the link */
    }
  }
}
