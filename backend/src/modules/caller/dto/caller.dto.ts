import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from "class-validator";

export class LocalCallDto {
  @ApiProperty({ description: "Caller number as the device shows it" })
  @IsString()
  @MaxLength(32)
  phone: string;

  @ApiPropertyOptional({ enum: ["incoming", "answered", "ended", "missed"] })
  @IsOptional()
  @IsIn(["incoming", "answered", "ended", "missed"])
  kind?: string;

  @ApiPropertyOptional({ description: "Device-side call id, for dedup" })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  callId?: string;

  @ApiPropertyOptional({ description: "Admin test call from settings" })
  @IsOptional()
  @IsBoolean()
  test?: boolean;
}

export class LinkCallOrderDto {
  @ApiProperty()
  @IsUUID()
  orderId: string;
}
