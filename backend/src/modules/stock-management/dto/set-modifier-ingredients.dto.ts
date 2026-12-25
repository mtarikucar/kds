import {
  ArrayMaxSize,
  IsArray,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

export class ModifierIngredientDto {
  @ApiProperty({ description: "Stock item UUID" })
  @IsUUID()
  stockItemId!: string;

  @ApiProperty({ description: "Quantity drawn per portion of the option" })
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001)
  @Max(999_999)
  quantity!: number;

  @ApiPropertyOptional({
    description: "Unit label when it differs from the stock unit (e.g. G)",
  })
  @IsString()
  @IsOptional()
  @MaxLength(24)
  recipeUnit?: string;

  @ApiPropertyOptional({
    description: "Stock units per 1 recipe unit; null = same unit",
  })
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(0.000001)
  @Max(999_999)
  @IsOptional()
  conversionFactor?: number;
}

export class SetModifierIngredientsDto {
  @ApiProperty({
    type: [ModifierIngredientDto],
    description: "The full list; an empty one removes the link to stock",
  })
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ModifierIngredientDto)
  ingredients!: ModifierIngredientDto[];
}
