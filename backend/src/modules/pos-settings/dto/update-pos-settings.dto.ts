import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  Matches,
  MaxLength,
} from "class-validator";
import { ApiPropertyOptional } from "@nestjs/swagger";

export class UpdatePosSettingsDto {
  @ApiPropertyOptional({
    description: "Enable tableless mode (orders without table selection)",
  })
  @IsBoolean()
  @IsOptional()
  enableTablelessMode?: boolean;

  @ApiPropertyOptional({
    description:
      "Enable two-step checkout (separate order creation and payment)",
  })
  @IsBoolean()
  @IsOptional()
  enableTwoStepCheckout?: boolean;

  @ApiPropertyOptional({ description: "Show product images in POS menu" })
  @IsBoolean()
  @IsOptional()
  showProductImages?: boolean;

  @ApiPropertyOptional({ description: "Enable customer ordering from QR menu" })
  @IsBoolean()
  @IsOptional()
  enableCustomerOrdering?: boolean;

  @ApiPropertyOptional({
    description:
      "Enable customer self-pay via PayTR hosted iFrame from QR menu. Requires a configured PayTR merchant account.",
  })
  @IsBoolean()
  @IsOptional()
  enableCustomerSelfPay?: boolean;

  @ApiPropertyOptional({
    description: "Default floor plan view mode",
    enum: ["2d", "3d"],
  })
  @IsString()
  @IsIn(["2d", "3d"])
  @IsOptional()
  defaultMapView?: "2d" | "3d";

  @ApiPropertyOptional({
    description:
      "Require SERVED status for dine-in payment in two-step checkout",
  })
  @IsBoolean()
  @IsOptional()
  requireServedForDineInPayment?: boolean;

  @ApiPropertyOptional({
    description:
      "Kuver: amount per guest on dine-in orders, KDV-inclusive (0 = off)",
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100000)
  @IsOptional()
  coverChargePerGuest?: number;

  @ApiPropertyOptional({
    description:
      "Servis ücreti: percent of the discounted items total on dine-in orders (0 = off)",
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(50)
  @IsOptional()
  serviceChargePercent?: number;

  @ApiPropertyOptional({
    description: "KDV rate of the cover and service charges",
  })
  @IsInt()
  @IsIn([0, 1, 10, 20])
  @IsOptional()
  chargesTaxRate?: number;

  @ApiPropertyOptional({
    description: "Let guests order delivery to their address from the menu",
  })
  @IsBoolean()
  @IsOptional()
  enableOnlineDelivery?: boolean;

  @ApiPropertyOptional({ description: "Minimum basket for online delivery" })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100000)
  @IsOptional()
  onlineDeliveryMinOrder?: number;

  @ApiPropertyOptional({
    description: "Short note shown at delivery checkout (area, times)",
  })
  @IsString()
  @MaxLength(200)
  @IsOptional()
  onlineDeliveryNote?: string | null;

  @ApiPropertyOptional({
    description: "WhatsApp number for 'order on WhatsApp' (E.164, +90...)",
  })
  @IsOptional()
  @Matches(/^\+[1-9]\d{7,14}$/)
  whatsappOrderNumber?: string | null;
}
