import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsString,
  IsInt,
  IsOptional,
  IsDateString,
  Min,
  Max,
  IsEmail,
  Matches,
  MaxLength,
  ValidateIf,
} from "class-validator";
import { AtLeastOneOf } from "../../../common/validators/at-least-one-of.decorator";
import { NormalizePhone } from "../../../common/dto/normalize-phone";
import { E164_PATTERN as PHONE_REGEX } from "../../../common/phone/e164.const";

// Phone is NORMALIZED to E.164 (NormalizePhone) before validation, so the
// caller can type any natural format — "0555 123 45 67", "+90 555 123 45 67",
// "(0555) 123-45-67" — and it lands as "+905551234567". The regex then
// asserts canonical E.164; an unparseable value passes through untouched and
// is rejected with the friendly message.
const PHONE_MESSAGE = "Lütfen geçerli bir telefon numarası girin.";

@AtLeastOneOf(["customerEmail", "customerPhone"], {
  message: "Either customerEmail or customerPhone must be provided",
})
export class CreateReservationDto {
  @ApiProperty({ description: "Reservation date", example: "2026-03-01" })
  @IsDateString()
  date: string;

  @ApiProperty({ description: "Start time", example: "19:00" })
  @IsString()
  @Matches(/^([01]?[0-9]|2[0-3]):[0-5][0-9]$/, {
    message: "Start time must be in HH:mm format",
  })
  startTime: string;

  @ApiProperty({ description: "End time", example: "20:30" })
  @IsString()
  @Matches(/^([01]?[0-9]|2[0-3]):[0-5][0-9]$/, {
    message: "End time must be in HH:mm format",
  })
  endTime: string;

  @ApiProperty({ description: "Number of guests", example: 4 })
  @IsInt()
  @Min(1)
  @Max(100)
  guestCount: number;

  @ApiProperty({ description: "Customer name", example: "John Doe" })
  @IsString()
  @MaxLength(100)
  customerName: string;

  // Phone is now optional at the DTO level — the class-level
  // @AtLeastOneOf above enforces that at least one of email/phone is
  // supplied. The regex check still applies when the field is present
  // so we don't accept junk strings.
  @ApiPropertyOptional({
    description: "Customer phone (E.164 or digits)",
    example: "+905551234567",
  })
  @NormalizePhone()
  @IsOptional()
  @ValidateIf(
    (o) =>
      o.customerPhone !== undefined &&
      o.customerPhone !== null &&
      o.customerPhone !== "",
  )
  @IsString()
  @MaxLength(20)
  @Matches(PHONE_REGEX, { message: PHONE_MESSAGE })
  customerPhone?: string;

  @ApiPropertyOptional({ description: "Customer email" })
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  customerEmail?: string;

  @ApiPropertyOptional({ description: "Notes" })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ApiPropertyOptional({ description: "Table ID" })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  tableId?: string;

  // Explicit branch selector for multi-branch tenants. Must be declared here
  // or the global whitelisting ValidationPipe strips it before it reaches
  // createPublicReservation → resolvePublicBranchId (which already honors it).
  // Omitted → oldest-active branch (unchanged single-branch behavior).
  @ApiPropertyOptional({ description: "Branch ID (multi-branch tenants)" })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  branchId?: string;
}

@AtLeastOneOf(["customerEmail", "customerPhone"], {
  message: "Either customerEmail or customerPhone must be provided",
})
export class CancelPublicReservationDto {
  @ApiPropertyOptional({ description: "Customer phone used at booking time" })
  @NormalizePhone()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  @Matches(PHONE_REGEX, { message: PHONE_MESSAGE })
  customerPhone?: string;

  @ApiPropertyOptional({ description: "Customer email used at booking time" })
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  customerEmail?: string;

  @ApiProperty({ description: "Reservation number issued at booking time" })
  @IsString()
  @MaxLength(32)
  reservationNumber: string;
}
