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
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsString,
  IsUUID,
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
import { WheelService } from "./wheel.service";

class WheelSliceDto {
  @IsString() @MaxLength(40) label: string;
  @IsInt() @Min(0) @Max(100) weight: number;
  @IsBoolean() win: boolean;
}

export class WheelSettingsDto {
  @IsBoolean() enabled: boolean;
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => WheelSliceDto)
  slices: WheelSliceDto[];
  @IsInt() @Min(1) @Max(90) cooldownDays: number;
  @IsInt() @Min(1) @Max(90) validDays: number;
}

class SpinDto {
  @IsUUID() tenantId: string;
  @IsString() @MaxLength(64) token: string;
}

@ApiTags("wheel")
@ApiBearerAuth()
@Controller("wheel")
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
export class WheelController {
  constructor(private readonly wheel: WheelService) {}

  @Get("settings")
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER)
  @ApiOperation({ summary: "Çarkıfelek rules" })
  get(@Request() req: any) {
    return this.wheel.getConfig(req.tenantId);
  }

  @Put("settings")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Change the çarkıfelek rules" })
  save(@Request() req: any, @Body() dto: WheelSettingsDto) {
    return this.wheel.saveConfig(req.tenantId, dto);
  }

  @Get("prizes/:code")
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER)
  @Throttle({
    short: { ttl: 10_000, limit: 10 },
    long: { ttl: 60_000, limit: 60 },
  })
  @ApiOperation({ summary: "Look up a won prize by its code" })
  find(@Request() req: any, @Param("code") code: string) {
    return this.wheel.findPrize(req.tenantId, code);
  }

  @Post("prizes/:code/redeem")
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER)
  @ApiOperation({ summary: "Mark a won prize as used" })
  redeem(@Request() req: any, @Param("code") code: string) {
    return this.wheel.redeemPrize(req.tenantId, code, req.user?.id);
  }
}

@ApiTags("wheel")
@Public()
@Controller("customer-public/wheel")
export class WheelPublicController {
  constructor(private readonly wheel: WheelService) {}

  @Get()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiOperation({ summary: "The wheel, and when this guest can spin next" })
  view(@Query("tenantId") tenantId: string, @Query("token") token?: string) {
    return this.wheel.guestView(String(tenantId ?? ""), token || undefined);
  }

  @Post("spin")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: "Spin the wheel (server draws the result)" })
  spin(@Body() dto: SpinDto) {
    return this.wheel.spin(dto.tenantId, dto.token);
  }
}
