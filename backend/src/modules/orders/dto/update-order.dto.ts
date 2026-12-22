import { ApiPropertyOptional, PartialType } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from "class-validator";
import { CreateOrderDto } from "./create-order.dto";

export class OrderBaseItemDto {
  @IsString()
  id: string;

  @IsInt()
  @Min(1)
  quantity: number;
}

export class UpdateOrderDto extends PartialType(CreateOrderDto) {
  /**
   * The rows (id + quantity) the client had loaded when the edit began.
   * Lines another device added since then are kept; if a row the client saw
   * has changed or gone, the edit is refused with 409 instead of silently
   * undoing the other device's work.
   */
  @ApiPropertyOptional({
    type: [OrderBaseItemDto],
    description: "Bill rows the client was editing (id + quantity)",
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => OrderBaseItemDto)
  baseItems?: OrderBaseItemDto[];
}
