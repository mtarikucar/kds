import { Body, Controller, Patch, Req, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { IsIn } from "class-validator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { Roles } from "../auth/decorators/roles.decorator";
import { SkipBranchScope } from "../auth/decorators/skip-branch-scope.decorator";
import { UserRole } from "../../common/constants/roles.enum";
import { BillingIntervalService } from "./billing-interval.service";

export class SetBillingIntervalDto {
  @IsIn(["annual", "monthly"])
  billingInterval!: "annual" | "monthly";
}

/**
 * `PATCH /v1/billing/interval` — yearly ↔ monthly, effective at the next
 * renewal. Lives in the licensing module (it re-prices renewal cycles); the
 * rest of `/v1/billing` is BillingProfileController. ADMIN only, like the
 * auto-renew switch: it decides how the owner's card is charged.
 */
@ApiTags("billing")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@SkipBranchScope()
@Controller("v1/billing")
export class BillingIntervalController {
  constructor(private readonly intervals: BillingIntervalService) {}

  @Patch("interval")
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: "Switch yearly/monthly billing (applies at the next renewal)",
  })
  set(@Req() req: any, @Body() body: SetBillingIntervalDto) {
    return this.intervals.setInterval(req.user.tenantId, body.billingInterval);
  }
}
