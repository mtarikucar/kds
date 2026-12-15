import { IsInt, IsOptional, Max, Min } from "class-validator";
import { ApiPropertyOptional } from "@nestjs/swagger";

export class FireItemsDto {
  @ApiPropertyOptional({
    description: "Fire only this course; omit to fire every held item",
    minimum: 1,
    maximum: 9,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(9)
  course?: number;
}
