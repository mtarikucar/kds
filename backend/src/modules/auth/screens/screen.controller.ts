import { Body, Controller, Post, Req, Res, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { Request, Response } from "express";
import { getClientIp } from "../../../common/helpers/client-ip.helper";
import { CurrentUser } from "../decorators/current-user.decorator";
import { Public } from "../decorators/public.decorator";
import { SkipBranchScope } from "../decorators/skip-branch-scope.decorator";
import { JwtAuthGuard } from "../guards/jwt-auth.guard";
import { setRefreshCookie, stripRefresh } from "../refresh-cookie";
import { ConnectScreenDto } from "./screen.dto";
import { ScreenService } from "./screen.service";

@ApiTags("auth")
@Controller("auth/screen")
@SkipBranchScope()
export class ScreenController {
  constructor(private readonly screens: ScreenService) {}

  // A 6-character code lives 10 minutes; a handful of tries a minute is
  // enough for typing mistakes and nowhere near guessing one.
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post()
  @ApiOperation({
    summary: "Sign a kitchen screen or waiter tablet in with its pair code",
  })
  async connect(
    @Body() dto: ConnectScreenDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { auth, screen } = await this.screens.connect(
      dto.code,
      getClientIp(req),
      req.headers["user-agent"],
    );
    setRefreshCookie(res, auth.refreshToken);
    return { ...stripRefresh(auth), screen };
  }

  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post("alive")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Keep a connected screen shown as online" })
  alive(@CurrentUser("id") userId: string) {
    return this.screens.alive(userId);
  }
}
