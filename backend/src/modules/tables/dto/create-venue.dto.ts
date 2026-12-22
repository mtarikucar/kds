import { ApiProperty, OmitType } from "@nestjs/swagger";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";
import { CreateFloorZoneDto } from "./floor-zone.dto";
import { CreateFloorElementDto } from "./floor-element.dto";
import { TableShape } from "./table-spatial.dto";

const COORD_MIN = -2_000;
const COORD_MAX = 12_000;

/** An element of a zone that does not exist yet, so it has no zoneId. */
export class VenueElementDto extends OmitType(CreateFloorElementDto, [
  "zoneId",
] as const) {}

/**
 * A table of a new venue: either an existing, still unplaced table (`id`) or a
 * new one (`number` + `capacity`).
 */
export class VenueTableDto {
  @ApiProperty({ required: false, description: "An existing unplaced table" })
  @ValidateIf((o) => o.id !== undefined)
  @IsString()
  @IsNotEmpty()
  id?: string;

  @ApiProperty({ required: false })
  @ValidateIf((o) => o.id === undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  number?: string;

  @ApiProperty({ required: false })
  @ValidateIf((o) => o.id === undefined)
  @IsInt()
  @Min(1)
  @Max(200)
  capacity?: number;

  @ApiProperty()
  @IsNumber()
  @Min(COORD_MIN)
  @Max(COORD_MAX)
  posX: number;

  @ApiProperty()
  @IsNumber()
  @Min(COORD_MIN)
  @Max(COORD_MAX)
  posY: number;

  @ApiProperty()
  @IsNumber()
  @Min(10)
  @Max(2000)
  width: number;

  @ApiProperty()
  @IsNumber()
  @Min(10)
  @Max(2000)
  height: number;

  @ApiProperty()
  @IsNumber()
  @Min(-360)
  @Max(360)
  rotation: number;

  @ApiProperty({ enum: TableShape })
  @IsEnum(TableShape)
  shape: TableShape;
}

export class VenueFloorDto extends CreateFloorZoneDto {
  @ApiProperty({ type: [VenueElementDto] })
  @IsArray()
  @ArrayMaxSize(300)
  @ValidateNested({ each: true })
  @Type(() => VenueElementDto)
  elements: VenueElementDto[];

  @ApiProperty({ type: [VenueTableDto] })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => VenueTableDto)
  tables: VenueTableDto[];
}

/** A whole venue (every storey, its walls and its tables) in one request. */
export class CreateVenueDto {
  @ApiProperty({ type: [VenueFloorDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => VenueFloorDto)
  floors: VenueFloorDto[];
}
