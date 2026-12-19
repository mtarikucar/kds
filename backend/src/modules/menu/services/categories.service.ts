import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ConflictException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import { CreateCategoryDto } from "../dto/create-category.dto";
import { UpdateCategoryDto } from "../dto/update-category.dto";
import { sanitizeMenuTranslations } from "./menu-translations.util";
import { sanitizePage } from "../../../common/dto/list-query.dto";

@Injectable()
export class CategoriesService {
  constructor(private prisma: PrismaService) {}

  /** A category may only point at a brand of the same tenant. */
  private async assertBrand(
    tenantId: string,
    virtualBrandId: string | null | undefined,
  ) {
    if (!virtualBrandId) return;
    const brand = await this.prisma.virtualBrand.findFirst({
      where: { id: virtualBrandId, tenantId },
      select: { id: true },
    });
    if (!brand) throw new BadRequestException("Virtual brand not found");
  }

  async create(createCategoryDto: CreateCategoryDto, tenantId: string) {
    await this.assertBrand(tenantId, createCategoryDto.virtualBrandId);
    return this.prisma.category.create({
      data: {
        name: createCategoryDto.name,
        description: createCategoryDto.description,
        displayOrder: createCategoryDto.displayOrder ?? 0,
        isActive: createCategoryDto.isActive ?? true,
        virtualBrandId: createCategoryDto.virtualBrandId ?? null,
        translations: (sanitizeMenuTranslations(
          createCategoryDto.translations,
        ) ?? undefined) as any,
        tenantId,
      },
    });
  }

  async findAll(
    tenantId: string,
    pagination?: { limit?: number; offset?: number },
  ) {
    // ADDITIVE pagination (Wave-C). Omitted limit/offset => undefined =>
    // Prisma returns the full list (byte-identical default). sanitizePage
    // collapses junk values to undefined so a bad query can't 500.
    const { take, skip } = sanitizePage(pagination);
    return this.prisma.category.findMany({
      where: { tenantId },
      include: {
        _count: {
          select: {
            products: true,
          },
        },
        virtualBrand: { select: { id: true, name: true, color: true } },
      },
      orderBy: { displayOrder: "asc" },
      take,
      skip,
    });
  }

  async findOne(id: string, tenantId: string) {
    const category = await this.prisma.category.findFirst({
      where: {
        id,
        tenantId,
      },
      include: {
        products: {
          orderBy: { name: "asc" },
        },
      },
    });

    if (!category) {
      throw new NotFoundException(`Category with ID ${id} not found`);
    }

    return category;
  }

  async update(
    id: string,
    updateCategoryDto: UpdateCategoryDto,
    tenantId: string,
  ) {
    // Check if category exists and belongs to tenant
    await this.findOne(id, tenantId);
    await this.assertBrand(tenantId, updateCategoryDto.virtualBrandId);

    // Compound WHERE — IDOR guard (B41-B45 pattern).
    const { translations, ...rest } = updateCategoryDto;
    const data: Record<string, unknown> = { ...rest };
    if (translations !== undefined) {
      data.translations =
        sanitizeMenuTranslations(translations) ?? Prisma.DbNull;
    }
    const claim = await this.prisma.category.updateMany({
      where: { id, tenantId },
      data: data as Prisma.CategoryUpdateManyMutationInput,
    });
    if (claim.count === 0) {
      throw new ConflictException("Category not found");
    }
    // Defence-in-depth — the updateMany above proved tenant ownership,
    // but a refactor that reorders steps would see an id-only read and
    // miss the constraint. Same pattern iter-9 closed across tables/
    // suppliers/stock-categories.
    return this.prisma.category.findFirstOrThrow({ where: { id, tenantId } });
  }

  /**
   * Atomic batch reorder: displayOrder = array index, applied inside ONE
   * transaction so a partial failure can never leave a half-applied order
   * (the failure mode of the old per-category PATCH fan-out). Ownership is
   * validated INSIDE the transaction; any invalid id rolls everything back.
   */
  async reorder(orderedIds: string[], tenantId: string) {
    // The DTO already enforces non-empty/unique — re-check cheaply so a
    // future internal caller that bypasses the pipe can't half-apply junk.
    if (!orderedIds || orderedIds.length === 0) {
      throw new BadRequestException("orderedIds must not be empty");
    }
    if (new Set(orderedIds).size !== orderedIds.length) {
      throw new BadRequestException("orderedIds must not contain duplicates");
    }

    await this.prisma.$transaction(async (tx) => {
      // Bulk ownership check (same shape as the product-image reorder's
      // bulk verify): one round-trip catches both "wrong tenant" and
      // "id doesn't exist".
      const owned = await tx.category.findMany({
        where: { id: { in: orderedIds }, tenantId },
        select: { id: true },
      });
      if (owned.length !== orderedIds.length) {
        const foundSet = new Set(owned.map((o) => o.id));
        const missing = orderedIds.filter((id) => !foundSet.has(id));
        throw new BadRequestException(
          `Category(ies) not found or do not belong to your tenant: ${missing.join(", ")}`,
        );
      }
      for (const [index, id] of orderedIds.entries()) {
        // Compound WHERE — IDOR guard (B41-B45 pattern). count===0 means the
        // row vanished between the check and the write; abort the whole tx.
        const claim = await tx.category.updateMany({
          where: { id, tenantId },
          data: { displayOrder: index },
        });
        if (claim.count === 0) {
          throw new BadRequestException(`Category with ID ${id} not found`);
        }
      }
    });

    return this.findAll(tenantId);
  }

  async remove(id: string, tenantId: string) {
    // Product → Category FK is `onDelete: Cascade` in the schema. The
    // ad-hoc count → delete pattern is racy: a product created between
    // the count read and the delete would be silently cascaded away
    // when the category drops. We run the count + delete inside one
    // SERIALIZABLE transaction so a concurrent product insert either
    // (a) commits before us and trips the count guard, or (b) hits
    // the serialization conflict and rolls back. Either outcome is
    // safe; no product gets silently destroyed.
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const category = await tx.category.findFirst({
            where: { id, tenantId },
            include: { _count: { select: { products: true } } },
          });
          if (!category)
            throw new NotFoundException(`Category with ID ${id} not found`);
          if (category._count.products > 0) {
            throw new ConflictException(
              "Cannot delete category with existing products. Please delete or reassign products first.",
            );
          }
          return tx.category.delete({ where: { id, tenantId } });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (err) {
      // SERIALIZATION_FAILURE (40001) → P2034 in Prisma. Surface as 409
      // so the client retries (the typical UX is a "Try again" button).
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2034"
      ) {
        throw new ConflictException(
          "Category was modified concurrently — refresh and try again.",
        );
      }
      throw err;
    }
  }
}
