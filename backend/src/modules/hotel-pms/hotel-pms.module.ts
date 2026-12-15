import { Module } from "@nestjs/common";
import { HotelPmsController } from "./hotel-pms.controller";
import { HotelPmsService } from "./hotel-pms.service";
import { HotelPmsSettingsService } from "./hotel-pms-settings.service";

@Module({
  controllers: [HotelPmsController],
  providers: [HotelPmsService, HotelPmsSettingsService],
  exports: [HotelPmsService],
})
export class HotelPmsModule {}
