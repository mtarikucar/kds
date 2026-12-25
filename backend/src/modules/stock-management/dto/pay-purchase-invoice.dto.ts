import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsDateString,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";

export const SUPPLIER_PAYMENT_METHODS = [
  "CASH",
  "CARD",
  "BANK_TRANSFER",
  "RETURN_CREDIT",
  "OTHER",
] as const;
export type SupplierPaymentMethod = (typeof SUPPLIER_PAYMENT_METHODS)[number];

export class PayPurchaseInvoiceDto {
  @ApiProperty({ description: "At most what is still owed on the bill" })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(1_000_000_000)
  amount: number;

  @ApiProperty({
    enum: SUPPLIER_PAYMENT_METHODS,
    description: "CASH is taken out of the branch's till",
  })
  @IsIn(SUPPLIER_PAYMENT_METHODS as unknown as string[])
  method: SupplierPaymentMethod;

  @ApiPropertyOptional({ example: "2026-06-01", description: "Default: now" })
  @IsDateString()
  @IsOptional()
  paidAt?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  @MaxLength(300)
  note?: string;

  @ApiPropertyOptional({ description: "Same key = same payment on a retry" })
  @IsString()
  @IsOptional()
  @MaxLength(64)
  idempotencyKey?: string;
}
