import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Length,
  Matches,
} from "class-validator";

export class SaveMerchantGatewayDto {
  @ApiProperty({ enum: ["paytr", "iyzico"] })
  @IsIn(["paytr", "iyzico"])
  provider: "paytr" | "iyzico";

  // ── PayTR ──────────────────────────────────────────────────────────
  @ApiPropertyOptional({ description: "PayTR Mağaza No (merchant_id)" })
  @IsOptional()
  @IsString()
  @Matches(/^\d{1,12}$/, { message: "PayTR Mağaza No yalnızca rakam olmalı" })
  merchantId?: string;

  @ApiPropertyOptional({
    description: "PayTR merchant_key. Leave empty to keep the stored one.",
  })
  @IsOptional()
  @IsString()
  @Length(0, 128)
  merchantKey?: string;

  @ApiPropertyOptional({
    description: "PayTR merchant_salt. Leave empty to keep the stored one.",
  })
  @IsOptional()
  @IsString()
  @Length(0, 128)
  merchantSalt?: string;

  @ApiPropertyOptional({ enum: ["iframe", "direct"] })
  @IsOptional()
  @IsIn(["iframe", "direct"])
  integration?: "iframe" | "direct";

  // ── iyzico ─────────────────────────────────────────────────────────
  @ApiPropertyOptional({
    description: "iyzico API key. Leave empty to keep the stored one.",
  })
  @IsOptional()
  @IsString()
  @Length(0, 256)
  apiKey?: string;

  @ApiPropertyOptional({
    description: "iyzico secret key. Leave empty to keep the stored one.",
  })
  @IsOptional()
  @IsString()
  @Length(0, 256)
  secretKey?: string;

  // ── common ─────────────────────────────────────────────────────────
  @ApiPropertyOptional({
    description: "PayTR test mode / iyzico sandbox. Default false (live).",
  })
  @IsOptional()
  @IsBoolean()
  testMode?: boolean;
}
