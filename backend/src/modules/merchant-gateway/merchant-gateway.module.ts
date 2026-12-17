import { Global, Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { PrismaModule } from "../../prisma/prisma.module";
import { PaytrAdapterModule } from "../payments/adapters/paytr-adapter.module";
import { MerchantGatewayController } from "./merchant-gateway.controller";
import { MerchantGatewayService } from "./merchant-gateway.service";
import { IyzicoClient } from "./iyzico.client";

/**
 * Global so the payments webhook/session controllers and the customer
 * self-pay services can inject it without another forwardRef cycle.
 */
@Global()
@Module({
  imports: [ConfigModule, PrismaModule, PaytrAdapterModule],
  controllers: [MerchantGatewayController],
  providers: [MerchantGatewayService, IyzicoClient],
  exports: [MerchantGatewayService, IyzicoClient],
})
export class MerchantGatewayModule {}
