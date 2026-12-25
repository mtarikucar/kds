import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  Matches,
  Min,
} from "class-validator";

export class ExportRangeDto {
  @ApiProperty({ example: "2026-12-01" })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  startDate: string;

  @ApiProperty({ example: "2026-12-31" })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  endDate: string;
}

export class ExportFileDto extends ExportRangeDto {
  @ApiProperty({ enum: ["luca", "general"] })
  @IsIn(["luca", "general"])
  format: "luca" | "general";

  @ApiPropertyOptional({ description: "Which file, when Luca needs several" })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  part?: number;
}

export class UpdateAccountCodesDto {
  @ApiProperty({
    description: "Ledger code per account; an empty one goes back to default",
    example: { cash: "100.01", sales10: "600.10" },
  })
  @IsObject()
  codes: Record<string, string>;
}
