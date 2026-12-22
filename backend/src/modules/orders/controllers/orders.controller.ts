import {
  BadRequestException,
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  UseGuards,
  Request,
  Query,
  ParseUUIDPipe,
} from "@nestjs/common";
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiResponse,
  ApiQuery,
} from "@nestjs/swagger";
import { OrdersService } from "../services/orders.service";
import { OrderTransferService } from "../services/order-transfer.service";
import { PaymentsService } from "../services/payments.service";
import { CreateOrderDto } from "../dto/create-order.dto";
import { UpdateOrderDto } from "../dto/update-order.dto";
import { UpdateOrderStatusDto } from "../dto/update-order-status.dto";
import { TransferTableOrdersDto } from "../dto/transfer-table.dto";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../../auth/guards/roles.guard";
import { TenantGuard } from "../../auth/guards/tenant.guard";
import { Roles } from "../../auth/decorators/roles.decorator";
import { CurrentScope } from "../../auth/decorators/current-scope.decorator";
import { BranchScope } from "../../../common/scoping/branch-scope";
import { UserRole } from "../../../common/constants/roles.enum";
import { OrderStatus } from "../../../common/constants/order-status.enum";
import { FireItemsDto } from "../dto/fire-items.dto";
import {
  ControlContext,
  ControlInput,
} from "../../order-controls/control-context.decorator";
import { VenueReads } from "../../../common/config/throttler.config";

