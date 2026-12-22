import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { Transform, Type } from "class-transformer";
import { IsCountryTaxRate } from "../../../common/country/country-tax-rate.validator";
import { ALLERGEN_CODES, DIETARY_TAGS } from "../menu-info.const";
import { COUNTRY_PROFILES } from "../../../common/country/country-profile.const";

export class ComboGroupItemDto {
  @ApiProperty({ example: "component-product-uuid" })
  @IsUUID()
  componentProductId: string;

  @ApiPropertyOptional({ example: 1, default: 1 })
  @IsInt()
  @Min(1)
  @Max(50)
  @IsOptional()
  quantity?: number;

  @ApiPropertyOptional({
    example: 10,
    default: 0,
    description: "± combo price",
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(-10_000)
  @Max(10_000)
  @IsOptional()
  priceDelta?: number;

  @ApiPropertyOptional({ example: false, default: false })
  @IsBoolean()
  @IsOptional()
  isDefault?: boolean;

  @ApiPropertyOptional({ example: 0, default: 0 })
  @IsInt()
  @Min(0)
  @IsOptional()
  displayOrder?: number;
}

export class ComboGroupDto {
  @ApiProperty({ example: "İçeceğini Seç" })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;

  @ApiPropertyOptional({ example: "İçecek" })
  @IsString()
  @IsOptional()
  @MaxLength(120)
  displayName?: string;

  @ApiPropertyOptional({ example: 1, default: 1 })
  @IsInt()
  @Min(0)
  @Max(20)
  @IsOptional()
  minSelect?: number;

  @ApiPropertyOptional({ example: 1, default: 1 })
  @IsInt()
  @Min(1)
  @Max(20)
  @IsOptional()
  maxSelect?: number;

  @ApiPropertyOptional({ example: 0, default: 0 })
  @IsInt()
  @Min(0)
  @IsOptional()
  displayOrder?: number;

  @ApiProperty({ type: [ComboGroupItemDto] })
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ComboGroupItemDto)
  items: ComboGroupItemDto[];
}

// http(s):// for vendor images, or `/` for self-hosted (landing/public assets).
// Blocks `javascript:` / `data:` / `vbscript:` — the legacy `image` column lands
// straight into the public QR menu's <img src>; browsers ignore `javascript:`
// on <img> tags but a `data:` URL big enough to qualify as a page is
// indistinguishable from a stored-XSS payload to downstream consumers.
const PRODUCT_IMAGE_URL_REGEX = /^(https?:\/\/|\/)/;

export class CreateProductDto {
  @ApiProperty({ example: "Grilled Chicken" })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string;

  // Description is Postgres TEXT — no implicit ceiling. 5,000 is roomy for
  // long-form menu copy without letting a bug-driven write seed a multi-MB row.
  @ApiProperty({
    example: "Tender grilled chicken with herbs",
    required: false,
  })
  @IsString()
  @IsOptional()
  @MaxLength(5000)
  description?: string;

  @ApiProperty({
    description: 'Customer-facing "içindekiler" (contents/ingredients)',
    example: "Dana kıyma, soğan, domates, biber, baharatlar",
    required: false,
  })
  @IsString()
  @IsOptional()
  @MaxLength(5000)
  ingredients?: string;

  @ApiPropertyOptional({ enum: ALLERGEN_CODES, isArray: true })
  @IsArray()
  @ArrayUnique()
  @IsIn(ALLERGEN_CODES, { each: true })
  @IsOptional()
  allergens?: string[];

  @ApiPropertyOptional({
    description:
      "true once the restaurant has checked the allergens, so an empty list means none",
  })
  @IsBoolean()
  @IsOptional()
  allergensReviewed?: boolean;

  @ApiPropertyOptional()
  @IsBoolean()
  @IsOptional()
  containsAlcohol?: boolean;

  @ApiPropertyOptional()
  @IsBoolean()
  @IsOptional()
  containsPork?: boolean;

  @ApiPropertyOptional({ example: 420, nullable: true, description: "kcal" })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(20_000)
  calories?: number | null;

  @ApiPropertyOptional({ enum: DIETARY_TAGS, isArray: true })
  @IsArray()
  @ArrayUnique()
  @IsIn(DIETARY_TAGS, { each: true })
  @IsOptional()
  dietaryTags?: string[];

  // Name/description in other QR menu languages:
  // { en: { name, description }, ru: {...}, ... }. Sanitised in the service
  // (unknown languages/fields dropped, text capped); null clears them.
  @ApiPropertyOptional({
    example: { en: { name: "Lentil soup", description: "Daily, hot" } },
    nullable: true,
  })
  @IsOptional()
  @IsObject()
  translations?: Record<string, { name?: string; description?: string }> | null;

