import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Roles } from "../../auth/decorators/roles.decorator";
import { UserRole } from "../../../common/constants/roles.enum";
import { CurrentScope } from "../../auth/decorators/current-scope.decorator";
import { BranchScope } from "../../../common/scoping/branch-scope";
import { CustomerAccountService } from "./customer-account.service";
import {
  CreateCollectionDto,
  SetCreditLimitDto,
} from "./customer-account.dto";

/** Cari hesap (veresiye): balances, statements, collections, limits. */
@ApiTags("customer-accounts")
@ApiBearerAuth()
@Controller("customer-accounts")
export class CustomerAccountController {
  constructor(private readonly svc: CustomerAccountService) {}

  @Get()
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Customers with an open account balance" })
  listOpen(@CurrentScope() scope: BranchScope) {
    return this.svc.listOpen(scope.tenantId);
  }

  @Get(":customerId")
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER)
  @ApiOperation({ summary: "Balance and statement of one customer" })
  getAccount(
    @CurrentScope() scope: BranchScope,
    @Param("customerId", ParseUUIDPipe) customerId: string,
    @Query("limit") limit?: string,
  ) {
    return this.svc.getAccount(
      scope.tenantId,
      customerId,
      limit ? parseInt(limit, 10) || 100 : 100,
    );
  }

  @Post(":customerId/collections")
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER)
  @ApiOperation({ summary: "Record money received against the balance" })
  collect(
    @CurrentScope() scope: BranchScope,
    @Param("customerId", ParseUUIDPipe) customerId: string,
    @Body() dto: CreateCollectionDto,
  ) {
    return this.svc.collect(scope, customerId, dto);
  }

  @Patch(":customerId/credit-limit")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Set or clear the customer's credit limit" })
  setCreditLimit(
    @CurrentScope() scope: BranchScope,
    @Param("customerId", ParseUUIDPipe) customerId: string,
    @Body() dto: SetCreditLimitDto,
  ) {
    return this.svc.setCreditLimit(scope.tenantId, customerId, dto.creditLimit);
  }
}
