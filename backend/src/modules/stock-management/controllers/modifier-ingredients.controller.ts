import { Body, Controller, Get, Param, Put, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../../auth/guards/roles.guard";
import { TenantGuard } from "../../auth/guards/tenant.guard";
import { Roles } from "../../auth/decorators/roles.decorator";
import { UserRole } from "../../../common/constants/roles.enum";
import { RequiresFeature } from "../../subscriptions/decorators/requires-feature.decorator";
import { PlanFeature } from "../../../common/constants/subscription.enum";
import { CurrentScope } from "../../auth/decorators/current-scope.decorator";
import { BranchScope } from "../../../common/scoping/branch-scope";
import { SetModifierIngredientsDto } from "../dto/set-modifier-ingredients.dto";
import { ModifierIngredientsService } from "../services/modifier-ingredients.service";

@ApiTags("stock-management/modifier-ingredients")
@ApiBearerAuth()
@Controller("stock-management/modifier-ingredients")
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
@RequiresFeature(PlanFeature.INVENTORY_TRACKING)
export class ModifierIngredientsController {
  constructor(private readonly service: ModifierIngredientsService) {}

  @Get()
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.KITCHEN)
  @ApiOperation({ summary: "Every option with what it draws from stock" })
  findAll(@CurrentScope() scope: BranchScope) {
    return this.service.findAll(scope);
  }

  @Put(":modifierId")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Set what one portion of an option draws" })
  set(
    @Param("modifierId") modifierId: string,
    @Body() dto: SetModifierIngredientsDto,
    @CurrentScope() scope: BranchScope,
  ) {
    return this.service.set(scope, modifierId, dto.ingredients);
  }
}
