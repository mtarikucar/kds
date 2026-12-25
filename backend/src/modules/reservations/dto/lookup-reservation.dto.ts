import { ApiPropertyOptional, ApiProperty } from "@nestjs/swagger";
import {
  IsEmail,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from "class-validator";
import { AtLeastOneOf } from "../../../common/validators/at-least-one-of.decorator";
import { NormalizePhone } from "../../../common/dto/normalize-phone";
import { E164_PATTERN as PHONE_REGEX } from "../../../common/phone/e164.const";

// Phone is NORMALIZED to E.164 (NormalizePhone) before validation, mirroring
// CreateReservationDto + CancelPublicReservationDto so the same natural
// formats the booker typed resolve to the canonical value stored on
// reservation.customerPhone. Without the DTO this endpoint accepted raw
// query strings of any length (URL strings aren't bounded by the body-parser
// limit; only the front proxy's URL cap helps).
const PHONE_MESSAGE = "Lütfen geçerli bir telefon numarası girin.";

/**
 * Query for GET /public/reservations/:tenantId/lookup.
 *
 * The guest proves the booking is theirs with its number and whichever contact
 * they left. All fields are equality-matched against indexed columns. The 10/min
 * throttle bounds traffic; the DTO bounds payload shape so a probing
 * attacker can't slow down the DB with megabyte query strings.
 */
@AtLeastOneOf(["phone", "email"], {
  message: "Either phone or email must be provided",
})
export class LookupReservationDto {
  @ApiPropertyOptional({
    description: "Customer phone from booking time (E.164-ish)",
  })
  @NormalizePhone()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  @Matches(PHONE_REGEX, { message: PHONE_MESSAGE })
  phone?: string;

  @ApiPropertyOptional({ description: "Customer email from booking time" })
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @ApiProperty({ description: "Reservation number issued at booking time" })
  @IsString()
  @MaxLength(32)
  reservationNumber: string;
}
