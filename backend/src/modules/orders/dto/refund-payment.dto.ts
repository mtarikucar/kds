import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsBoolean, IsOptional, IsString, MaxLength } from "class-validator";
import { EmptyStringToUndefined } from "../../../common/dto/transforms";

/** Body for POST /orders/:orderId/payments/:paymentId/refund. */
export class RefundPaymentDto {
  @ApiPropertyOptional({ description: "Why the payment is given back" })
  @EmptyStringToUndefined()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;

  @ApiPropertyOptional({
    description:
      "true: the bill opens again so it can be paid another way. false: when no other payment is left, the bill is cancelled.",
  })
  @IsOptional()
  @IsBoolean()
  reopen?: boolean;
}
