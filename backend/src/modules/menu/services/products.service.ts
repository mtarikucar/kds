import { sanitizeMenuTranslations } from "./menu-translations.util";
import {
  Optional,
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PriceRulesService } from "../../price-rules/price-rules.service";
import { PrismaService } from "../../../prisma/prisma.service";
import { CreateProductDto } from "../dto/create-product.dto";
import { UpdateProductDto } from "../dto/update-product.dto";
import { sanitizePage } from "../../../common/dto/list-query.dto";
import { UploadService } from "../../upload/upload.service";
import {
  resolveEffectivePrice,
  isCampaignActive,
} from "../../orders/services/combo-pricing";
import { RequestContext } from "../../../common/context/request-context";
import { resolveCountryProfile } from "../../../common/country/country.service";

// Flatten a product's combo slots into the client shape the POS/QR combo modal
// consumes (item.name lifted from the nested component product). Kept here so
// the POS product list carries the SAME combo contract as the public menu.
function shapeComboGroupsForClient(raw: any[] | undefined) {
  return (raw ?? []).map((g) => ({
    id: g.id,
    name: g.name,
    displayName: g.displayName,
    minSelect: g.minSelect,
    maxSelect: g.maxSelect,
    items: (g.items ?? [])
      .filter((it: any) => it.componentProduct?.isAvailable !== false)
      .map((it: any) => ({
        id: it.id,
        componentProductId: it.componentProductId,
        name: it.componentProduct?.name,
        image: it.componentProduct?.image ?? null,
        quantity: it.quantity,
        priceDelta: Number(it.priceDelta),
        isDefault: it.isDefault,
      })),
  }));
}

@Injectable()
export class ProductsService {
  constructor(
    private prisma: PrismaService,
    private uploadService: UploadService,
    @Optional() private readonly priceRules?: PriceRulesService,
  ) {}

  // NOTE: images are a REUSABLE, tenant-scoped library (ProductImage rows are
  // linked to products only through the ProductToImage junction; they carry no
  // direct product FK). Detaching an image from a product, swapping a product's
  // imageIds, or deleting a product must therefore LEAVE the ProductImage row +
  // its on-disk file intact so the operator can reuse it on another product.
  // An earlier "auto-prune on detach/swap/delete" deleted those library images
  // the instant they lost their last product link — silent data loss that also
  // contradicted the "Unused images" library screen, which exists precisely so
  // the operator can review and INTENTIONALLY delete unused images. The only
  // path that permanently deletes a library image is now that explicit,
  // operator-initiated unused-images delete (UploadService.deleteProductImage,
  // surfaced via the ImagesTab); product mutations never auto-delete images.

  // Helper method to transform product response
  private transformProductResponse(product: any) {
    if (!product) return null;

    // Transform productImages array to images array
    const images =
      product.productImages?.map((pti: any) => ({
        ...pti.image,
        order: pti.order,
      })) || [];

    // Transform modifierGroups from junction table format
    const modifierGroups =
      product.modifierGroups
        ?.map((pmg: any) => ({
          ...pmg.group,
          displayOrder: pmg.displayOrder,
        }))
        .sort((a: any, b: any) => a.displayOrder - b.displayOrder) || [];

    // Flatten collection memberships to a simple [{id,name,slug}] list (only
    // present when findOne included them; findAll leaves it undefined).
    const collections = product.collections
      ? product.collections.map((pc: any) => ({
          id: pc.collection.id,
          name: pc.collection.name,
          slug: pc.collection.slug,
        }))
      : undefined;

    // Remove productImages and modifierGroups junction table, add transformed versions
    const { productImages, modifierGroups: _, ...rest } = product;
    return {
      ...rest,
      images,
      modifierGroups,
      ...(collections !== undefined ? { collections } : {}),
    };
  }

