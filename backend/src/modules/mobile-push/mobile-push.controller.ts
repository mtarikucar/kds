import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Put,
  Request,
  UseGuards,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { TenantGuard } from "../auth/guards/tenant.guard";
import { Public } from "../auth/decorators/public.decorator";
import { SkipBranchScope } from "../auth/decorators/skip-branch-scope.decorator";
import {
  DeviceTokenDto,
  MutedKindsDto,
  RegisterDeviceDto,
} from "./mobile-push.dto";
import { MobilePushService } from "./mobile-push.service";

// SkipBranchScope: a phone belongs to a person, not to a branch.
@ApiTags("Mobile app")
@SkipBranchScope()
@Controller("mobile")
export class MobilePushController {
  constructor(
    private readonly push: MobilePushService,
    private readonly config: ConfigService,
  ) {}

  @Public()
  @Get("config")
  @ApiOperation({
    summary: "Oldest app version still served, and which phones get push",
  })
  appConfig() {
    return {
      minVersion: this.config.get<string>("MOBILE_MIN_VERSION") || "1.0.0",
      push: this.push.available(),
    };
  }

  @UseGuards(JwtAuthGuard, TenantGuard)
  @ApiBearerAuth()
  @Post("devices")
  @HttpCode(200)
  @ApiOperation({ summary: "This phone wants notifications" })
  register(@Request() req: any, @Body() dto: RegisterDeviceDto) {
    return this.push.register(req.user, dto);
  }

  @UseGuards(JwtAuthGuard, TenantGuard)
  @ApiBearerAuth()
  @Put("devices/muted")
  @ApiOperation({ summary: "Which kinds this phone stays silent about" })
  mute(@Request() req: any, @Body() dto: MutedKindsDto) {
    return this.push.setMuted(req.user.id, dto.token, dto.muted);
  }

  @UseGuards(JwtAuthGuard, TenantGuard)
  @ApiBearerAuth()
  @Post("devices/remove")
  @HttpCode(204)
  @ApiOperation({ summary: "Stop notifying this phone" })
  async remove(@Request() req: any, @Body() dto: DeviceTokenDto) {
    await this.push.unregister(req.user.id, dto.token);
  }
}