  // Schema is Decimal(14, 2) since the Task 8 widening (was Decimal(10, 2);
  // that old ceiling is exactly what money-column-bounds.const.ts guards
  // against elsewhere). 10,000,000 is a business-realism cap independent of
  // that precision — it mirrors the payment-amount cap (iter-42); any
  // realistic menu item is several orders below, at either precision.
  @ApiProperty({ example: 12.99 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(10_000_000)
  price: number;

  // Unit COST (what it costs to make/buy), distinct from the retail `price`.
  // Feeds at-cost inventory valuation + gross margin for products without a
  // recipe. Optional — unset means "no cost basis yet".
  @ApiProperty({ example: 6.5, required: false })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(10_000_000)
  @IsOptional()
  costPrice?: number;

  @ApiProperty({ example: "https://example.com/image.jpg", required: false })
  // Treat "" / whitespace as "no image" — @IsOptional only skips null/undefined,
  // so without this an empty string (routinely sent by the editor form on a
  // product that has no legacy image) would hit @Matches and 400.
  @Transform(({ value }) =>
    typeof value === "string" && value.trim() === "" ? undefined : value,
  )
  @IsString()
  @IsOptional()
  @MaxLength(2048)
  @Matches(PRODUCT_IMAGE_URL_REGEX, {
    message: "image must be an absolute http(s) URL or a `/`-rooted path",
  })
  image?: string;

  @ApiProperty({ example: true, default: true, required: false })
  @IsBoolean()
  @IsOptional()
  isAvailable?: boolean;

  @ApiProperty({ example: false, default: false, required: false })
  @IsBoolean()
  @IsOptional()
  stockTracked?: boolean;

  @ApiProperty({
    example: false,
    default: false,
    required: false,
    description:
      "Sold by weight: price is per kg, the cashier weighs each sale",
  })
  @IsBoolean()
  @IsOptional()
  soldByWeight?: boolean;

  // v2.8.98 — was @IsInt(); the column is now Decimal(10, 3) so
  // fractional units (kg cuts, pours) are accepted. The numeric range
  // cap stays at 1M since the database max is 9,999,999.999.
  @ApiProperty({ example: 0, default: 0, required: false })
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(1_000_000)
  @IsOptional()
  currentStock?: number;

  @ApiProperty({ example: "category-uuid" })
  @IsUUID()
  categoryId: string;

  // Hard cap on imageIds so a malicious / buggy client can't trigger an
  // N-statement $transaction inside attachImagesToProduct (the existing
  // reorder loop runs one update per id). 20 mirrors the iter-48 catalog cap.
  @ApiProperty({
    example: ["image-uuid-1", "image-uuid-2"],
    required: false,
    description:
      "Array of image IDs to attach to this product. First image will be the primary image.",
  })
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID("all", { each: true })
  @IsOptional()
  imageIds?: string[];

  @ApiProperty({ example: 0, default: 0, required: false })
  @IsInt()
  @Min(0)
  @IsOptional()
  displayOrder?: number;

  // KDV/QQS (VAT) rate for this product, validated against the TENANT'S
  // COUNTRY (@IsCountryTaxRate), not a fixed global list — TR allows
  // 0/1/10/20, UZ allows 0/6/12 (see COUNTRY_PROFILES). Defaults to the
  // country's own defaultTaxRate server-side when omitted. Previously fixed
  // at @IsIn([0, 1, 10, 20]) for every tenant, which made it flatly
  // impossible for a UZ operator to enter their 12% QQS or 6% catering rate.
  // The Swagger `enum` below documents the TR default only — it is NOT the
  // runtime constraint, which is resolved from the ambient request country.
  @ApiProperty({
    example: 10,
    default: 10,
    required: false,
    enum: COUNTRY_PROFILES.TR.taxRates,
    description:
      "VAT/QQS rate. Must be one of the rates for the tenant's own country — see COUNTRY_PROFILES. The enum shown here is the TR default for documentation only.",
  })
  @IsInt()
  @IsCountryTaxRate()
  @IsOptional()
  taxRate?: number;

  // ── Combo + campaign + classification (menu combo feature) ──────────────
  @ApiPropertyOptional({ enum: ["STANDARD", "COMBO"], default: "STANDARD" })
  @IsIn(["STANDARD", "COMBO"])
  @IsOptional()
  productType?: "STANDARD" | "COMBO";

  @ApiPropertyOptional({
    description: "Combo slots. Only meaningful when productType=COMBO.",
    type: [ComboGroupDto],
  })
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ComboGroupDto)
  @IsOptional()
  comboGroups?: ComboGroupDto[];

  @ApiPropertyOptional({
    example: 79.9,
    description: "KDV-inclusive campaign price. null clears the campaign.",
    nullable: true,
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(10_000_000)
  campaignPrice?: number | null;

  @ApiPropertyOptional({ example: "%20 İndirim", nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  campaignLabel?: string | null;

  @ApiPropertyOptional({ example: "2026-07-10T00:00:00.000Z", nullable: true })
  @IsOptional()
  @IsDateString()
  campaignStartAt?: string | null;

  @ApiPropertyOptional({ example: "2026-07-31T23:59:59.000Z", nullable: true })
  @IsOptional()
  @IsDateString()
  campaignEndAt?: string | null;

  @ApiPropertyOptional({
    description: "Collection ids this product belongs to (replaces existing).",
    example: ["collection-uuid"],
  })
  @IsArray()
  @ArrayMaxSize(30)
  @IsUUID("all", { each: true })
  @IsOptional()
  collectionIds?: string[];
}
