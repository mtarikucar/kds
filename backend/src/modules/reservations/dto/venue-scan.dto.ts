import { ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsNumber,
  IsOptional,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from "class-validator";

/** A point in the scan's own space, metres or not: far beyond any restaurant. */
const Point = (): PropertyDecorator => (target, key) => {
  for (const rule of [
    IsArray(),
    ArrayMinSize(3),
    ArrayMaxSize(3),
    IsNumber({ allowNaN: false, allowInfinity: false }, { each: true }),
    Min(-10_000, { each: true }),
    Max(10_000, { each: true }),
  ])
    rule(target, key);
};

/** Where one stands and what one looks at. */
export class ScanViewDto {
  @Point()
  eye: number[];

  @Point()
  aim: number[];
}

export class ScanSpotDto {
  @IsUUID()
  tableId: string;

  @Point()
  at: number[];

  /** How the venue looks from this table. */
  @IsOptional()
  @ValidateNested()
  @Type(() => ScanViewDto)
  view?: ScanViewDto;
}

export class UpdateVenueScanDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  flipped?: boolean;

  @ApiPropertyOptional({ type: ScanViewDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ScanViewDto)
  start?: ScanViewDto | null;

  @ApiPropertyOptional({ type: [ScanSpotDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => ScanSpotDto)
  spots?: ScanSpotDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPublished?: boolean;
}
