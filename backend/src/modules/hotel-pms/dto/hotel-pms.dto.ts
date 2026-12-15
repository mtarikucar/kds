import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsBoolean,
  IsOptional,
  IsString,
  Length,
  Matches,
} from "class-validator";

export class SaveHotelPmsSettingsDto {
  @ApiProperty({ description: "HotelRunner hotel id (HR ID)" })
  @IsString()
  @Length(1, 64)
  @Matches(/^[A-Za-z0-9_-]+$/)
  hrId: string;

  @ApiPropertyOptional({
    description:
      "Integration token from HotelRunner. Leave empty to keep the stored one.",
  })
  @IsOptional()
  @IsString()
  @Length(0, 256)
  token?: string;

  @ApiProperty({ description: "POS id HotelRunner gave for this outlet" })
  @IsString()
  @Length(1, 64)
  posId: string;

  @ApiPropertyOptional({
    description:
      "Sales department for restaurant charges (HotelRunner api_code such as HR:37, or a mapped POS code)",
  })
  @IsOptional()
  @IsString()
  @Length(0, 64)
  departmentId?: string;

  @ApiPropertyOptional({
    description: "Revenue account for restaurant charges",
  })
  @IsOptional()
  @IsString()
  @Length(0, 64)
  revenueAccountId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}
