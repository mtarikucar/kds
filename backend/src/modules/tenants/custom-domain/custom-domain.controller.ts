import {
  Body,
  Controller,
  Delete,
  Get,
  Post,
  Put,
  Query,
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
import { DomainRegistrationService } from "./domain-registration.service";
import { RequiresFeature } from "../../subscriptions/decorators/requires-feature.decorator";
import { PlanFeature } from "../../../common/constants/subscription.enum";

class SetDomainDto {
  @IsString() @MaxLength(300) domain: string;
}

class SearchDomainDto {
  @IsString() @MaxLength(80) q: string;
}

@ApiTags("custom-domain")
@ApiBearerAuth()
@Controller("custom-domain")
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
export class CustomDomainController {
  constructor(
    private readonly domains: CustomDomainService,
    private readonly registrar: DomainRegistrationService,
  ) {}

  // ---- Buying a domain through HummyTummy (domain_registration add-on) ----
  // Search and picking are open before payment so the owner sees what they
  // are paying for; registering only ever happens once the add-on is paid.

  @Get("registration")
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "The domain bought (or picked) through HummyTummy" })
  registration(@Request() req: any) {
    return this.registrar.get(req.tenantId);
  }

  @Get("registration/search")
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "Check which extensions of a name can be bought" })
  search(@Request() req: any, @Query() dto: SearchDomainDto) {
    return this.registrar.search(dto.q, req.tenantId);
  }

  @Post("registration/reserve")
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: "Pick a domain; registers at once if the add-on is already paid",
  })
  reserve(@Request() req: any, @Body() dto: SetDomainDto) {
    return this.registrar.reserve(req.tenantId, dto.domain);
  }

  @Delete("registration")
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "Drop an unpaid or failed domain choice" })
  release(@Request() req: any) {
    return this.registrar.release(req.tenantId);
  }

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
