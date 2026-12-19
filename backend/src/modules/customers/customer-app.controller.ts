import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  Request,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { Type } from "class-transformer";
import {
  IsBoolean,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from "class-validator";
import type { Request as ExpressRequest, Response } from "express";
import { Public } from "../auth/decorators/public.decorator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { TenantGuard } from "../auth/guards/tenant.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { Roles } from "../auth/decorators/roles.decorator";
import { UserRole } from "../../common/constants/roles.enum";
import { CustomerAppService } from "./customer-app.service";

class ShortcutsDto {
  @IsBoolean() orders: boolean;
  @IsBoolean() loyalty: boolean;
}

class CustomerAppDto {
  @IsBoolean() enabled: boolean;
  @IsString() @MaxLength(45) name: string;
  @IsOptional() @IsString() @MaxLength(12) shortName?: string;
  @Matches(/^#[0-9a-fA-F]{6}$/) themeColor: string;
  @IsOptional() @Matches(/^#[0-9a-fA-F]{6}$/) backgroundColor?: string;
  @IsOptional()
  @ValidateNested()
  @Type(() => ShortcutsDto)
  shortcuts?: ShortcutsDto;
}

@ApiTags("customer-app")
@ApiBearerAuth()
@Controller("customer-app")
@UseGuards(JwtAuthGuard, TenantGuard, RolesGuard)
export class CustomerAppController {
  constructor(private readonly app: CustomerAppService) {}

  @Get()
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Branded customer app settings" })
  get(@Request() req: any) {
    return this.app.staffView(req.tenantId);
  }

  @Put()
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Save / publish the branded customer app" })
  save(@Request() req: any, @Body() dto: CustomerAppDto) {
    return this.app.saveConfig(
      req.tenantId,
      dto as unknown as Record<string, unknown>,
    );
  }

  @Post("icon")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @UseInterceptors(
    FileInterceptor("icon", {
      limits: { fileSize: 5 * 1024 * 1024, files: 1 },
      fileFilter: (_req, file, cb) =>
        ["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)
          ? cb(null, true)
          : cb(new BadRequestException("Invalid file type"), false),
    }),
  )
  @ApiConsumes("multipart/form-data")
  @ApiOperation({ summary: "Upload the app icon (square crop, 512 px)" })
  icon(@Request() req: any, @UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException("No file uploaded");
    return this.app.saveIcon(req.tenantId, file.buffer);
  }

  @Delete("icon")
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @ApiOperation({ summary: "Go back to the letter icon" })
  removeIcon(@Request() req: any) {
    return this.app.removeIcon(req.tenantId);
  }
}

@Public()
@Controller("customer-public/app")
export class CustomerAppPublicController {
  constructor(private readonly app: CustomerAppService) {}

  @Get(":tenantId")
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiOperation({ summary: "Is the branded app published (name, colours)" })
  info(@Param("tenantId", ParseUUIDPipe) tenantId: string) {
    return this.app.publicInfo(tenantId);
  }

  @Get(":tenantId/manifest.webmanifest")
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiOperation({ summary: "Web app manifest for the restaurant's app" })
  async manifest(
    @Param("tenantId", ParseUUIDPipe) tenantId: string,
    @Query("origin") origin: string | undefined,
    @Req() req: ExpressRequest,
    @Res() res: Response,
  ) {
    const proto = String(
      req.headers["x-forwarded-proto"] ?? req.protocol,
    ).split(",")[0];
    const apiBase = `${proto}://${req.get("host")}/api`;
    const body = await this.app.manifest(tenantId, origin, apiBase);
    res
      .type("application/manifest+json")
      .set("Cache-Control", "public, max-age=300")
      .send(JSON.stringify(body));
  }

  @Get(":tenantId/icon-:size.png")
  @Throttle({ default: { limit: 240, ttl: 60_000 } })
  @ApiOperation({ summary: "App icon PNG (192, 180 or 512)" })
  async icon(
    @Param("tenantId", ParseUUIDPipe) tenantId: string,
    @Param("size") size: string,
    @Res() res: Response,
  ) {
    const png = await this.app.iconPng(tenantId, Number(size));
    res
      .type("image/png")
      .set("Cache-Control", "public, max-age=86400")
      .send(png);
  }
}