  async create(createProductDto: CreateProductDto, tenantId: string) {
    // Verify category exists and belongs to tenant
    const category = await this.prisma.category.findFirst({
      where: {
        id: createProductDto.categoryId,
        tenantId,
      },
    });

    if (!category) {
      throw new BadRequestException(
        "Invalid category or category does not belong to your tenant",
      );
    }

    // Create product first
    const product = await this.prisma.product.create({
      data: {
        name: createProductDto.name,
        description: createProductDto.description,
        ingredients: createProductDto.ingredients,
        allergens: createProductDto.allergens ?? [],
        allergensReviewed: createProductDto.allergensReviewed ?? false,
        containsAlcohol: createProductDto.containsAlcohol ?? false,
        containsPork: createProductDto.containsPork ?? false,
        calories: createProductDto.calories ?? null,
        dietaryTags: createProductDto.dietaryTags ?? [],
        translations: (sanitizeMenuTranslations(
          createProductDto.translations,
        ) ?? undefined) as any,
        price: createProductDto.price,
        costPrice: createProductDto.costPrice ?? null,
        image: createProductDto.image,
        isAvailable: createProductDto.isAvailable ?? true,
        stockTracked: createProductDto.stockTracked ?? false,
        soldByWeight: createProductDto.soldByWeight ?? false,
        currentStock: createProductDto.currentStock ?? 0,
        // KDV/QQS rate per product, validated at the DTO boundary against
        // the tenant's OWN country (@IsCountryTaxRate). Defaults to that
        // SAME country's defaultTaxRate when unset — not a bare 10 — so a
        // UZ tenant that omits taxRate gets UZ's 12%, not Turkey's 10%
        // (which is not even a legal UZ rate).
        taxRate:
          createProductDto.taxRate ??
          resolveCountryProfile(RequestContext.get()?.countryCode)
            .defaultTaxRate,
        productType: createProductDto.productType ?? "STANDARD",
        campaignPrice: createProductDto.campaignPrice ?? null,
        campaignLabel: createProductDto.campaignLabel ?? null,
        campaignStartAt: createProductDto.campaignStartAt ?? null,
        campaignEndAt: createProductDto.campaignEndAt ?? null,
        categoryId: createProductDto.categoryId,
        tenantId,
      },
      include: {
        category: true,
        productImages: {
          include: {
            image: true,
          },
          orderBy: { order: "asc" },
        },
      },
    });

    // Attach images if provided
    const hasImages =
      !!createProductDto.imageIds && createProductDto.imageIds.length > 0;
    if (hasImages) {
      await this.attachImagesToProduct(
        product.id,
        createProductDto.imageIds!,
        tenantId,
      );
    }
    if (createProductDto.comboGroups !== undefined) {
      await this.syncComboGroups(
        product.id,
        tenantId,
        createProductDto.comboGroups,
      );
    }
    if (createProductDto.collectionIds !== undefined) {
      await this.syncCollections(
        product.id,
        tenantId,
        createProductDto.collectionIds,
      );
    }

    // Re-read only when a relation was written (images/combo/collections) so a
    // plain create keeps its single-query shape.
    if (
      hasImages ||
      createProductDto.comboGroups !== undefined ||
      createProductDto.collectionIds !== undefined
    ) {
      return this.findOne(product.id, tenantId);
    }
    return this.transformProductResponse(product);
  }

