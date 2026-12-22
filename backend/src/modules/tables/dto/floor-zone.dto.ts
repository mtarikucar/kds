import { ApiProperty, PartialType } from "@nestjs/swagger";
import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsInt,
  IsEnum,
  IsNumber,
  IsUrl,
  Max,
  Min,
  MaxLength,
  Matches,
  IsBoolean,
  ValidateIf,
  ValidateNested,
  IsArray,
  ArrayMaxSize,
} from "class-validator";
import { Type } from "class-transformer";

export enum FloorZoneKind {
  INDOOR = "INDOOR",
  OUTDOOR = "OUTDOOR",
}

// Canvas bounds are generous but capped: a logical design surface, not a
// pixel buffer. 10k×10k design units covers any real venue while stopping a
// client from stamping an absurd value the editor would choke rendering.
export enum FloorMaterial {
  WOOD = "WOOD",
  TILE = "TILE",
  CONCRETE = "CONCRETE",
  STONE = "STONE",
  GRASS = "GRASS",
}

export enum FurnitureStyle {
  WARM = "WARM",
  DARK = "DARK",
  LIGHT = "LIGHT",
  COLORFUL = "COLORFUL",
}

/** How a zone looks in 3D. Closed sets, so no free-form JSON reaches the DB. */
export class FloorThemeDto {
  @ApiProperty({ enum: FloorMaterial, required: false })
  @IsEnum(FloorMaterial)
  @IsOptional()
  floor?: FloorMaterial;

  @ApiProperty({ required: false, example: "#f4f0ea" })
  @Matches(/^#[0-9a-fA-F]{6}$/)
  @IsOptional()
  wall?: string;

  @ApiProperty({ enum: FurnitureStyle, required: false })
  @IsEnum(FurnitureStyle)
  @IsOptional()
  furniture?: FurnitureStyle;
}

const CANVAS_MIN = 200;
const CANVAS_MAX = 10_000;

export class CreateFloorZoneDto {
  @ApiProperty({ example: "Kat 1" })
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name: string;

  @ApiProperty({ enum: FloorZoneKind, required: false, default: "INDOOR" })
  @IsEnum(FloorZoneKind)
  @IsOptional()
  kind?: FloorZoneKind;

  @ApiProperty({ required: false, default: 1200 })
  @IsInt()
  @Min(CANVAS_MIN)
  @Max(CANVAS_MAX)
  @IsOptional()
  canvasWidth?: number;

  @ApiProperty({ required: false, default: 800 })
  @IsInt()
  @Min(CANVAS_MIN)
  @Max(CANVAS_MAX)
  @IsOptional()
  canvasHeight?: number;

  @ApiProperty({ required: false, default: 20 })
  @IsInt()
  @Min(2)
  @Max(200)
  @IsOptional()
  gridSize?: number;

  @ApiProperty({ required: false })
  @IsUrl({ require_tld: false })
  @MaxLength(2048)
  @IsOptional()
  backgroundImageUrl?: string;

  @ApiProperty({ required: false, default: 1 })
  @IsNumber()
  @Min(0)
  @Max(1)
  @IsOptional()
  backgroundOpacity?: number;

  @ApiProperty({
    required: false,
    default: 100,
    description: "Design units per real metre",
  })
  @IsNumber()
  @Min(5)
  @Max(1000)
  @IsOptional()
  unitsPerMeter?: number;

  @ApiProperty({
    required: false,
    description: "The operator confirmed the scale with measured diagonals",
  })
  @IsBoolean()
  @IsOptional()
  scaleVerified?: boolean;

  @ApiProperty({ required: false, default: 0, description: "0 = ground" })
  @IsInt()
  @Min(-5)
  @Max(50)
  @IsOptional()
  level?: number;

  @ApiProperty({ required: false, default: 3, description: "Metres" })
  @IsNumber()
  @Min(2)
  @Max(12)
  @IsOptional()
  wallHeight?: number;

  // Explicit null = back to automatic placement.
  @ApiProperty({ required: false, nullable: true, description: "Metres" })
  @ValidateIf((_, v) => v !== undefined && v !== null)
  @IsNumber()
  @Min(-500)
  @Max(500)
  originX?: number | null;

  @ApiProperty({ required: false, nullable: true, description: "Metres" })
  @ValidateIf((_, v) => v !== undefined && v !== null)
  @IsNumber()
  @Min(-500)
  @Max(500)
  originY?: number | null;

  @ApiProperty({ required: false, type: () => FloorThemeDto })
  @ValidateNested()
  @Type(() => FloorThemeDto)
  @IsOptional()
  theme?: FloorThemeDto;
}

export class UpdateFloorZoneDto extends PartialType(CreateFloorZoneDto) {}

class ReorderZoneItemDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  id: string;

  @ApiProperty()
  @IsInt()
  @Min(0)
  @Max(10_000)
  sortOrder: number;
}

export class ReorderZonesDto {
  @ApiProperty({ type: [ReorderZoneItemDto] })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ReorderZoneItemDto)
  zones: ReorderZoneItemDto[];
}
