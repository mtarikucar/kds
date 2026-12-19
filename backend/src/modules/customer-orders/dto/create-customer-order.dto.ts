import {
  IsString,
  IsNotEmpty,
  IsArray,
  ValidateNested,
  IsOptional,
  IsInt,
  IsUUID,
  Min,
  Max,
  IsNumber,
  IsEnum,
  Length,
  MaxLength,
  Matches,
  ArrayMinSize,
  ArrayMaxSize,
  IsIn,
} from "class-validator";
import { Type } from "class-transformer";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { OrderType } from "../../../common/constants/order-status.enum";
import {
  EmptyStringToNumber,
  EmptyStringToUndefined,
} from "../../../common/dto/transforms";
import { NormalizePhone } from "../../../common/dto/normalize-phone";
import { E164_PATTERN } from "../../../common/phone/e164.const";

// Iter-85: customer-session token shape — 32 random bytes encoded as
// hex = exactly 64 lower-hex chars (see customer-session.service.ts
// createSession). The previous @Length(32, 128) slot accepted any
// 32-128 char string and let malformed sessionIds through to the DB
// lookup. Tight regex stops typos / spoof attempts at the DTO layer.
const SESSION_ID_REGEX = /^[0-9a-f]{64}$/;

export class OrderItemModifierDto {
  @ApiProperty({ example: "uuid-of-modifier" })
  @IsUUID()
  modifierId: string;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  @Max(20)
  quantity: number;
}

export class ComboSelectionDto {
  @ApiProperty({ example: "uuid-of-combo-group" })
  @IsUUID()
  groupId: string;

  @ApiProperty({ example: "uuid-of-component-product" })
  @IsUUID()
  componentProductId: string;
}

export class CreateOrderItemDto {
  @ApiProperty({ example: "uuid-of-product" })
  @IsUUID()
  productId: string;

  @ApiProperty({ example: 2 })
  @IsInt()
  @Min(1)
  // Per-line cap. A legitimate order never orders 100 of one item; an
  // attacker otherwise drives INT overflow / massive subtotal computation
  // on a single line with a single request.
  @Max(99)
  quantity: number;

  @ApiProperty({ example: "No onions, extra sauce", required: false })
  @IsString()
  @IsOptional()
  @MaxLength(500)
  notes?: string;

  @ApiProperty({ type: [OrderItemModifierDto], required: false })
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => OrderItemModifierDto)
  @IsOptional()
  modifiers?: OrderItemModifierDto[];

  @ApiPropertyOptional({
    type: [ComboSelectionDto],
    description:
      "For a COMBO product: chosen component per slot. Omit the FIELD " +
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

export class CreateCustomerOrderDto {
  @ApiPropertyOptional({
    example: "uuid-of-table",
    description: "Optional for COUNTER orders (tableless mode)",
  })
  @IsOptional()
  @IsUUID()
  tableId?: string;

  @ApiPropertyOptional({
    description:
      "Explicit branch for tableless orders (validated to belong to the tenant). " +
      "Used by branch-bound partner screens; ignored when a tableId is given " +
      "(branch is derived from the table). Falls back to the tenant's first " +
      "active branch when omitted.",
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: OrderType })
  @IsEnum(OrderType)
  @IsOptional()
  type?: OrderType;

  @ApiProperty()
  @IsString()
  @Length(64, 64)
  @Matches(SESSION_ID_REGEX, {
    message: "sessionId must be a 64-char lower-hex string",
  })
  sessionId: string;

  @ApiProperty({ required: false })
  @EmptyStringToUndefined()
  @NormalizePhone()
  @IsString()
  @IsOptional()
  @MaxLength(20)
  @Matches(E164_PATTERN)
  customerPhone?: string;

  @ApiPropertyOptional({
    description: "Online delivery (type DELIVERY): guest's name",
  })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  customerName?: string;

  @ApiPropertyOptional({
    description: "Online delivery (type DELIVERY): full delivery address",
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  deliveryAddress?: string;

  @ApiPropertyOptional({
    enum: ["PICKUP"],
    description:
      "Online gel-al: tableless order the guest collects at the counter " +
      "(stored as TAKEAWAY). Delivery keeps using type=DELIVERY.",
  })
  @IsOptional()
  @IsIn(["PICKUP"])
  fulfillment?: "PICKUP";

  @ApiProperty({ type: [CreateOrderItemDto] })
  @IsArray()
  // A customer order can realistically span a dozen dishes, not a hundred.
  // Without these sizes, a public QR endpoint becomes a cheap DoS vector.
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items: CreateOrderItemDto[];

  @ApiProperty({ required: false })
  @IsString()
  @IsOptional()
  @MaxLength(500)
  notes?: string;

  // Geographic range bounds — a value outside [-90, 90] for latitude
  // (or [-180, 180] for longitude) is mathematically impossible and
  // would skew the haversine distance calc in
  // isLocationWithinRange. Without the @Min/@Max a malicious client
  // posting `latitude: 1e30` flows into the geo math and produces
  // either NaN distance (passes the range check by accident) or
  // garbage values the comparison treats as "far". Same iter-42
  // shape: cap the input before downstream code reads it.
  @ApiPropertyOptional()
  @EmptyStringToNumber()
  @IsNumber()
  @IsOptional()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @ApiPropertyOptional()
  @EmptyStringToNumber()
  @IsNumber()
  @IsOptional()
  @Min(-180)
  @Max(180)
  longitude?: number;
}
