import {
  ArrayUnique,
  IsArray,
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
import { MEAL_VOUCHER_METHODS } from "../../../common/constants/order-status.enum";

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

  @ApiPropertyOptional({
    description: "Let guests order from the site and pick it up (gel-al)",
  })
  @IsBoolean()
  @IsOptional()
  enableOnlinePickup?: boolean;

  @ApiPropertyOptional({ description: "Delivery fee (KDV incl.), 0 = free" })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(10000)
  @IsOptional()
  onlineDeliveryFee?: number;

  @ApiPropertyOptional({
    description: "Basket total from which delivery is free (0 = never)",
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100000)
  @IsOptional()
  onlineDeliveryFreeOver?: number;

  @ApiPropertyOptional({
    description: "Delivery radius in km from the restaurant (0 = no limit)",
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  @IsOptional()
  onlineDeliveryRadiusKm?: number;

  @ApiPropertyOptional({
    description: "Meal cards (yemek kartı) the business takes at the till",
    enum: MEAL_VOUCHER_METHODS,
    isArray: true,
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(MEAL_VOUCHER_METHODS as unknown as string[], { each: true })
  mealCards?: string[];

  @ApiPropertyOptional({
    description: "Google review link printed as a QR on receipts",
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Matches(/^https:\/\/[^\s]+$/, {
    message: "googleReviewUrl must be an https:// link",
  })
  googleReviewUrl?: string | null;
}
