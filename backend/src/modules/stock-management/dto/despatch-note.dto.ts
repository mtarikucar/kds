import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import {
  IsDateString,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from "class-validator";

const compact = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.replace(/\s+/g, "").toUpperCase() : value;
const trimmed = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;

/** Either the driver or the carrier firm has to be named, or both. */
export class SendDespatchNoteDto {
  @ApiProperty({ example: "42ABC123" })
  @Transform(compact)
  @Matches(/^(0[1-9]|[1-7][0-9]|8[01])[A-Z]+[0-9]+$/, {
    message: "plate must be a Turkish licence plate",
  })
  @MaxLength(12)
  plate: string;

  @ApiPropertyOptional()
  @Transform(trimmed)
  @ValidateIf((o) => !o.carrierTaxId || o.driverNationalId)
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  driverFirstName?: string;

  @ApiPropertyOptional()
  @Transform(trimmed)
  @ValidateIf((o) => !o.carrierTaxId || o.driverNationalId)
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  driverLastName?: string;

  @ApiPropertyOptional({ description: "TCKN; sent, never stored" })
  @Transform(compact)
  @ValidateIf((o) => !o.carrierTaxId || o.driverNationalId)
  @Matches(/^\d{11}$/, { message: "driverNationalId must have 11 digits" })
  driverNationalId?: string;

  @ApiPropertyOptional()
  @Transform(trimmed)
  @ValidateIf((o) => !!o.carrierTaxId)
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  carrierName?: string;

  @ApiPropertyOptional({ description: "VKN (10) or TCKN (11)" })
  @Transform(compact)
  @IsOptional()
  @Matches(/^(\d{10}|\d{11})$/, {
    message: "carrierTaxId must have 10 or 11 digits",
  })
  carrierTaxId?: string;

  @ApiPropertyOptional({ description: "When the goods leave; default: now" })
  @IsDateString()
  @IsOptional()
  despatchAt?: string;
}
