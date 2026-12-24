import { ApiProperty } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { Matches } from "class-validator";

export class ConnectScreenDto {
  // People type it off another screen: spaces, dashes and lower case are fine.
  @ApiProperty({ example: "A4F9K2" })
  @Transform(({ value }) =>
    typeof value === "string"
      ? value.slice(0, 32).replace(/[\s-]/g, "").toUpperCase()
      : value,
  )
  @Matches(/^[A-Z0-9]{6}$/, { message: "code must be 6 letters or digits" })
  code!: string;
}
