import {
  Body,
  Controller,
  Get,
  Post,
  Request,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { IsArray, IsBoolean, IsIn, IsOptional } from "class-validator";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../../auth/guards/roles.guard";
import { TenantGuard } from "../../auth/guards/tenant.guard";
import { Roles } from "../../auth/decorators/roles.decorator";
import { UserRole } from "../../../common/constants/roles.enum";
import { MenuTranslationService } from "../services/menu-translation.service";
import { MENU_TRANSLATION_LANGS } from "../services/menu-translations.util";

export class TranslateMenuDto {
  @IsOptional()
  @IsArray()
  @IsIn(MENU_TRANSLATION_LANGS as unknown as string[], { each: true })
  languages?: string[];

  @IsOptional()
  @IsBoolean()
  overwrite?: boolean;
}

@ApiTags("menu-translations")
@Controller("menu/translations")
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
export class MenuTranslationController {
  constructor(private readonly translations: MenuTranslationService) {}

  @Get("status")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Whether automatic menu translation is available" })
  status() {
    return { configured: this.translations.isConfigured() };
  }

  @Post("auto")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Throttle({
    short: { ttl: 10_000, limit: 2 },
    long: { ttl: 60_000, limit: 5 },
  })
  @ApiOperation({
    summary:
      "Translate product and category names/descriptions into the QR menu languages",
  })
  translate(@Request() req, @Body() dto: TranslateMenuDto) {
    return this.translations.translateMenu(req.tenantId, dto);
  }
}
