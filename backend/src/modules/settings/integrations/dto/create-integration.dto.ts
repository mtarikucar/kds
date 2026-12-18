import {
  IsString,
  IsBoolean,
  IsEnum,
  IsOptional,
  IsObject,
} from "class-validator";
import { ApiProperty } from "@nestjs/swagger";

export enum IntegrationType {
  PAYMENT_GATEWAY = "PAYMENT_GATEWAY",
  POS_HARDWARE = "POS_HARDWARE",
  THIRD_PARTY_API = "THIRD_PARTY_API",
  DELIVERY_APP = "DELIVERY_APP",
  ACCOUNTING = "ACCOUNTING",
  CRM = "CRM",
  INVENTORY = "INVENTORY",
  // Per-device hardware rows read by the desktop app
  // (GET /hardware/config). Before these were listed here the settings
  // page's "add device" save was rejected with 400, so no LAN/USB printer
  // could ever reach the desktop app.
  THERMAL_PRINTER = "THERMAL_PRINTER",
  CASH_DRAWER = "CASH_DRAWER",
  RESTAURANT_PAGER = "RESTAURANT_PAGER",
  BARCODE_READER = "BARCODE_READER",
  CUSTOMER_DISPLAY = "CUSTOMER_DISPLAY",
  KITCHEN_DISPLAY = "KITCHEN_DISPLAY",
  SCALE_DEVICE = "SCALE_DEVICE",
  CALLER_ID = "CALLER_ID",
}

export class CreateIntegrationDto {
  @ApiProperty({ enum: IntegrationType })
  @IsEnum(IntegrationType)
  integrationType: IntegrationType;

  @ApiProperty({ example: "stripe" })
  @IsString()
  provider: string;

  @ApiProperty({ example: "Stripe Payment Gateway", required: false })
  @IsString()
  @IsOptional()
  name?: string;

  @ApiProperty({
    example: { apiKey: "sk_test_...", webhookSecret: "whsec_..." },
  })
  @IsObject()
  config: Record<string, any>;

  @ApiProperty({ required: false })
  @IsBoolean()
  @IsOptional()
  isEnabled?: boolean;

  @ApiProperty({ required: false })
  @IsString()
  @IsOptional()
  notes?: string;
}
