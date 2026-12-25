import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../../prisma/prisma.service";
import { BranchScope, branchScope } from "../../../common/scoping/branch-scope";
import { ModifierIngredientDto } from "../dto/set-modifier-ingredients.dto";

/** What each option ("extra cheese") draws from this branch's stock. */
@Injectable()
export class ModifierIngredientsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(scope: BranchScope) {
    return this.prisma.modifier.findMany({
      where: { tenantId: scope.tenantId },
      select: this.view(scope),
      orderBy: [
        { group: { displayOrder: "asc" } },
        { groupId: "asc" },
        { displayOrder: "asc" },
        { id: "asc" },
      ],
      take: 2000,
    });
  }

  /** Replace the whole list for one option. */
  async set(
    scope: BranchScope,
    modifierId: string,
    ingredients: ModifierIngredientDto[],
  ) {
    const modifier = await this.prisma.modifier.findFirst({
      where: { id: modifierId, tenantId: scope.tenantId },
      select: { id: true },
    });
    if (!modifier) throw new NotFoundException("Option not found");

    const ids = [...new Set(ingredients.map((i) => i.stockItemId))];
    if (ids.length !== ingredients.length) {
      throw new BadRequestException(
        "The same stock item is listed twice; enter it once with the total quantity",
      );
    }
    const owned = await this.prisma.stockItem.count({
      where: { id: { in: ids }, ...branchScope(scope) },
    });
    if (owned !== ids.length) {
      throw new BadRequestException("Stock item not found in this branch");
    }

    await this.prisma.$transaction([
      this.prisma.modifierIngredient.deleteMany({
        where: { modifierId, ...branchScope(scope) },
      }),
      this.prisma.modifierIngredient.createMany({
        data: ingredients.map((i) => ({
          modifierId,
          stockItemId: i.stockItemId,
          quantity: i.quantity,
          recipeUnit: i.recipeUnit ?? null,
          conversionFactor: i.conversionFactor ?? null,
          tenantId: scope.tenantId,
          branchId: scope.branchId,
        })),
      }),
    ]);

    return this.prisma.modifier.findFirst({
      where: { id: modifierId, tenantId: scope.tenantId },
      select: this.view(scope),
    });
  }

  private view(scope: BranchScope) {
    return {
      id: true,
      displayName: true,
      priceAdjustment: true,
      group: { select: { id: true, displayName: true } },
      ingredients: {
        where: branchScope(scope),
        select: {
          id: true,
          stockItemId: true,
          quantity: true,
          recipeUnit: true,
          conversionFactor: true,
          stockItem: {
            select: { id: true, name: true, unit: true, costPerUnit: true },
          },
        },
      },
    } as const;
  }
}
