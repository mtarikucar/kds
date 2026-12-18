import { Controller, Get, Request, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../../auth/guards/roles.guard";
import { TenantGuard } from "../../auth/guards/tenant.guard";
import { Roles } from "../../auth/decorators/roles.decorator";
import { SkipBranchScope } from "../../auth/decorators/skip-branch-scope.decorator";
import { UserRole } from "../../../common/constants/roles.enum";
import { SetupProgressService } from "./setup-progress.service";

@ApiTags("onboarding")
@ApiBearerAuth()
@Controller("onboarding")
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
export class SetupProgressController {
  constructor(private readonly progress: SetupProgressService) {}

  @Get("progress")
  @SkipBranchScope()
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({
    summary: "How far the business is on the way to its first order",
  })
  get(@Request() req) {
    return this.progress.get(req.tenantId);
  }
}
