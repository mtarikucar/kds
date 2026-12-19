import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Request,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { Type } from "class-transformer";
import {
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from "class-validator";
import { Public } from "../../auth/decorators/public.decorator";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard";
import { TenantGuard } from "../../auth/guards/tenant.guard";
import { RolesGuard } from "../../auth/guards/roles.guard";
import { Roles } from "../../auth/decorators/roles.decorator";
import { UserRole } from "../../../common/constants/roles.enum";
import { PushService } from "./push.service";
import { PushCampaignService } from "./push-campaign.service";

class CampaignDto {
  @IsString() @MaxLength(60) title: string;
  @IsString() @MaxLength(200) body: string;
  @IsOptional() @IsISO8601() scheduledAt?: string;
}

class SubKeysDto {
  @IsString() @MaxLength(200) p256dh: string;
  @IsString() @MaxLength(100) auth: string;
}

class SubscriptionDto {
  @IsString() @MaxLength(1000) endpoint: string;
  @ValidateNested() @Type(() => SubKeysDto) keys: SubKeysDto;
}

class SubscribeDto {
  @IsUUID() tenantId: string;
  @IsOptional() @IsString() @MaxLength(64) token?: string;
  @IsOptional() @IsString() @MaxLength(300) origin?: string;
  @ValidateNested() @Type(() => SubscriptionDto) subscription: SubscriptionDto;
}

class UnsubscribeDto {
  @IsString() @MaxLength(1000) endpoint: string;
}

@ApiTags("push-campaigns")
@ApiBearerAuth()
@Controller("push-campaigns")
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
export class PushCampaignController {
  constructor(private readonly campaigns: PushCampaignService) {}

  @Get()
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({
    summary: "Subscribers, recent campaigns, quiet-hour suggestions",
  })
  overview(@Request() req: any) {
    return this.campaigns.overview(req.tenantId);
  }

  @Post()
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Send now or schedule a notification campaign" })
  create(@Request() req: any, @Body() dto: CampaignDto) {
    return this.campaigns.create(req.tenantId, req.user?.id, dto);
  }

  @Delete(":id")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Cancel a scheduled campaign" })
  cancel(@Request() req: any, @Param("id", ParseUUIDPipe) id: string) {
    return this.campaigns.cancel(req.tenantId, id);
  }
}

@Public()
@Controller("customer-public/push")
export class PushPublicController {
  constructor(private readonly push: PushService) {}

  @Get("key")
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({ summary: "VAPID public key for PushManager.subscribe" })
  key() {
    return this.push.publicKey();
  }

  @Post("subscribe")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: "Guest allows notifications from this restaurant" })
  subscribe(@Body() dto: SubscribeDto) {
    return this.push.subscribe(dto);
  }

  @Post("unsubscribe")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: "Guest turns notifications off" })
  unsubscribe(@Body() dto: UnsubscribeDto) {
    return this.push.unsubscribe(dto.endpoint);
  }
}
