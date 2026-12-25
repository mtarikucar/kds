import {
  IsString,
  IsOptional,
  IsEmail,
  IsBoolean,
  IsNumber,
  Min,
  IsArray,
  ValidateNested,
  Matches,
  MaxLength,
} from "class-validator";
import { Transform, Type } from "class-transformer";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { PartialType } from "@nestjs/swagger";
import { NormalizePhone } from "../../../common/dto/normalize-phone";
import { ACCOUNT_CODE } from "../../accounting/export/account-codes";
import { E164_PATTERN } from "../../../common/phone/e164.const";

export class SupplierStockItemDto {
  @ApiProperty({ description: "Stock item ID" })
  @IsString()
  stockItemId: string;

  @ApiPropertyOptional({ description: "Supplier-specific SKU" })
  @IsString()
  @IsOptional()
  supplierSku?: string;

  @ApiProperty({ description: "Unit price from this supplier", minimum: 0 })
  @IsNumber()
  @Min(0)
  unitPrice: number;

  @ApiPropertyOptional({
    description: "Is this the preferred supplier for this item",
  })
  @IsBoolean()
  @IsOptional()
  isPreferred?: boolean;
}

export class CreateSupplierDto {
  @ApiProperty({ description: "Supplier name" })
  @IsString()
  name: string;

  @ApiPropertyOptional({ description: "Contact person name" })
  @IsString()
  @IsOptional()
  contactName?: string;

  @ApiPropertyOptional({ description: "Supplier email" })
  @IsEmail()
  @IsOptional()
  email?: string;

  // Phone is NORMALIZED to E.164 before validation (NormalizePhone), so the
  // user can type any natural format — "0555 123 45 67", "+90 555 123 45 67",
  // "(0555) 123-45-67" — and it lands as "+905551234567". An unparseable
  // value passes through untouched and fails the E.164 check below.
  @ApiPropertyOptional({ description: "Supplier phone" })
  @NormalizePhone()
  @IsString()
  @IsOptional()
  @MaxLength(20)
  @Matches(E164_PATTERN, {
    message: "Lütfen geçerli bir telefon numarası girin.",
  })
  phone?: string;

  @ApiPropertyOptional({ description: "Supplier address" })
  @IsString()
  @IsOptional()
  address?: string;

  @ApiPropertyOptional({ description: "VKN (10) or TCKN (11 digits)" })
  // An emptied form field clears it.
  @Transform(({ value }) =>
    typeof value === "string" ? value.replace(/\s+/g, "") || null : value,
  )
  @IsOptional()
  @Matches(/^(\d{10}|\d{11})$/, {
    message: "Vergi numarası 10, T.C. kimlik numarası 11 haneli olmalı.",
  })
  taxId?: string | null;

  @ApiPropertyOptional({ description: "Tax office" })
  @IsString()
  @IsOptional()
  @MaxLength(100)
  taxOffice?: string;

  @ApiPropertyOptional({
    description: "Ledger code of this supplier in the accounting program",
  })
  @Transform(({ value }) =>
    typeof value === "string" ? value.trim() || null : value,
  )
  @IsString()
  @IsOptional()
  @Matches(ACCOUNT_CODE, { message: "Hesap kodu geçersiz." })
  accountCode?: string | null;

  @ApiPropertyOptional({ description: "Payment terms (e.g. Net 30, COD)" })
  @IsString()
  @IsOptional()
  paymentTerms?: string;

  @ApiPropertyOptional({ description: "Notes" })
  @IsString()
  @IsOptional()
  notes?: string;
}

export class UpdateSupplierDto extends PartialType(CreateSupplierDto) {
  @ApiPropertyOptional({ description: "Whether supplier is active" })
  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}
