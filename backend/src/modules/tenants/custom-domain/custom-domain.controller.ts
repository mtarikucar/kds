import {
  Body,
  Controller,
  Delete,
  Get,
  Post,
  Put,
  Request,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { IsString, MaxLength } from "class-validator";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard";
import { TenantGuard } from "../../auth/guards/tenant.guard";
import { RolesGuard } from "../../auth/guards/roles.guard";
import { Roles } from "../../auth/decorators/roles.decorator";
import { UserRole } from "../../../common/constants/roles.enum";
import { CustomDomainService } from "./custom-domain.service";
import { RequiresFeature } from "../../subscriptions/decorators/requires-feature.decorator";
import { PlanFeature } from "../../../common/constants/subscription.enum";

class SetDomainDto {
  @IsString() @MaxLength(300) domain: string;
}

@ApiTags("custom-domain")
@ApiBearerAuth()
@Controller("custom-domain")
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
export class CustomDomainController {
  constructor(private readonly domains: CustomDomainService) {}

  @Get()
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: "The restaurant's own domain and its DNS/certificate status",
  })
  get(@Request() req: any) {
    return this.domains.get(req.tenantId);
  }

  @Put()
  @Roles(UserRole.ADMIN)
  @RequiresFeature(PlanFeature.CUSTOM_DOMAIN)
  @ApiOperation({ summary: "Connect (or change) the restaurant's own domain" })
  set(@Request() req: any, @Body() dto: SetDomainDto) {
    return this.domains.set(req.tenantId, dto.domain);
  }

  @Post("check")
  @Roles(UserRole.ADMIN)
  @RequiresFeature(PlanFeature.CUSTOM_DOMAIN)
  @ApiOperation({ summary: "Re-check DNS and certificate now" })
  check(@Request() req: any) {
    return this.domains.check(req.tenantId);
  }

  @Delete()
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "Disconnect the restaurant's own domain" })
  remove(@Request() req: any) {
    return this.domains.remove(req.tenantId);
  }
}
