import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../../auth/guards/roles.guard";
import { TenantGuard } from "../../auth/guards/tenant.guard";
import { Roles } from "../../auth/decorators/roles.decorator";
import { CurrentScope } from "../../auth/decorators/current-scope.decorator";
import { MachineAuth } from "../../auth/decorators/machine-auth.decorator";
import { BranchScope } from "../../../common/scoping/branch-scope";
import { UserRole } from "../../../common/constants/roles.enum";
import { KioskService } from "../kiosk.service";
import { RefreshScreenSessionDto } from "../dto/refresh-screen-session.dto";

/** Staff side: turn this device into a self-order kiosk, list and revoke. */
@ApiTags("Kiosk")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
@Roles(UserRole.ADMIN, UserRole.MANAGER)
@Controller("kiosk")
export class KioskAdminController {
  constructor(private readonly kiosk: KioskService) {}

  @Post("sessions")
  @ApiOperation({
    summary: "Start kiosk mode on this device (tokens returned once)",
  })
  start(@CurrentScope() scope: BranchScope) {
    return this.kiosk.start(scope.tenantId, scope.branchId);
  }

  @Get("sessions")
  list(@CurrentScope() scope: BranchScope) {
    return this.kiosk.list(scope.tenantId);
  }

  @Delete("sessions/:id")
  revoke(@CurrentScope() scope: BranchScope, @Param("id") id: string) {
    return this.kiosk.revoke(scope.tenantId, id);
  }
}

/** Device side: the kiosk rotates its own tokens with its refresh token. */
@ApiTags("Kiosk")
@MachineAuth()
@Throttle({ long: { ttl: 60_000, limit: 20 } })
@Controller("kiosk/device")
export class KioskDeviceController {
  constructor(private readonly kiosk: KioskService) {}

  @Post("refresh")
  @ApiOperation({ summary: "Rotate a kiosk's access + refresh tokens" })
  refresh(@Body() dto: RefreshScreenSessionDto) {
    return this.kiosk.refresh(dto.refreshToken);
  }
}
