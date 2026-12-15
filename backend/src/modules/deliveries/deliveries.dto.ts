import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsDateString, IsOptional, IsString, IsUUID } from "class-validator";
import { NormalizePhone } from "../../common/dto/normalize-phone";

export class AssignCourierDto {
  @ApiProperty({ description: "User id of a COURIER in this branch" })
  @IsUUID()
  courierId: string;
}

export class CustomerLookupQueryDto {
  @ApiProperty({ description: "Phone in any local format" })
  @NormalizePhone()
  @IsString()
  phone: string;
}

export class CourierReportQueryDto {
  @ApiPropertyOptional({ description: "ISO start (default: start of today)" })
  @IsDateString()
  @IsOptional()
  from?: string;

  @ApiPropertyOptional({ description: "ISO end (default: now)" })
  @IsDateString()
  @IsOptional()
  to?: string;
}
