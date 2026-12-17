import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Length,
  Matches,
} from "class-validator";
import { BANK_CODES } from "../bank-pos";

export class SaveMerchantGatewayDto {
  @ApiProperty({ enum: ["paytr", "iyzico", "bank"] })
  @IsIn(["paytr", "iyzico", "bank"])
  provider: "paytr" | "iyzico" | "bank";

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

  // ── bank virtual POS ───────────────────────────────────────────────
  @ApiPropertyOptional({ enum: BANK_CODES })
  @IsOptional()
  @IsIn(BANK_CODES)
  bank?: string;

  @ApiPropertyOptional({
    description:
      "Mağaza No / Üye İşyeri No (Nestpay Client ID, Garanti, Denizbank ShopCode, QNB MerchantID, Akbank merchantSafeId, VakıfBank HostMerchantId).",
  })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9]{0,40}$/, {
    message: "Mağaza / Üye İşyeri No yalnızca harf ve rakam olmalı",
  })
  bankMerchantId?: string;

  @ApiPropertyOptional({
    description:
      "Terminal No (Garanti), terminalSafeId (Akbank), HostTerminalId (VakıfBank)",
  })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9]{0,40}$/, {
    message: "Terminal No yalnızca harf ve rakam olmalı",
  })
  bankTerminalId?: string;

  @ApiPropertyOptional({
    description: "QNB PayFor: UserCode (API kullanıcısı)",
  })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_.-]{0,64}$/, {
    message: "Kullanıcı kodu yalnızca harf, rakam, _ . - içerebilir",
  })
  bankUserCode?: string;

  @ApiPropertyOptional({
    description:
      "Garanti BBVA: PROVAUT şifresi. VakıfBank: üye işyeri şifresi. Leave empty to keep the stored one.",
  })
  @IsOptional()
  @IsString()
  @Length(0, 128)
  bankProvisionPassword?: string;

  @ApiPropertyOptional({
    description:
      "3D Secure store key (Nestpay) / 3D güvenlik anahtarı (Garanti). Leave empty to keep the stored one.",
  })
  @IsOptional()
  @IsString()
  @Length(0, 128)
  bankStoreKey?: string;

  // ── common ─────────────────────────────────────────────────────────
  @ApiPropertyOptional({
    description:
      "PayTR test mode / iyzico sandbox / bank test gate. Default false (live).",
  })
  @IsOptional()
  @IsBoolean()
  testMode?: boolean;
}
