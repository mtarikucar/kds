import { ApiProperty, OmitType } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from "class-validator";
import { CreateStockItemDto } from "./create-stock-item.dto";

export const STOCK_IMPORT_MAX_ROWS = 2000;

/** One line of the sheet. The category is given by name, as people write it. */
export class StockImportRowDto extends OmitType(CreateStockItemDto, [
  "categoryId",
  "trackExpiry",
  "purchaseUnit",
  "purchaseConversion",
  "reorderQuantity",
  "description",
] as const) {
  @ApiProperty({ required: false })
  @IsString()
  @MaxLength(100)
  @IsOptional()
  category?: string;
}

export class CommitStockImportDto {
  @ApiProperty({ type: [StockImportRowDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(STOCK_IMPORT_MAX_ROWS)
  @ValidateNested({ each: true })
  @Type(() => StockImportRowDto)
  rows: StockImportRowDto[];
}
