import { Module } from "@nestjs/common";
import { PrismaModule } from "../../prisma/prisma.module";
import { OrderControlService } from "./order-control.service";
import { OrderControlsController } from "./order-controls.controller";

@Module({
  imports: [PrismaModule],
  controllers: [OrderControlsController],
  providers: [OrderControlService],
  exports: [OrderControlService],
})
export class OrderControlsModule {}
