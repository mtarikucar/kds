import { Body, Controller, Get, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { IsString, Length } from "class-validator";
import { CurrentUser } from "../decorators/current-user.decorator";
import { SkipBranchScope } from "../decorators/skip-branch-scope.decorator";
import { TwoFactorService } from "./two-factor.service";

export class TwoFactorCodeDto {
  /** 6-digit app code, or a 10-character backup code. */
  @IsString()
  @Length(6, 14)
  code: string;
}

const CODE_THROTTLE = { default: { limit: 5, ttl: 60_000 } };

@ApiTags("auth")
@ApiBearerAuth()
@SkipBranchScope()
@Controller("auth/2fa")
export class TwoFactorController {
  constructor(private readonly twoFactor: TwoFactorService) {}

  @Get()
  @ApiOperation({ summary: "Two-factor status of the signed-in user" })
  status(@CurrentUser("id") userId: string) {
    return this.twoFactor.status(userId);
  }

  @Post("setup")
  @Throttle(CODE_THROTTLE)
  @ApiOperation({ summary: "Start 2FA setup (QR code for an authenticator)" })
  setup(@CurrentUser("id") userId: string) {
    return this.twoFactor.setup(userId);
  }

  @Post("enable")
  @Throttle(CODE_THROTTLE)
  @ApiOperation({ summary: "Confirm 2FA setup; returns backup codes once" })
  enable(@CurrentUser("id") userId: string, @Body() dto: TwoFactorCodeDto) {
    return this.twoFactor.enable(userId, dto.code);
  }

  @Post("disable")
  @Throttle(CODE_THROTTLE)
  @ApiOperation({ summary: "Turn 2FA off (needs a current code)" })
  disable(@CurrentUser("id") userId: string, @Body() dto: TwoFactorCodeDto) {
    return this.twoFactor.disable(userId, dto.code);
  }
}