  /**
   * Replace-all sync of a combo's slots. The editor sends the FULL combo
   * definition; we validate every component (tenant-owned, not the combo
   * itself, not another combo — no nesting) then drop + recreate the groups
   * (Cascade removes their items). Idempotent w.r.t. the sent definition.
   */
  private async syncComboGroups(
    productId: string,
    tenantId: string,
    groups: CreateProductDto["comboGroups"],
  ) {
    const list = groups ?? [];
    const componentIds = [
      ...new Set(list.flatMap((g) => g.items.map((i) => i.componentProductId))),
    ];
    if (componentIds.includes(productId)) {
      throw new BadRequestException("Kombo kendisini bileşen olarak içeremez");
    }
    if (componentIds.length > 0) {
      const components = await this.prisma.product.findMany({
        where: { id: { in: componentIds }, tenantId },
        select: { id: true, productType: true },
      });
      if (components.length !== componentIds.length) {
        throw new BadRequestException(
          "Bir veya daha fazla kombo bileşeni geçersiz veya bu işletmeye ait değil",
        );
      }
      if (components.some((c) => c.productType === "COMBO")) {
        throw new BadRequestException(
          "Bir kombo, başka bir komboyu bileşen olarak içeremez",
        );
      }
    }
    for (const g of list) {
      const minSel = g.minSelect ?? 1;
      const maxSel = g.maxSelect ?? 1;
      if (minSel > maxSel) {
        throw new BadRequestException(
          `"${g.name}" grubunda min seçim, max seçimden büyük olamaz`,
        );
      }
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.comboGroup.deleteMany({ where: { comboProductId: productId } });
      for (const [gi, g] of list.entries()) {
        await tx.comboGroup.create({
          data: {
            comboProductId: productId,
            tenantId,
            name: g.name,
            displayName: g.displayName,
            minSelect: g.minSelect ?? 1,
            maxSelect: g.maxSelect ?? 1,
            displayOrder: g.displayOrder ?? gi,
            items: {
              create: g.items.map((it, ii) => ({
                tenantId,
                componentProductId: it.componentProductId,
                quantity: it.quantity ?? 1,
                priceDelta: it.priceDelta ?? 0,
                isDefault: it.isDefault ?? false,
                displayOrder: it.displayOrder ?? ii,
              })),
            },
          },
        });
      }
    });
  }

  /** Replace-all sync of a product's collection memberships (tenant-scoped). */
  private async syncCollections(
    productId: string,
    tenantId: string,
    collectionIds: string[] | undefined,
  ) {
    const unique = [...new Set(collectionIds ?? [])];
    if (unique.length > 0) {
      const found = await this.prisma.menuCollection.findMany({
        where: { id: { in: unique }, tenantId },
        select: { id: true },
      });
      if (found.length !== unique.length) {
        throw new BadRequestException(
          "Bir veya daha fazla koleksiyon geçersiz veya bu işletmeye ait değil",
        );
      }
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.productCollection.deleteMany({ where: { productId } });
      if (unique.length > 0) {
        await tx.productCollection.createMany({
          data: unique.map((collectionId, i) => ({
            productId,
            collectionId,
            tenantId,
            displayOrder: i,
          })),
        });
      }
    });
  }

  async findAll(
    tenantId: string,
    categoryId?: string,
    pagination?: { limit?: number; offset?: number },
    isAvailable?: boolean,
    branchId?: string | null,
  ) {
    const where: any = { tenantId };
    if (categoryId) {
      where.categoryId = categoryId;
    }
    // Honor the availability filter the POS/menu clients already send (and the
    // ProductFilters type advertises). isAvailable:false is the soft-delete /
    // out-of-stock flag, so omitting this predicate leaked unavailable products
    // into the authenticated POS grid as clickable add-cards.
    if (isAvailable !== undefined) {
      where.isAvailable = isAvailable;
    }

    // ADDITIVE pagination (Wave-C). When limit/offset are omitted these
    // resolve to undefined and Prisma returns the full list — byte-identical
    // to the pre-pagination behaviour. sanitizePage drops junk/out-of-range
    // values back to undefined so a malformed query can't 500.
    const { take, skip } = sanitizePage(pagination);

    const products = await this.prisma.product.findMany({
      where,
      include: {
        category: {
          select: {
            id: true,
            name: true,
          },
        },
        productImages: {
          include: {
            image: true,
          },
          orderBy: { order: "asc" },
        },
        modifierGroups: {
          include: {
            group: {
              include: {
                modifiers: {
                  where: { isAvailable: true },
                  orderBy: { displayOrder: "asc" },
                },
              },
            },
          },
          orderBy: { displayOrder: "asc" },
        },
        // Combo slots so the POS grid can open the combo selection modal.
        comboGroups: {
          orderBy: { displayOrder: "asc" },
          include: {
            items: {
              orderBy: { displayOrder: "asc" },
              include: {
                componentProduct: {
                  select: {
                    id: true,
                    name: true,
                    image: true,
                    isAvailable: true,
                  },
                },
              },
            },
          },
        },
      },
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
      take,
      skip,
    });

    // Decorate with the SAME campaign-aware, combo-shaped contract the public
    // menu uses so the POS shows the charged (effective) price + strikethrough
    // and can render combo slots. `price` becomes the effective price; the raw
    // list price is exposed as `listPrice` when a campaign is active.
    const now = new Date();
    // Branch price + happy hour, folded into the campaign fields so the POS
    // shows exactly what the order will charge.
    const ruled = this.priceRules
      ? await this.priceRules.apply(tenantId, branchId, products, now)
      : products;
    return ruled.map((product) => {
      const base = this.transformProductResponse(product) as any;
      const campaignActive = isCampaignActive(product as any, now);
      return {
        ...base,
        price: resolveEffectivePrice(product as any, now),
        listPrice: campaignActive ? Number(product.price) : undefined,
        campaignActive,
        campaignLabel: campaignActive
          ? (product as any).campaignLabel
          : undefined,
        comboGroups: shapeComboGroupsForClient((product as any).comboGroups),
      };
    });
  }

  async findOne(id: string, tenantId: string) {
    const product = await this.prisma.product.findFirst({
      where: {
        id,
        tenantId,
      },
      include: {
        category: true,
        productImages: {
          include: {
            image: true,
          },
          orderBy: { order: "asc" },
        },
        comboGroups: {
          orderBy: { displayOrder: "asc" },
          include: {
            items: {
              orderBy: { displayOrder: "asc" },
              include: {
                componentProduct: {
                  select: { id: true, name: true, price: true, image: true },
                },
              },
            },
          },
        },
        collections: {
          include: {
            collection: { select: { id: true, name: true, slug: true } },
          },
        },
      },
    });

    if (!product) {
      throw new NotFoundException(`Product with ID ${id} not found`);
    }

    return this.transformProductResponse(product);
  }

  async update(
    id: string,
    updateProductDto: UpdateProductDto,
    tenantId: string,
  ) {
    // Check if product exists and belongs to tenant
    await this.findOne(id, tenantId);

    // If category is being updated, verify it exists and belongs to tenant
    if (updateProductDto.categoryId) {
      const category = await this.prisma.category.findFirst({
        where: {
          id: updateProductDto.categoryId,
          tenantId,
        },
      });

      if (!category) {
        throw new BadRequestException(
          "Invalid category or category does not belong to your tenant",
        );
      }
    }

    // Extract relation-shaped fields (combo groups, collections) and imageIds
    // — none are Product columns, so they must not reach product.updateMany.
    const { imageIds, comboGroups, collectionIds, translations, ...rest } =
      updateProductDto;
    const productData: Record<string, unknown> = { ...rest };
    if (translations !== undefined) {
      productData.translations =
        sanitizeMenuTranslations(translations) ?? Prisma.DbNull;
    }

    // Defence-in-depth: tenantId in the WHERE so a regression of the
    // pre-check above can't expose cross-tenant writes (B41-B45 pattern).
    const claim = await this.prisma.product.updateMany({
      where: { id, tenantId },
      data: productData as Prisma.ProductUpdateManyMutationInput,
    });
    if (claim.count === 0) {
      throw new BadRequestException("Product not found");
    }

    if (comboGroups !== undefined) {
      await this.syncComboGroups(id, tenantId, comboGroups);
    }
    if (collectionIds !== undefined) {
      await this.syncCollections(id, tenantId, collectionIds);
    }

    // Update images if provided
    if (imageIds !== undefined) {
      // Delete all current product-image links from junction table. We only
      // drop the JUNCTION rows here — the ProductImage library rows + files
      // are intentionally kept. Any image the swap leaves attached to no
      // product stays in the library (unlinked) and surfaces under the
      // "Unused" filter for the operator to delete on purpose.
      await this.prisma.productToImage.deleteMany({
        where: { productId: id },
      });

      // Attach new images if any
      if (imageIds.length > 0) {
        await this.attachImagesToProduct(id, imageIds, tenantId);
      }
    }

    // Return updated product with relations
    return this.findOne(id, tenantId);
  }

  async remove(id: string, tenantId: string) {
    await this.findOne(id, tenantId);

    try {
      // Compound WHERE — tenantId IDOR guard on delete (B41-B45 pattern).
      // product.delete cascades the junction rows (ProductToImage
      // onDelete:Cascade) but DELIBERATELY leaves the ProductImage library
      // rows + their on-disk files intact: images are a reusable library and
      // may be reattached to other products. Any image the delete leaves
      // attached to no product becomes "unused" and is removed only when the
      // operator deletes it explicitly from the Unused-images screen.
      const deleted = await this.prisma.product.delete({
        where: { id, tenantId },
      });

      return deleted;
    } catch (err) {
      // Two Restrict FKs can block the delete: OrderItem.productId (product
      // was ever ordered) and ComboGroupItem.componentProductId (product is a
      // component of a combo). Translate the P2003 into a clearer 409 instead
      // of a 500, naming the ACTUAL blocker — Prisma exposes the violated
      // constraint as meta.constraint (newer engines) or meta.field_name
      // (older), e.g. "combo_group_items_componentProductId_fkey".
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2003"
      ) {
        const constraint = String(
          (err.meta as Record<string, unknown>)?.constraint ??
            (err.meta as Record<string, unknown>)?.field_name ??
            "",
        );
        if (constraint.includes("combo_group_items")) {
          throw new ConflictException(
            "Cannot delete a product that is a component of a combo. Remove it from the combo first.",
          );
        }
        throw new ConflictException(
          "Cannot delete a product that has associated orders. Mark it as unavailable instead.",
        );
      }
      throw err;
    }
  }

  async updateStock(id: string, quantity: number, tenantId: string) {
    // Check if product exists and belongs to tenant
    const product = await this.findOne(id, tenantId);

    if (!product.stockTracked) {
      throw new BadRequestException(
        "Stock tracking is not enabled for this product",
      );
    }

    // Atomic increment with a conditional gate so two concurrent
    // decrement calls can't both read currentStock=10, each compute
    // 10-5=5, and both write 5 (lost-update). For OUT (quantity < 0)
    // the WHERE includes `currentStock >= -quantity` so the second
    // racer's update misses the row and we surface InsufficientStock.
    // sister StockService.createMovement uses the same shape (line 60).
    // The conditional decrement, the post-write re-read, and the
    // isAvailable sync run in ONE transaction. The decrement's updateMany
    // row-locks the product until commit, so concurrent updateStock calls
    // serialize — closing the read→compute→write race where a stale
    // `isAvailable=false` (computed at currentStock=0) could land AFTER a
    // concurrent increment back to >0, leaving in-stock product hidden.
    // Mirrors the sister StockService.createMovement transaction.
    await this.prisma.$transaction(async (tx) => {
      const claim = await tx.product.updateMany({
        where: {
          id,
          tenantId,
          ...(quantity < 0 ? { currentStock: { gte: -quantity } } : {}),
        },
        data: { currentStock: { increment: quantity } },
      });
      if (claim.count === 0) {
        // Disambiguate "not found" from "insufficient": a fresh read
        // tells us which 4xx to throw.
        const fresh = await tx.product.findFirst({
          where: { id, tenantId },
          select: { id: true },
        });
        if (!fresh)
          throw new NotFoundException(`Product with ID ${id} not found`);
        throw new BadRequestException("Insufficient stock");
      }
      // Sync isAvailable from the post-increment value, re-read inside the
      // same row-locked transaction so it always matches the committed
      // currentStock. v2.8.98 — currentStock is Prisma.Decimal, so the
      // boolean check routes through `.gt(0)`.
      const post = await tx.product.findUniqueOrThrow({
        where: { id },
        select: { currentStock: true },
      });
      await tx.product.updateMany({
        where: { id, tenantId },
        data: { isAvailable: new Prisma.Decimal(post.currentStock).gt(0) },
      });
    });

    return this.findOne(id, tenantId);
  }

  /**
   * Atomic batch reorder of products WITHIN one category: displayOrder =
   * array index, applied inside ONE transaction so a partial failure can
   * never leave a half-applied order (the failure mode of the old
   * per-product PATCH fan-out). The admin drag UI only reorders inside a
   * single category droppable, so a payload spanning two categories is a
   * client bug — rejected rather than silently scrambling both lists.
   */
  async reorderProducts(orderedIds: string[], tenantId: string) {
    // The DTO already enforces non-empty/unique — re-check cheaply so a
    // future internal caller that bypasses the pipe can't half-apply junk.
    if (!orderedIds || orderedIds.length === 0) {
      throw new BadRequestException("orderedIds must not be empty");
    }
    if (new Set(orderedIds).size !== orderedIds.length) {
      throw new BadRequestException("orderedIds must not contain duplicates");
    }

    let categoryId = "";
    await this.prisma.$transaction(async (tx) => {
      // Bulk ownership check (same shape as attachImagesToProduct's bulk
      // verify): one round-trip catches both "wrong tenant" and
      // "id doesn't exist".
      const owned = await tx.product.findMany({
        where: { id: { in: orderedIds }, tenantId },
        select: { id: true, categoryId: true },
      });
      if (owned.length !== orderedIds.length) {
        const foundSet = new Set(owned.map((o) => o.id));
        const missing = orderedIds.filter((id) => !foundSet.has(id));
        throw new BadRequestException(
          `Product(s) not found or do not belong to your tenant: ${missing.join(", ")}`,
        );
      }
      const categoryIds = new Set(owned.map((p) => p.categoryId));
      if (categoryIds.size > 1) {
        throw new BadRequestException(
          "All products in a reorder must belong to the same category",
        );
      }
      categoryId = owned[0].categoryId;
      for (const [index, id] of orderedIds.entries()) {
        // Compound WHERE — IDOR guard (B41-B45 pattern). count===0 means the
        // row vanished between the check and the write; abort the whole tx.
        const claim = await tx.product.updateMany({
          where: { id, tenantId },
          data: { displayOrder: index },
        });
        if (claim.count === 0) {
          throw new BadRequestException(`Product with ID ${id} not found`);
        }
      }
    });

    // Fresh, campaign-decorated list of the affected category (mirrors the
    // image reorder returning getProductImages).
    return this.findAll(tenantId, categoryId);
  }

  // Image management methods
  private async attachImagesToProduct(
    productId: string,
    imageIds: string[],
    tenantId: string,
  ): Promise<void> {
    if (imageIds.length === 0) return;

    // Bulk-verify ownership in one round-trip. Bare `findMany` + count
    // comparison catches both "wrong tenant" and "id doesn't exist"
    // with a single query, replacing the per-image findFirst loop that
    // burned an extra round-trip per item.
    const owned = await this.prisma.productImage.findMany({
      where: { id: { in: imageIds }, tenantId },
      select: { id: true },
    });
    if (owned.length !== imageIds.length) {
      const foundSet = new Set(owned.map((o) => o.id));
      const missing = imageIds.filter((id) => !foundSet.has(id));
      throw new BadRequestException(
        `Image(s) not found or do not belong to your tenant: ${missing.join(", ")}`,
      );
    }

    // Two-pass write: createMany for fresh links (skipDuplicates so
    // re-attach is idempotent), then a transaction of per-image
    // updates to set the final order. Prisma doesn't expose a "bulk
    // upsert with different values per row" so the loop remains, but
    // it's now inside a single transaction batch.
    await this.prisma.productToImage.createMany({
      data: imageIds.map((imageId, i) => ({ productId, imageId, order: i })),
      skipDuplicates: true,
    });
    await this.prisma.$transaction(
      imageIds.map((imageId, i) =>
        this.prisma.productToImage.update({
          where: { productId_imageId: { productId, imageId } },
          data: { order: i },
        }),
      ),
    );
  }

  async getProductImages(productId: string, tenantId: string) {
    // Verify product exists and belongs to tenant
    await this.findOne(productId, tenantId);

    const productToImages = await this.prisma.productToImage.findMany({
      where: {
        productId,
        image: {
          tenantId,
        },
      },
      include: {
        image: true,
      },
      orderBy: { order: "asc" },
    });

    return productToImages.map((pti) => ({
      ...pti.image,
      order: pti.order,
    }));
  }

  async reorderProductImages(
    productId: string,
    imageIds: string[],
    tenantId: string,
  ) {
    // Verify product exists and belongs to tenant
    const product = await this.findOne(productId, tenantId);

    // Verify all images belong to this product via junction table
    const existingLinks = await this.prisma.productToImage.findMany({
      where: {
        productId,
        image: {
          tenantId,
        },
      },
      include: {
        image: true,
      },
    });

    if (existingLinks.length !== imageIds.length) {
      throw new BadRequestException("Image count mismatch");
    }

    // Update order for each image in junction table
    for (let i = 0; i < imageIds.length; i++) {
      const link = existingLinks.find((l) => l.imageId === imageIds[i]);
      if (!link) {
        throw new BadRequestException(
          `Image ${imageIds[i]} does not belong to this product`,
        );
      }

      await this.prisma.productToImage.update({
        where: {
          productId_imageId: {
            productId,
            imageId: imageIds[i],
          },
        },
        data: { order: i },
      });
    }

    return this.getProductImages(productId, tenantId);
  }

  async removeImageFromProduct(
    productId: string,
    imageId: string,
    tenantId: string,
  ) {
    // Verify product exists and belongs to tenant
    await this.findOne(productId, tenantId);

    // Verify link exists AND the image belongs to the same tenant. The
    // nested `image: { tenantId }` filter does the second check at the
    // query layer instead of in JS — same defense-in-depth pattern as
    // iter-35 onward. Even though findOne() above already proved the
    // PRODUCT is tenant-owned, the link's IMAGE is a separate
    // tenant-scoped resource that needs its own guard.
    const link = await this.prisma.productToImage.findFirst({
      where: {
        productId,
        imageId,
        image: { tenantId },
      },
      include: { image: true },
    });

    if (!link) {
      throw new NotFoundException("Image not found on this product");
    }

    // Delete the link from junction table only. The ProductImage row + file
    // are intentionally KEPT: detaching returns the image to the reusable
    // library (now unlinked), where it shows under the "Unused" filter for the
    // operator to delete on purpose. We never auto-delete it here.
    await this.prisma.productToImage.delete({
      where: {
        productId_imageId: {
          productId,
          imageId,
        },
      },
    });

    // Reorder remaining images in junction table
    const remainingLinks = await this.prisma.productToImage.findMany({
      where: {
        productId,
        image: {
          tenantId,
        },
      },
      orderBy: { order: "asc" },
    });

    for (let i = 0; i < remainingLinks.length; i++) {
      await this.prisma.productToImage.update({
        where: {
          productId_imageId: {
            productId,
            imageId: remainingLinks[i].imageId,
          },
        },
        data: { order: i },
      });
    }

    return this.getProductImages(productId, tenantId);
  }
}
