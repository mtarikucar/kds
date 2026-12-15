import {
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { EmptyStringToUndefined } from "../../../common/dto/transforms";

/** Tenders a collection can be taken in. */
export const COLLECTION_METHODS = ["CASH", "CARD", "DIGITAL"] as const;
export type CollectionMethod = (typeof COLLECTION_METHODS)[number];

export class CreateCollectionDto {
  @ApiProperty({ minimum: 0.01, maximum: 10_000_000 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(10_000_000)
  amount: number;

  @ApiProperty({ enum: COLLECTION_METHODS })
  @IsIn(COLLECTION_METHODS as unknown as string[])
  method: CollectionMethod;

  @ApiPropertyOptional()
  @EmptyStringToUndefined()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;

  @ApiPropertyOptional()
  @EmptyStringToUndefined()
  @IsOptional()
  @IsString()
  @Length(8, 64)
  idempotencyKey?: string;
}

export class SetCreditLimitDto {
  @ApiPropertyOptional({
    description: "Maximum balance the customer may owe; null removes the limit",
    nullable: true,
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(10_000_000)
  creditLimit?: number | null;
}
