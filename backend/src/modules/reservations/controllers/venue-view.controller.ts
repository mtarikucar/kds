import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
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
import { TenantGuard } from "../../auth/guards/tenant.guard";
import { RolesGuard } from "../../auth/guards/roles.guard";
import { Roles } from "../../auth/decorators/roles.decorator";
import { CurrentScope } from "../../auth/decorators/current-scope.decorator";
import { RequiresFeature } from "../../subscriptions/decorators/requires-feature.decorator";
import { PlanFeature } from "../../../common/constants/subscription.enum";
import { UserRole } from "../../../common/constants/roles.enum";
import { BranchScope } from "../../../common/scoping/branch-scope";
import { UpdateVenueScanDto } from "../dto/venue-scan.dto";
import {
  MAX_SCAN_BYTES,
  VenueViewService,
} from "../services/venue-view.service";

/** What guests get to see of a branch while they pick a table. */
@ApiTags("venue-view")
@ApiBearerAuth()
@Controller("venue-view")
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
@RequiresFeature(PlanFeature.RESERVATION_SYSTEM)
@Roles(UserRole.ADMIN, UserRole.MANAGER)
export class VenueViewController {
  constructor(private readonly venueView: VenueViewService) {}

  @Get()
  @ApiOperation({ summary: "The branch's 3D scan and the view photos" })
  get(@CurrentScope() scope: BranchScope) {
    return this.venueView.get(scope);
  }

  @Post("scan")
  @UseInterceptors(
    FileInterceptor("file", { limits: { fileSize: MAX_SCAN_BYTES, files: 1 } }),
  )
  @ApiConsumes("multipart/form-data")
  @ApiOperation({ summary: "Upload a 3D scan (.spz); replaces the old one" })
  uploadScan(
    @UploadedFile() file: Express.Multer.File,
    @CurrentScope() scope: BranchScope,
  ) {
    if (!file) throw new BadRequestException("No file uploaded");
    return this.venueView.uploadScan(scope, file.buffer);
  }

  @Patch("scan")
  @ApiOperation({ summary: "Tables in the scan, first view, publishing" })
  updateScan(
    @Body() dto: UpdateVenueScanDto,
    @CurrentScope() scope: BranchScope,
  ) {
    return this.venueView.updateScan(scope, dto);
  }

  @Delete("scan")
  @ApiOperation({ summary: "Delete the 3D scan" })
  deleteScan(@CurrentScope() scope: BranchScope) {
    return this.venueView.deleteScan(scope);
  }

  @Post("tables/:id/photo")
  @UseInterceptors(
    FileInterceptor("image", {
      limits: { fileSize: 15 * 1024 * 1024, files: 1 },
    }),
  )
  @ApiConsumes("multipart/form-data")
  @ApiOperation({ summary: "Upload the view from a table" })
  uploadPhoto(
    @Param("id", new ParseUUIDPipe()) id: string,
    @UploadedFile() file: Express.Multer.File,
    @CurrentScope() scope: BranchScope,
  ) {
    if (!file) throw new BadRequestException("No file uploaded");
    return this.venueView.uploadPhoto(scope, id, file.buffer);
  }

  @Delete("tables/:id/photo")
  @ApiOperation({ summary: "Delete the view from a table" })
  deletePhoto(
    @Param("id", new ParseUUIDPipe()) id: string,
    @CurrentScope() scope: BranchScope,
  ) {
    return this.venueView.deletePhoto(scope, id);
  }
}
