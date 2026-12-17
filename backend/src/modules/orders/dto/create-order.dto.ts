import {
  IsString,
  IsBoolean,
  IsOptional,
  IsEnum,
  IsArray,
  ValidateNested,
  IsNumber,
  IsInt,
  Min,
  Max,
  ArrayMinSize,
  ArrayMaxSize,
  MaxLength,
  IsUUID,
  IsISO8601,
} from "class-validator";
import { Type } from "class-transformer";
import { NormalizePhone } from "../../../common/dto/normalize-phone";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { OrderType } from "../../../common/constants/order-status.enum";
import { EmptyStringToNumber } from "../../../common/dto/transforms";

export class OrderItemModifierDto {
  @ApiProperty({ description: "Modifier ID" })
  @IsString()
  modifierId: string;

  @ApiProperty({
    description: "Quantity of modifier",
    minimum: 1,
    maximum: 20,
    default: 1,
  })
  @IsInt()
  @Min(1)
  @Max(20)
  quantity: number;
}

export class ComboSelectionDto {
  @ApiProperty({ description: "ComboGroup (slot) ID" })
  @IsString()
  groupId: string;

  @ApiProperty({ description: "Chosen component product ID for this slot" })
  @IsString()
  componentProductId: string;
}

export class CreateOrderItemDto {
  @ApiProperty({ description: "Product ID" })
  @IsString()
  productId: string;

  @ApiProperty({ description: "Quantity", minimum: 1, maximum: 9999 })
  @IsNumber()
  @Min(1)
  @Max(9999)
  quantity: number;

  @ApiPropertyOptional({ description: "Special notes for this item" })
  @IsString()
  @MaxLength(500)
  @IsOptional()
  notes?: string;

  @ApiPropertyOptional({
    description:
      "Hold this item (bekletme): saved with the order but not sent to the kitchen until fired via POST /orders/:id/fire",
  })
  @IsOptional()
  @IsBoolean()
  held?: boolean;

  @ApiPropertyOptional({
    description: "Service course (1 = starters, 2 = mains, ...)",
    minimum: 1,
    maximum: 9,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(9)
  course?: number;

  @ApiPropertyOptional({
    type: [OrderItemModifierDto],
    description: "Selected modifiers for this item",
  })
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => OrderItemModifierDto)
  @IsOptional()
  modifiers?: OrderItemModifierDto[];

  @ApiPropertyOptional({
    description:
      "Tartılı satış: weighed grams for a soldByWeight product (required for those, ignored otherwise)",
    minimum: 1,
    maximum: 100000,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100000)
  weightGrams?: number;

  @ApiPropertyOptional({
    description:
      "İkram: serve this line free. Needs ITEM_COMP permission (or a manager approval PIN) and a reason.",
  })
  @IsOptional()
  @IsBoolean()
  complimentary?: boolean;

  @ApiPropertyOptional({
    type: [ComboSelectionDto],
    description:
      "For a COMBO product: the chosen component per slot. Omit the FIELD " +
      "entirely to apply the combo's default items. When the field is " +
      "present (even empty), only the listed selections apply — a group " +
      "with no entries adds nothing, and groups with minSelect > 0 must " +
      "still be covered.",
  })
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => ComboSelectionDto)
  @IsOptional()
  comboSelections?: ComboSelectionDto[];
}

export class CreateOrderDto {
  @ApiProperty({ enum: OrderType, description: "Order type" })
  @IsEnum(OrderType)
  type: OrderType;

  @ApiPropertyOptional({ description: "Table ID for dine-in orders" })
  @IsString()
  @IsOptional()
  tableId?: string;

  @ApiPropertyOptional({ description: "Customer name" })
  @IsString()
  @IsOptional()
  customerName?: string;

  @ApiPropertyOptional({
    description:
      "Customer phone (paket servis). Any local format; stored as E.164.",
  })
  @NormalizePhone()
  @IsString()
  @MaxLength(32)
  @IsOptional()
  customerPhone?: string;

  @ApiPropertyOptional({
    description: "Delivery address — required when type is DELIVERY",
  })
  @IsString()
  @MaxLength(500)
  @IsOptional()
  deliveryAddress?: string;

  @ApiPropertyOptional({ description: "Order notes" })
  @IsString()
  @MaxLength(1000)
  @IsOptional()
  notes?: string;

  @ApiPropertyOptional({ description: "Discount amount", minimum: 0 })
  @EmptyStringToNumber()
  @IsNumber()
  @Min(0)
  @IsOptional()
  discount?: number;

  @ApiProperty({ type: [CreateOrderItemDto], description: "Order items" })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items: CreateOrderItemDto[];

  /** Number of guests at the table; drives the kuver (cover charge). */
  @ApiPropertyOptional({
    description: "Guests at the table (kuver)",
    minimum: 0,
    maximum: 500,
  })
  @IsInt()
  @Min(0)
  @Max(500)
  @IsOptional()
  guestCount?: number;

  /**
   * Client-generated UUID for double-tap / retry deduplication.
   * Backend has a partial unique index on (tenantId, idempotencyKey)
   * — repeating the same key returns the existing order row instead
   * of creating a duplicate. Optional: legacy callers without one
   * still succeed (just without the dedup guarantee).
   */
  @ApiPropertyOptional({ description: "Client UUID for retry deduplication" })
  @IsUUID()
  @IsOptional()
  idempotencyKey?: string;

  /**
   * Offline POS replay: when the terminal took this order without a
   * connection, the moment it was actually rung up. The server only honours
   * it within the replay window (see resolveOfflineTimestamp); otherwise the
   * order is stamped with the server time as usual.
   */
  @ApiPropertyOptional({
    description:
      "Offline POS replay: when the order was actually taken (ISO 8601)",
  })
  @IsISO8601()
  @IsOptional()
  offlineCreatedAt?: string;
}
