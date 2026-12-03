import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsString,
  IsInt,
  IsOptional,
  IsDateString,
  IsBoolean,
  IsIn,
  Min,
  Max,
  IsEmail,
  Matches,
  MaxLength,
  ValidateIf,
} from "class-validator";
import { NormalizePhone } from "../../../common/dto/normalize-phone";
import { ReservationSource } from "../constants/reservation-source.enum";

// Mirrors CreateReservationDto's phone handling — normalized to E.164 first,
// then validated — so a staff-entered phone lands in the same canonical shape
// the public lookup endpoint reads as the auth signal.
const PHONE_REGEX = /^\+[1-9]\d{6,14}$/;
const PHONE_MESSAGE = "Lütfen geçerli bir telefon numarası girin.";

/**
 * Staff-side reservation create (POST /reservations, ADMIN/MANAGER).
 * Differences from the public CreateReservationDto:
 *  - endTime optional (defaults to start + settings.defaultDuration),
 *  - contact fields fully optional (a WALKIN needs none; the UI asks for at
 *    least one on PHONE, but staff judgment rules — no @AtLeastOneOf here),
 *  - adminNotes / source / autoSeat exist only on this surface.
 */
export class CreateStaffReservationDto {
  @ApiProperty({ description: "Reservation date", example: "2026-08-01" })
  @IsDateString()
  date: string;

  @ApiProperty({ description: "Start time", example: "19:00" })
  @IsString()
  @Matches(/^([01]?[0-9]|2[0-3]):[0-5][0-9]$/, {
    message: "Start time must be in HH:mm format",
  })
  startTime: string;

  @ApiPropertyOptional({
    description: "End time (defaults to start + default duration)",
    example: "20:30",
  })
  @IsOptional()
  @IsString()
  @Matches(/^([01]?[0-9]|2[0-3]):[0-5][0-9]$/, {
    message: "End time must be in HH:mm format",
  })
  endTime?: string;

  @ApiProperty({ description: "Number of guests", example: 4 })
  @IsInt()
  @Min(1)
  @Max(100)
  guestCount: number;

  @ApiProperty({ description: "Customer name", example: "John Doe" })
  @IsString()
  @MaxLength(100)
  customerName: string;

  @ApiPropertyOptional({
    description: "Customer phone (E.164 or digits)",
    example: "+905551234567",
  })
  @NormalizePhone("TR")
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

  @ApiPropertyOptional({ description: "Staff-only notes" })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  adminNotes?: string;

  @ApiPropertyOptional({ description: "Table ID" })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  tableId?: string;

  // The write always lands in the caller's active branch (X-Branch-Id →
  // @CurrentScope). Accepted here only so an explicit client value can be
  // cross-checked against the scope instead of silently ignored.
  @ApiPropertyOptional({ description: "Branch ID (must match active branch)" })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  branchId?: string;

  @ApiPropertyOptional({
    description: "Origin channel",
    enum: [ReservationSource.PHONE, ReservationSource.WALKIN],
    default: ReservationSource.PHONE,
  })
  @IsOptional()
  @IsIn([ReservationSource.PHONE, ReservationSource.WALKIN])
  source?: ReservationSource.PHONE | ReservationSource.WALKIN;

  @ApiPropertyOptional({
    description: "Walk-in: create and immediately seat (requires tableId)",
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  autoSeat?: boolean;
}
