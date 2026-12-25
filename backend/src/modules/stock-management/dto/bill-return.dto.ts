import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";

export const TR_VAT_RATES = [0, 1, 10, 20];

export class BillReturnItemDto {
  @ApiProperty()
  @IsUUID()
  stockItemId: string;

  @ApiProperty()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001)
  @Max(1_000_000)
  quantity: number;

  @ApiProperty({ description: "Price on the bill, without VAT" })
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(999_999)
  unitPrice: number;

  @ApiProperty({ enum: TR_VAT_RATES })
  @IsIn(TR_VAT_RATES)
  taxRate: number;
}

export class BillReturnDto {
  @ApiProperty({ type: [BillReturnItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => BillReturnItemDto)
  items: BillReturnItemDto[];

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  @MaxLength(300)
  reason?: string;

  @ApiPropertyOptional({ description: "Same key = same return on a retry" })
  @IsString()
  @IsOptional()
  @MaxLength(64)
  idempotencyKey?: string;
}
