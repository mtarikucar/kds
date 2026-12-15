import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { Roles } from "../auth/decorators/roles.decorator";
import { UserRole } from "../../common/constants/roles.enum";
import { CurrentScope } from "../auth/decorators/current-scope.decorator";
import { BranchScope } from "../../common/scoping/branch-scope";
import { HotelPmsService } from "./hotel-pms.service";
import { HotelPmsSettingsService } from "./hotel-pms-settings.service";
import { SaveHotelPmsSettingsDto } from "./dto/hotel-pms.dto";

@ApiTags("Hotel PMS")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller("v1/hotel-pms")
export class HotelPmsController {
  constructor(
    private readonly pms: HotelPmsService,
    private readonly settings: HotelPmsSettingsService,
  ) {}

  @Get("status")
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER)
  @ApiOperation({ summary: "Is room charge available for this business?" })
  async status(@CurrentScope() scope: BranchScope) {
    return { enabled: await this.pms.isEnabled(scope.tenantId) };
  }

  @Get("in-house")
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER)
  @ApiOperation({ summary: "Guests staying at the hotel now, with rooms" })
  inHouse(@CurrentScope() scope: BranchScope) {
    return this.pms.listInHouse(scope.tenantId);
  }

  @Get("settings")
  @Roles(UserRole.ADMIN)
  getSettings(@CurrentScope() scope: BranchScope) {
    return this.settings.getStatus(scope.tenantId);
  }

  @Put("settings")
  @Roles(UserRole.ADMIN)
  saveSettings(
    @CurrentScope() scope: BranchScope,
    @Body() dto: SaveHotelPmsSettingsDto,
  ) {
    return this.settings.save(scope.tenantId, dto);
  }

  @Get("codes")
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary:
      "Departments and revenue accounts from HotelRunner (also tests the connection)",
  })
  codes(@CurrentScope() scope: BranchScope) {
    return this.pms.listCodes(scope.tenantId);
  }

  @Get("postings")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  postings(@CurrentScope() scope: BranchScope, @Query("limit") limit?: string) {
    return this.pms.listPostings(scope.tenantId, Number(limit) || 50);
  }

  @Post("postings/:id/retry-cancel")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  retryCancel(@CurrentScope() scope: BranchScope, @Param("id") id: string) {
    return this.pms.retryCancel(scope.tenantId, id);
  }
}
