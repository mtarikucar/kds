import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Put,
  Query,
  Request,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  ValidateIf,
} from "class-validator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { TenantGuard } from "../auth/guards/tenant.guard";
import { Roles } from "../auth/decorators/roles.decorator";
import { SkipBranchScope } from "../auth/decorators/skip-branch-scope.decorator";
import { CurrentScope } from "../auth/decorators/current-scope.decorator";
import { BranchScope } from "../../common/scoping/branch-scope";
import { UserRole } from "../../common/constants/roles.enum";
import { PrismaService } from "../../prisma/prisma.service";
import { OrderControlService } from "./order-control.service";
import { ALL_ORDER_PERMISSIONS } from "./order-controls.constants";

class SetApprovalPinDto {
  // null clears the PIN.
  @ValidateIf((o) => o.pin !== null)
  @IsString()
  @Matches(/^\d{4,8}$/, { message: "PIN 4-8 haneli bir sayı olmalı." })
  pin: string | null;
}

class SetPermissionsDto {
  @IsArray()
  @ArrayMaxSize(20)
  @IsIn(ALL_ORDER_PERMISSIONS as string[], { each: true })
  permissions: string[];

  @IsOptional()
  @ValidateIf((o) => o.maxDiscountPercent !== null)
  @IsInt()
  @Min(0)
  @Max(100)
  maxDiscountPercent?: number | null;
}

class EventsQueryDto {
  @IsOptional() @IsString() startDate?: string;
  @IsOptional() @IsString() endDate?: string;
  @IsOptional() @IsString() type?: string;
  @IsOptional() @IsString() branchId?: string;
}

@ApiTags("order-controls")
@ApiBearerAuth()
@Controller("order-controls")
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
export class OrderControlsController {
  constructor(
    private readonly controls: OrderControlService,
    private readonly prisma: PrismaService,
  ) {}

  @Get("me")
  // Tenant-wide: the frontend treats any ".../me" path as tenant-wide and
  // sends no X-Branch-Id, and the answer doesn't depend on a branch.
  @SkipBranchScope()
  @ApiOperation({ summary: "The acting user's order-control permissions" })
  async me(@CurrentScope() scope: BranchScope) {
    const u = await this.prisma.user.findFirst({
      where: { id: scope.userId, tenantId: scope.tenantId },
      select: {
        role: true,
        permissions: true,
        maxDiscountPercent: true,
        approvalPinHash: true,
      },
    });
    const isManager =
      u?.role === UserRole.ADMIN || u?.role === UserRole.MANAGER;
    return {
      role: u?.role ?? scope.role,
      permissions: isManager
        ? [...ALL_ORDER_PERMISSIONS]
        : (u?.permissions ?? []),
      maxDiscountPercent: isManager ? null : (u?.maxDiscountPercent ?? null),
      hasApprovalPin: !!u?.approvalPinHash,
      canSetApprovalPin: isManager,
    };
  }

  @Put("approval-pin")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Set or clear my manager approval PIN" })
  setPin(@CurrentScope() scope: BranchScope, @Body() dto: SetApprovalPinDto) {
    return this.controls.setApprovalPin(
      scope.tenantId,
      scope.userId,
      scope.role,
      dto.pin ?? null,
    );
  }

  @Get("users")
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "Staff order-control permissions (ADMIN)" })
  users(@CurrentScope() scope: BranchScope) {
    return this.prisma.user.findMany({
      where: {
        tenantId: scope.tenantId,
        role: { in: [UserRole.WAITER, UserRole.KITCHEN, UserRole.COURIER] },
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        role: true,
        permissions: true,
        maxDiscountPercent: true,
      },
      orderBy: { firstName: "asc" },
    });
  }

  @Patch("users/:id/permissions")
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "Grant order-control permissions to a staff user" })
  async setPermissions(
    @CurrentScope() scope: BranchScope,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: SetPermissionsDto,
  ) {
    const target = await this.prisma.user.findFirst({
      where: { id, tenantId: scope.tenantId },
      select: { id: true, role: true },
    });
    if (!target) throw new NotFoundException("Kullanıcı bulunamadı");
    if (target.role === UserRole.ADMIN || target.role === UserRole.MANAGER) {
      throw new BadRequestException(
        "Yönetici ve müdürler bu işlemlerin hepsini zaten yapabilir.",
      );
    }
    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        permissions: [...new Set(dto.permissions)],
        ...(dto.maxDiscountPercent !== undefined
          ? { maxDiscountPercent: dto.maxDiscountPercent }
          : {}),
      },
      select: { id: true, permissions: true, maxDiscountPercent: true },
    });
    return updated;
  }

  @Get("events")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({
    summary: "Discount / cancel / void / comp log with totals (ADMIN, MANAGER)",
  })
  events(
    @Request() req: any,
    @CurrentScope() scope: BranchScope,
    @Query() q: EventsQueryDto,
  ) {
    const allowed: string[] = req.user?.allowedBranchIds ?? [];
    const wildcardAdmin = scope.role === UserRole.ADMIN && allowed.length === 0;
    let branchId: string | undefined = scope.branchId;
    if (wildcardAdmin) branchId = q.branchId || undefined;
    else if (q.branchId && allowed.includes(q.branchId)) branchId = q.branchId;

    const to = q.endDate ? new Date(q.endDate) : new Date();
    const from = q.startDate
      ? new Date(q.startDate)
      : new Date(to.getTime() - 7 * 24 * 3600 * 1000);
    if (isNaN(from.getTime()) || isNaN(to.getTime())) {
      throw new BadRequestException("Geçersiz tarih");
    }
    return this.controls.listEvents(scope.tenantId, {
      branchId,
      from,
      to,
      type: q.type,
    });
  }
}
