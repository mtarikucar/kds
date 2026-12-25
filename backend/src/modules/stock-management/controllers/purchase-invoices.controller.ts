import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation } from "@nestjs/swagger";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../../auth/guards/roles.guard";
import { TenantGuard } from "../../auth/guards/tenant.guard";
import { Roles } from "../../auth/decorators/roles.decorator";
import { UserRole } from "../../../common/constants/roles.enum";
import { RequiresFeature } from "../../subscriptions/decorators/requires-feature.decorator";
import { PlanFeature } from "../../../common/constants/subscription.enum";
import { PurchaseInvoicesService } from "../services/purchase-invoices.service";
import { CreatePurchaseInvoiceDto } from "../dto/create-purchase-invoice.dto";
import { PayPurchaseInvoiceDto } from "../dto/pay-purchase-invoice.dto";
import { SupplierReturnsService } from "../services/supplier-returns.service";
import { BillReturnDto } from "../dto/bill-return.dto";
import { RequireEntitlement } from "../../entitlements/require-entitlement.decorator";
import { SupplierReturnDto } from "../dto/supplier-return.dto";
import { CurrentScope } from "../../auth/decorators/current-scope.decorator";
import { BranchScope } from "../../../common/scoping/branch-scope";

@ApiTags("stock-management/purchase-invoices")
@ApiBearerAuth()
@Controller("stock-management/purchase-invoices")
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
@RequiresFeature(PlanFeature.INVENTORY_TRACKING)
export class PurchaseInvoicesController {
  constructor(
    private readonly service: PurchaseInvoicesService,
    private readonly returns: SupplierReturnsService,
  ) {}

  @Post()
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({
    summary: "Record a vendor bill (3-way matched if a PO is linked)",
  })
  create(
    @CurrentScope() scope: BranchScope,
    @Body() dto: CreatePurchaseInvoiceDto,
  ) {
    return this.service.create(scope, scope.userId, dto);
  }

  @Post("supplier-return")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Return received stock to a supplier (RMA)" })
  supplierReturn(
    @CurrentScope() scope: BranchScope,
    @Body() dto: SupplierReturnDto,
  ) {
    return this.service.createSupplierReturn(scope, dto);
  }

  @Get()
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "List vendor bills" })
  list(
    @CurrentScope() scope: BranchScope,
    @Query("status") status?: string,
    @Query("supplierId") supplierId?: string,
  ) {
    return this.service.list(scope, { status, supplierId });
  }

  @Get("ap-aging")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Accounts-payable aging (unpaid bills by age)" })
  apAging(@CurrentScope() scope: BranchScope) {
    return this.service.getApAging(scope);
  }

  @Get(":id/match")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({
    summary: "3-way match breakdown (ordered/received/invoiced)",
  })
  getMatch(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentScope() scope: BranchScope,
  ) {
    return this.service.getMatch(scope, id);
  }

  @Patch(":id/approve")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Approve a bill for payment" })
  approve(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentScope() scope: BranchScope,
  ) {
    return this.service.approve(scope, id);
  }

  @Patch(":id/mark-paid")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Mark an approved bill as paid" })
  markPaid(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentScope() scope: BranchScope,
  ) {
    return this.service.markPaid(scope, id);
  }

  @Get(":id/payments")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Payments made against a bill" })
  listPayments(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentScope() scope: BranchScope,
  ) {
    return this.service.listPayments(scope, id);
  }

  @Post(":id/payments")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Pay all or part of an approved bill" })
  pay(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentScope() scope: BranchScope,
    @Body() dto: PayPurchaseInvoiceDto,
  ) {
    return this.service.pay(scope, id, dto);
  }

  @Delete(":id/payments/:paymentId")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Void a payment entered by mistake" })
  voidPayment(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("paymentId", ParseUUIDPipe) paymentId: string,
    @CurrentScope() scope: BranchScope,
  ) {
    return this.service.voidPayment(scope, id, paymentId);
  }

  @Get(":id/returns")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Goods of this bill sent back to the supplier" })
  listReturns(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentScope() scope: BranchScope,
  ) {
    return this.returns.list(scope, id);
  }

  @Post(":id/returns")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Send goods of this bill back to the supplier" })
  returnGoods(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentScope() scope: BranchScope,
    @Body() dto: BillReturnDto,
  ) {
    return this.returns.create(scope, id, dto);
  }

  @Delete(":id/returns/:returnId")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Void a return entered by mistake" })
  voidReturn(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("returnId", ParseUUIDPipe) returnId: string,
    @CurrentScope() scope: BranchScope,
  ) {
    return this.returns.void(scope, id, returnId);
  }

  @Post(":id/returns/:returnId/send")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @RequireEntitlement(
    { feature: "feature.inventoryTracking" },
    { integration: "integration.fiscal" },
  )
  @ApiOperation({ summary: "Issue the return as an e-Fatura / e-Arşiv" })
  sendReturn(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("returnId", ParseUUIDPipe) returnId: string,
    @CurrentScope() scope: BranchScope,
  ) {
    return this.returns.send(scope, id, returnId);
  }
}
