import { Module } from "@nestjs/common";
import { PrismaModule } from "../../prisma/prisma.module";
import { TownMapsController } from "./town-maps.controller";
import { TownMapsService } from "./town-maps.service";

/** The real neighbourhoods of the venues, from open map data, for the flight onto them. */
@Module({
  imports: [PrismaModule],
  controllers: [TownMapsController],
  providers: [TownMapsService],
})
export class TownMapsModule {}
