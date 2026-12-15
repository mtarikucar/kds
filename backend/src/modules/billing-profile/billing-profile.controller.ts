import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Patch,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { IsBoolean } from "class-validator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { Roles } from "../auth/decorators/roles.decorator";
import { SkipBranchScope } from "../auth/decorators/skip-branch-scope.decorator";
import { UserRole } from "../../common/constants/roles.enum";
import { TenantBillingProfileService } from "./tenant-billing-profile.service";

export class SetAutoRenewDto {
  @IsBoolean()
  autoRenew!: boolean;
}

/**
 * Tenant panel: "Abonelik ve ödeme / Otomatik yenileme".
 *
 * ADMIN only — the stored card charges the account owner's money, so a
 * MANAGER must not be able to switch it on or swap it out.
 */
@ApiTags("billing")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@SkipBranchScope()
@Controller("v1/billing")
export class BillingProfileController {
  constructor(private readonly billing: TenantBillingProfileService) {}

  @Get("auto-renew")
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "Auto-renew state, stored card and next charge" })
  get(@Req() req: any) {
    return this.billing.summary(req.user.tenantId);
  }

  @Patch("auto-renew")
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: "Turn auto-renew on/off (on requires a stored card)",
  })
  set(@Req() req: any, @Body() body: SetAutoRenewDto) {
    return this.billing.setAutoRenew(req.user.tenantId, body.autoRenew);
  }

  @Delete("card")
  @Roles(UserRole.ADMIN)
  @HttpCode(200)
  @ApiOperation({
    summary: "Delete the stored card (also turns auto-renew off)",
  })
  removeCard(@Req() req: any) {
    return this.billing.removeCard(req.user.tenantId);
  }
}
