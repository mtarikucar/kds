import {
  Controller,
  DefaultValuePipe,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { UserRole } from "../../../common/constants/roles.enum";
import { BranchScope } from "../../../common/scoping/branch-scope";
import { CurrentScope } from "../../auth/decorators/current-scope.decorator";
import { Roles } from "../../auth/decorators/roles.decorator";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../../auth/guards/roles.guard";
import { TenantGuard } from "../../auth/guards/tenant.guard";
import { RequireEntitlement } from "../../entitlements/require-entitlement.decorator";
import { IncomingInvoicesService } from "../services/incoming-invoices.service";

@ApiTags("stock-management/incoming-invoices")
@ApiBearerAuth()
@Controller("stock-management/incoming-invoices")
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
@RequireEntitlement(
  { feature: "feature.inventoryTracking" },
  { integration: "integration.fiscal" },
)
@Roles(UserRole.ADMIN, UserRole.MANAGER)
export class IncomingInvoicesController {
  constructor(private readonly service: IncomingInvoicesService) {}

  @Get()
  @ApiOperation({ summary: "e-Faturas received from suppliers" })
  list(
    @CurrentScope() scope: BranchScope,
    @Query("days", new DefaultValuePipe(30), ParseIntPipe) days: number,
  ) {
    return this.service.list(scope, Math.min(Math.max(days, 1), 90));
  }

  @Get(":uuid")
  @ApiOperation({ summary: "One received e-Fatura with its lines" })
  read(
    @Param("uuid", ParseUUIDPipe) uuid: string,
    @CurrentScope() scope: BranchScope,
  ) {
    return this.service.read(scope, uuid.toLowerCase());
  }

  @Post(":uuid/import")
  @ApiOperation({ summary: "Take a received e-Fatura in as a vendor bill" })
  import(
    @Param("uuid", ParseUUIDPipe) uuid: string,
    @CurrentScope() scope: BranchScope,
  ) {
    return this.service.import(scope, uuid.toLowerCase());
  }
}