@ApiTags("orders")
@ApiBearerAuth()
@Controller("orders")
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly orderTransferService: OrderTransferService,
    private readonly paymentsService: PaymentsService,
  ) {}

  @Post()
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER)
  @ApiOperation({ summary: "Create a new order (ADMIN, MANAGER, WAITER)" })
  @ApiResponse({ status: 201, description: "Order successfully created" })
  @ApiResponse({ status: 400, description: "Invalid data" })
  @ApiResponse({ status: 403, description: "Insufficient permissions" })
  create(
    @Body() createOrderDto: CreateOrderDto,
    @CurrentScope() scope: BranchScope,
    @ControlContext() ctl: ControlInput,
  ) {
    // v3.0.1 audit fix — POST /orders used to drop into the service with
    // tenantId only; tableless / counter / QR-self-pickup orders ended
    // up at branchId=null, then disappeared from every branchScope()
    // -filtered read (KDS, reports, daily totals). Forward the resolved
    // scope so createInner can stamp branchId from `scope.branchId` when
    // no tableId was provided.
    return this.ordersService.create(scope, createOrderDto, ctl);
  }

  // ========================================
  // STATIC-PREFIX ROUTES (before :id wildcard)
  // ========================================

  @Post("transfer-table")
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER)
  @ApiOperation({
    summary:
      "Transfer orders from one table to another (ADMIN, MANAGER, WAITER)",
  })
  @ApiResponse({ status: 200, description: "Orders successfully transferred" })
  @ApiResponse({ status: 400, description: "Invalid transfer request" })
  @ApiResponse({ status: 404, description: "Source or target table not found" })
  @ApiResponse({ status: 403, description: "Insufficient permissions" })
  transferTableOrders(
    @Body() dto: TransferTableOrdersDto,
    @CurrentScope() scope: BranchScope,
  ) {
    return this.orderTransferService.transferTableOrders(scope, dto);
  }

  @Post("sync-table-statuses")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({
    summary:
      "Sync all table statuses based on their active orders (ADMIN, MANAGER)",
  })
  @ApiResponse({
    status: 200,
    description: "Table statuses synced successfully",
  })
  @ApiResponse({ status: 403, description: "Insufficient permissions" })
  syncTableStatuses(@CurrentScope() scope: BranchScope) {
    return this.ordersService.syncTableStatuses(scope);
  }

  @Get("group-bill-summary/:groupId")
  @VenueReads()
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER)
  @ApiOperation({ summary: "Get combined bill summary for a table group" })
  @ApiResponse({
    status: 200,
    description: "Group bill summary with all items",
  })
  getGroupBillSummary(
    @Param("groupId", new ParseUUIDPipe()) groupId: string,
    @CurrentScope() scope: BranchScope,
  ) {
    return this.paymentsService.getGroupBillSummary(scope, groupId);
  }

  // ========================================
  // STANDARD CRUD (wildcard :id routes)
  // ========================================

  @Get()
  @VenueReads()
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER)
  @ApiOperation({ summary: "Get all orders (ADMIN, MANAGER, WAITER)" })
  @ApiQuery({
    name: "tableId",
    required: false,
    description: "Filter by table ID",
  })
  @ApiQuery({
    name: "status",
    required: false,
    description:
      "Filter by status (comma-separated for multiple: PENDING,PREPARING,READY)",
  })
  @ApiQuery({
    name: "startDate",
    required: false,
    description: "Filter by start date (ISO format)",
  })
  @ApiQuery({
    name: "endDate",
    required: false,
    description: "Filter by end date (ISO format)",
  })
  @ApiQuery({
    name: "page",
    required: false,
    description: "Page number (1-based, default 1)",
  })
  @ApiQuery({
    name: "limit",
    required: false,
    description: "Page size (default 100, max 500)",
  })
  @ApiQuery({
    name: "brandId",
    required: false,
    description: "Only orders with an item from this virtual brand",
  })
  @ApiResponse({ status: 200, description: "Paginated list of orders" })
  findAll(
    @CurrentScope() scope: BranchScope,
    // Iter-87: ParseUUIDPipe rejects non-UUID tableId at the boundary
    // so Prisma never sees a malformed value (the UUID column would
    // throw P2023 and surface as a confusing 500).
    @Query("tableId", new ParseUUIDPipe({ optional: true })) tableId?: string,
    @Query("status") status?: string,
    @Query("startDate") startDate?: string,
    @Query("endDate") endDate?: string,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
    @Query("brandId", new ParseUUIDPipe({ optional: true })) brandId?: string,
  ) {
    // Iter-87: parse + validate each query param explicitly. Pre-fix
    // status was `split(',').map(trim) as OrderStatus[]` — the cast
    // bought zero runtime guard, so bogus values (e.g. `?status=ALL`)
    // would no-match in Prisma and yield a confusing empty list. Dates
    // weren't validated either, so a typo'd ISO string produced
    // Date(NaN) which makes every gte/lte return false — same
    // empty-list problem.
    let statuses: OrderStatus[] | undefined;
    if (status) {
      const allowed = new Set<string>(Object.values(OrderStatus));
      statuses = status
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean) as OrderStatus[];
      const invalid = statuses.filter((s) => !allowed.has(s));
      if (invalid.length > 0) {
        throw new BadRequestException(
          `status must be one of: ${[...allowed].join(", ")} (invalid: ${invalid.join(", ")})`,
        );
      }
    }

    const start = startDate ? new Date(startDate) : undefined;
    const end = endDate ? new Date(endDate) : undefined;
    if (start && Number.isNaN(start.getTime())) {
      throw new BadRequestException(
        "startDate must be a valid ISO-8601 date string",
      );
    }
    if (end && Number.isNaN(end.getTime())) {
      throw new BadRequestException(
        "endDate must be a valid ISO-8601 date string",
      );
    }

    const pageNum = page ? Math.max(1, parseInt(page, 10) || 1) : 1;
    const limitNum = limit ? parseInt(limit, 10) || 100 : 100;
    const take = limitNum;
    const skip = (pageNum - 1) * limitNum;
    return this.ordersService.findAll(
      scope,
      tableId,
      statuses,
      start,
      end,
      take,
      skip,
      brandId,
    );
  }

  @Get(":id")
  @VenueReads()
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER)
  @ApiOperation({ summary: "Get an order by ID (ADMIN, MANAGER, WAITER)" })
  @ApiResponse({ status: 200, description: "Order details" })
  @ApiResponse({ status: 404, description: "Order not found" })
  findOne(@Param("id") id: string, @CurrentScope() scope: BranchScope) {
    return this.ordersService.findOne(scope, id);
  }

  @Patch(":id")
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER)
  @ApiOperation({ summary: "Update an order (ADMIN, MANAGER, WAITER)" })
  @ApiResponse({ status: 200, description: "Order successfully updated" })
  @ApiResponse({ status: 404, description: "Order not found" })
  @ApiResponse({
    status: 400,
    description: "Cannot update paid or cancelled orders",
  })
  @ApiResponse({ status: 403, description: "Insufficient permissions" })
  update(
    @Param("id") id: string,
    @Body() updateOrderDto: UpdateOrderDto,
    @CurrentScope() scope: BranchScope,
    @ControlContext() ctl: ControlInput,
  ) {
    return this.ordersService.update(scope, id, updateOrderDto, ctl);
  }

  @Patch(":id/status")
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER)
  @ApiOperation({ summary: "Update order status (ADMIN, MANAGER, WAITER)" })
  @ApiResponse({
    status: 200,
    description: "Order status successfully updated",
  })
  @ApiResponse({ status: 404, description: "Order not found" })
  @ApiResponse({ status: 403, description: "Insufficient permissions" })
  updateStatus(
    @Param("id") id: string,
    @Body() updateStatusDto: UpdateOrderStatusDto,
    @CurrentScope() scope: BranchScope,
    @ControlContext() ctl: ControlInput,
  ) {
    return this.ordersService.updateStatus(scope, id, updateStatusDto, ctl);
  }

  @Post(":id/fire")
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER)
  @ApiOperation({
    summary: "Fire held items to the kitchen (marş); optionally one course",
  })
  fireHeldItems(
    @Param("id") id: string,
    @CurrentScope() scope: BranchScope,
    @Body() dto: FireItemsDto,
  ) {
    return this.ordersService.fireHeldItems(scope, id, dto?.course);
  }

  @Post(":id/approve")
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER)
  @ApiOperation({
    summary: "Approve a pending customer order (ADMIN, MANAGER, WAITER)",
  })
  @ApiResponse({ status: 200, description: "Order successfully approved" })
  @ApiResponse({ status: 404, description: "Order not found" })
  @ApiResponse({ status: 400, description: "Order is not pending approval" })
  @ApiResponse({ status: 403, description: "Insufficient permissions" })
  approveOrder(@Param("id") id: string, @CurrentScope() scope: BranchScope) {
    return this.ordersService.approveOrder(scope, id);
  }

  @Delete(":id")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Delete an order (ADMIN, MANAGER)" })
  @ApiResponse({ status: 200, description: "Order successfully deleted" })
  @ApiResponse({ status: 404, description: "Order not found" })
  @ApiResponse({
    status: 400,
    description: "Can only delete pending or cancelled orders",
  })
  @ApiResponse({ status: 403, description: "Insufficient permissions" })
  remove(
    @Param("id") id: string,
    @CurrentScope() scope: BranchScope,
    @ControlContext() ctl: ControlInput,
  ) {
    return this.ordersService.remove(scope, id, ctl);
  }

  @Delete(":orderId/items/:itemId")
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER)
  @ApiOperation({
    summary:
      "Remove a single OrderItem (preserves OrderItemPayment allocations on other items)",
  })
  @ApiResponse({
    status: 200,
    description: "Item removed, order totals recalculated",
  })
  @ApiResponse({ status: 404, description: "Order or item not found" })
  @ApiResponse({
    status: 400,
    description:
      "Order is paid/cancelled/awaiting approval, or last item being removed",
  })
  @ApiResponse({
    status: 409,
    description: "Item has partial per-item payments — refund first",
  })
  removeItem(
    @Param("orderId") orderId: string,
    @Param("itemId") itemId: string,
    @CurrentScope() scope: BranchScope,
    @ControlContext() ctl: ControlInput,
  ) {
    return this.ordersService.removeItem(scope, orderId, itemId, ctl);
  }
}
