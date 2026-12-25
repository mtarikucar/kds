import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../../auth/guards/roles.guard";
import { TenantGuard } from "../../auth/guards/tenant.guard";
import { Roles } from "../../auth/decorators/roles.decorator";
import { CurrentScope } from "../../auth/decorators/current-scope.decorator";
import { UserRole } from "../../../common/constants/roles.enum";
import { PlanFeature } from "../../../common/constants/subscription.enum";
import { BranchScope } from "../../../common/scoping/branch-scope";
import { RequiresFeature } from "../../subscriptions/decorators/requires-feature.decorator";
import { CommitStockImportDto } from "../dto/stock-import.dto";
import { StockImportService } from "../services/stock-import.service";

@ApiTags("stock-management/items")
@ApiBearerAuth()
@Controller("stock-management/items/import")
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
@RequiresFeature(PlanFeature.INVENTORY_TRACKING)
export class StockImportController {
  constructor(private readonly service: StockImportService) {}

  @Get("sheet")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "The branch's stock list as an Excel file" })
  async sheet(
    @CurrentScope() scope: BranchScope,
    @Query("lang") lang?: string,
  ) {
    return new StreamableFile(await this.service.sheet(scope, lang ?? "en"), {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      disposition: 'attachment; filename="stock.xlsx"',
    });
  }

  @Post("parse")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiConsumes("multipart/form-data")
  @ApiOperation({ summary: "Read an Excel/CSV stock list (saves nothing)" })
  @UseInterceptors(
    FileInterceptor("file", { limits: { fileSize: 5 * 1024 * 1024 } }),
  )
  parse(
    @CurrentScope() scope: BranchScope,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException("a file is required");
    return this.service.parse(scope, file);
  }

  @Post("commit")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({
    summary: "Create new items and bring listed ones to the sheet's quantity",
  })
  commit(
    @CurrentScope() scope: BranchScope,
    @Body() dto: CommitStockImportDto,
  ) {
    return this.service.commit(scope, dto.rows);
  }
}
