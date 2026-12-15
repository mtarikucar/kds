import { ApiProperty } from "@nestjs/swagger";
import { IsUUID } from "class-validator";

/** Body for POST /orders/:orderId/payments/deposit. */
export class ApplyReservationDepositDto {
  @ApiProperty({ description: "Reservation whose held deposit is used" })
  @IsUUID()
  reservationId: string;
}
