import { Controller, Get, Query, Req, Res, UseGuards } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiTags,
} from "@nestjs/swagger";
import { IsLatitude, IsLongitude } from "class-validator";
import type { Response } from "express";
import { UserRole } from "../../common/constants/roles.enum";
import { Roles } from "../auth/decorators/roles.decorator";
import { SkipBranchScope } from "../auth/decorators/skip-branch-scope.decorator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { TownMapsService } from "./town-maps.service";

export class TownMapQueryDto {
  @ApiProperty({ description: "Latitude of the venue, as it is stored" })
  @IsLatitude()
  lat: number;

  @ApiProperty({ description: "Longitude of the venue, as it is stored" })
  @IsLongitude()
  lng: number;
}

@ApiTags("Town maps")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@SkipBranchScope()
@Controller("v1/town-maps")
export class TownMapsController {
  constructor(private readonly towns: TownMapsService) {}

  /** For everybody who works there: they all fly to their venue. */
  @Get()
  @Roles(...Object.values(UserRole))
  @ApiOperation({
    summary:
      "The neighbourhood around a venue of the tenant: 200 the map, 202 it is being made, 204 there is none",
  })
  async around(
    @Req() req: any,
    @Query() at: TownMapQueryDto,
    @Res() res: Response,
  ) {
    const map = await this.towns.around(req.user.tenantId, at);
    if (map.state !== "ready") {
      res
        .status(map.state === "making" ? 202 : 204)
        .set("Cache-Control", "no-store")
        .end();
      return;
    }
    res
      .type("json")
      .set({
        "Content-Encoding": "gzip",
        "Cache-Control": "private, max-age=604800",
        ETag: `"${map.tag}"`,
      })
      .send(Buffer.from(map.file));
  }
}
