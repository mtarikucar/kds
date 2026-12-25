import {
  Body,
  Controller,
  Get,
  Patch,
  Query,
  StreamableFile,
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
import {
  ExportFileDto,
  ExportRangeDto,
  UpdateAccountCodesDto,
} from "../dto/accounting-export.dto";
import { AccountingExportService } from "../services/accounting-export.service";

/**
 * The branch's books as an Excel file for the accountant's program. Open on
 * every plan, like the cash and expense records it is made of.
 */
@ApiTags("accounting-export")
@ApiBearerAuth()
@Controller("accounting-export")
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
@Roles(UserRole.ADMIN, UserRole.MANAGER)
export class AccountingExportController {
  constructor(private readonly service: AccountingExportService) {}

  @Get("preview")
  @ApiOperation({ summary: "What the export of these days contains" })
  preview(@CurrentScope() scope: BranchScope, @Query() query: ExportRangeDto) {
    return this.service.preview(scope, query);
  }

  @Get("file")
  @ApiOperation({ summary: "The export as an Excel file" })
  async file(
    @CurrentScope() scope: BranchScope,
    @Query() query: ExportFileDto,
  ) {
    return new StreamableFile(await this.service.file(scope, query), {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      disposition: 'attachment; filename="accounting.xlsx"',
    });
  }

  @Get("account-codes")
  @ApiOperation({ summary: "Ledger codes the export writes" })
  accountCodes(@CurrentScope() scope: BranchScope) {
    return this.service.accountCodes(scope.tenantId);
  }

  @Patch("account-codes")
  @ApiOperation({ summary: "Set the ledger codes the accountant uses" })
  updateAccountCodes(
    @CurrentScope() scope: BranchScope,
    @Body() dto: UpdateAccountCodesDto,
  ) {
    return this.service.updateAccountCodes(scope.tenantId, dto.codes);
  }
}
