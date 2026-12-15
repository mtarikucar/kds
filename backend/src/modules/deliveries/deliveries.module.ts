import { Module, forwardRef } from "@nestjs/common";
import { PrismaModule } from "../../prisma/prisma.module";
import { KdsModule } from "../kds/kds.module";
import { DeliveryPlatformsModule } from "../delivery-platforms/delivery-platforms.module";
import { DeliveriesController } from "./deliveries.controller";
import { DeliveriesService } from "./deliveries.service";

/** Paket servis with the restaurant's own couriers. */
@Module({
  imports: [
    PrismaModule,
    forwardRef(() => KdsModule),
    forwardRef(() => DeliveryPlatformsModule),
  ],
  controllers: [DeliveriesController],
  providers: [DeliveriesService],
})
export class DeliveriesModule {}
