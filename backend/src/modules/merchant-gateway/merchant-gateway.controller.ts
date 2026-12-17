import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Post,
  Put,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { Roles } from "../auth/decorators/roles.decorator";
import { UserRole } from "../../common/constants/roles.enum";
import { CurrentScope } from "../auth/decorators/current-scope.decorator";
import { BranchScope } from "../../common/scoping/branch-scope";
import { MerchantGatewayService } from "./merchant-gateway.service";
import { SaveMerchantGatewayDto } from "./dto/save-merchant-gateway.dto";

@ApiTags("Merchant gateway (QR self-pay)")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller("v1/merchant-gateway")
export class MerchantGatewayController {
  constructor(private readonly gateway: MerchantGatewayService) {}

  @Get()
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "Restaurant's own virtual POS for QR self-pay" })
  get(@CurrentScope() scope: BranchScope) {
    return this.gateway.getStatus(scope.tenantId);
  }

  @Put()
  @Roles(UserRole.ADMIN)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: "Save + verify the restaurant's PayTR/iyzico keys" })
  save(
    @CurrentScope() scope: BranchScope,
    @Body() dto: SaveMerchantGatewayDto,
  ) {
    return this.gateway.save(scope.tenantId, dto);
  }

  @Post("test")
  @HttpCode(200)
  @Roles(UserRole.ADMIN)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  test(@CurrentScope() scope: BranchScope) {
    return this.gateway.test(scope.tenantId);
  }

  @Delete()
  @Roles(UserRole.ADMIN)
  remove(@CurrentScope() scope: BranchScope) {
    return this.gateway.remove(scope.tenantId);
  }
}
