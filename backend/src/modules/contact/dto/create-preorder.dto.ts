import { ApiProperty } from "@nestjs/swagger";
import { IsString, Matches, MaxLength } from "class-validator";

export class CreatePreorderDto {
  @ApiProperty({ example: "fiscal_hugin" })
  @IsString()
  @MaxLength(64)
  @Matches(/^[a-z0-9_]+$/)
  addOnCode!: string;
}
