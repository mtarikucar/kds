import { ApiProperty } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { IsString, MaxLength } from "class-validator";

/** Longer names become too small to read over the wall. */
export const FOUNDER_SIGN_MAX = 28;

export class UpdateFounderSignDto {
  @ApiProperty({
    example: "Kahve Durağı",
    description:
      "Name shown on the homepage restaurant's sign. Only with the business's own consent. Empty takes it down.",
  })
  @Transform(({ value }) =>
    typeof value === "string" ? value.replace(/\s+/g, " ").trim() : value,
  )
  @IsString()
  @MaxLength(FOUNDER_SIGN_MAX)
  name: string;
}
