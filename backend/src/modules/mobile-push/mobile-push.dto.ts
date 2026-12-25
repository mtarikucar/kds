import {
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";
import { PUSH_KINDS } from "./mobile-push.kinds";

export class DeviceTokenDto {
  // Goes into the path of the request to Apple, hence the strict alphabet.
  @IsString()
  @MinLength(20)
  @MaxLength(500)
  @Matches(/^[A-Za-z0-9_:-]+$/)
  token: string;
}

export class RegisterDeviceDto extends DeviceTokenDto {
  @IsIn(["ios", "android"])
  platform: "ios" | "android";

  @IsOptional()
  @IsString()
  @MaxLength(8)
  locale?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  appVersion?: string;
}

export class MutedKindsDto extends DeviceTokenDto {
  @IsArray()
  @IsIn(PUSH_KINDS as unknown as string[], { each: true })
  muted: string[];
}
