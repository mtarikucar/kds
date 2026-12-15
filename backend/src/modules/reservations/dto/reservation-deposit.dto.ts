import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Max,
  Min,
} from "class-validator";

export const DEPOSIT_METHODS = ["CASH", "CARD"] as const;
export type DepositMethod = (typeof DEPOSIT_METHODS)[number];

/** Body for POST /reservations/:id/deposit — staff record a kapora. */
export class TakeReservationDepositDto {
  @ApiProperty({ description: "Deposit amount", minimum: 0.01 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(1_000_000)
  amount: number;

  @ApiProperty({ enum: DEPOSIT_METHODS })
  @IsIn(DEPOSIT_METHODS as unknown as string[])
  method: DepositMethod;

  @ApiPropertyOptional({ description: "Free-form note for the till record" })
  @IsOptional()
  @IsString()
  @MaxLength(240)
  note?: string;
}

/** Body for POST /reservations/:id/deposit/refund. */
export class RefundReservationDepositDto {
  @ApiPropertyOptional({ description: "Why the deposit is given back" })
  @IsOptional()
  @IsString()
  @MaxLength(240)
  reason?: string;
}
