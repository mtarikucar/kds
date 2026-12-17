import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Request,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { IsOptional, IsString, MaxLength } from "class-validator";
import { Response } from "express";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { TenantGuard } from "../auth/guards/tenant.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { Roles } from "../auth/decorators/roles.decorator";
import { SkipBranchScope } from "../auth/decorators/skip-branch-scope.decorator";
import { UserRole } from "../../common/constants/roles.enum";
import { PrivacyService } from "./privacy.service";

export class ClosureRequestDto {
  @IsString()
  @MaxLength(128)
  password: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

const EXPORT_THROTTLE = { default: { limit: 3, ttl: 60_000 } };

function sendJsonFile(res: Response, name: string, body: unknown) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
  res.send(JSON.stringify(body, null, 2));
}

@ApiTags("privacy")
@ApiBearerAuth()
@SkipBranchScope()
@Controller("privacy")
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
export class PrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  @Get("customers/:id/export")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Throttle(EXPORT_THROTTLE)
  @ApiOperation({ summary: "KVKK: everything stored about one guest" })
  async exportCustomer(
    @Param("id", ParseUUIDPipe) id: string,
    @Request() req,
    @Res() res: Response,
  ) {
    const data = await this.privacy.exportCustomer(req.tenantId, id);
    sendJsonFile(res, `musteri-verileri-${id.slice(0, 8)}.json`, data);
  }

  @Post("customers/:id/anonymize")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "KVKK: erase a guest's personal data" })
  anonymize(@Param("id", ParseUUIDPipe) id: string, @Request() req) {
    return this.privacy.anonymizeCustomer(req.tenantId, id);
  }

  @Get("business-export")
  @Roles(UserRole.ADMIN)
  @Throttle(EXPORT_THROTTLE)
  @ApiOperation({ summary: "Download all of the business's data as JSON" })
  async exportBusiness(@Request() req, @Res() res: Response) {
    const data = await this.privacy.exportBusiness(req.tenantId);
    const day = new Date().toISOString().slice(0, 10);
    sendJsonFile(res, `hummytummy-verileri-${day}.json`, data);
  }

  @Post("close-account")
  @Roles(UserRole.ADMIN)
  @Throttle({ default: { limit: 3, ttl: 300_000 } })
  @ApiOperation({ summary: "Ask HummyTummy to close the account" })
  closeAccount(@Body() dto: ClosureRequestDto, @Request() req) {
    return this.privacy.requestClosure(
      req.tenantId,
      req.user.id,
      dto.password,
      dto.reason,
    );
  }
}
