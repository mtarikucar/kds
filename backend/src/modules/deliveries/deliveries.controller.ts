import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { TenantGuard } from "../auth/guards/tenant.guard";
import { Roles } from "../auth/decorators/roles.decorator";
import { CurrentScope } from "../auth/decorators/current-scope.decorator";
import { BranchScope } from "../../common/scoping/branch-scope";
import { UserRole } from "../../common/constants/roles.enum";
import { DeliveriesService } from "./deliveries.service";
import {
  AssignCourierDto,
  CourierReportQueryDto,
  CustomerLookupQueryDto,
} from "./deliveries.dto";

const STAFF = [UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER] as const;

@ApiTags("deliveries")
@ApiBearerAuth()
@Controller("deliveries")
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
export class DeliveriesController {
  constructor(private readonly deliveries: DeliveriesService) {}

  @Get()
  @Roles(...STAFF)
  @ApiOperation({ summary: "Delivery board: open runs and today's delivered" })
  board(@CurrentScope() scope: BranchScope) {
    return this.deliveries.listBoard(scope);
  }

  @Get("mine")
  @Roles(UserRole.COURIER)
  @ApiOperation({ summary: "The signed-in courier's runs" })
  mine(@CurrentScope() scope: BranchScope) {
    return this.deliveries.listMine(scope);
  }

  @Get("couriers")
  @Roles(...STAFF)
  @ApiOperation({ summary: "Couriers of this branch with open run counts" })
  couriers(@CurrentScope() scope: BranchScope) {
    return this.deliveries.listCouriers(scope);
  }

  @Get("customer-lookup")
  @Roles(...STAFF)
  @ApiOperation({ summary: "Known customer by phone (name + last address)" })
  lookup(
    @CurrentScope() scope: BranchScope,
    @Query() q: CustomerLookupQueryDto,
  ) {
    return this.deliveries.lookupCustomer(scope, q.phone);
  }

  @Get("courier-report")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Per-courier runs, times and cash to hand in" })
  report(
    @CurrentScope() scope: BranchScope,
    @Query() q: CourierReportQueryDto,
  ) {
    return this.deliveries.courierReport(scope, q.from, q.to);
  }

  @Post(":orderId/assign")
  @Roles(...STAFF)
  assign(
    @CurrentScope() scope: BranchScope,
    @Param("orderId", ParseUUIDPipe) orderId: string,
    @Body() dto: AssignCourierDto,
  ) {
    return this.deliveries.assign(scope, orderId, dto.courierId);
  }

  @Delete(":orderId/assign")
  @Roles(...STAFF)
  unassign(
    @CurrentScope() scope: BranchScope,
    @Param("orderId", ParseUUIDPipe) orderId: string,
  ) {
    return this.deliveries.unassign(scope, orderId);
  }

  @Post(":orderId/dispatch")
  @Roles(...STAFF, UserRole.COURIER)
  dispatch(
    @CurrentScope() scope: BranchScope,
    @Param("orderId", ParseUUIDPipe) orderId: string,
  ) {
    return this.deliveries.dispatch(scope, orderId);
  }

  @Post(":orderId/delivered")
  @Roles(...STAFF, UserRole.COURIER)
  delivered(
    @CurrentScope() scope: BranchScope,
    @Param("orderId", ParseUUIDPipe) orderId: string,
  ) {
    return this.deliveries.markDelivered(scope, orderId);
  }
}
