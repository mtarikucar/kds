import { Module, forwardRef } from "@nestjs/common";
import { PrismaModule } from "../../prisma/prisma.module";
import { CallerService } from "./caller.service";
import { CallerController } from "./caller.controller";
import { MockCallerProvider } from "./adapters/mock-caller.provider";
import { CallerProviderRegistry } from "./caller-provider.registry";
import { SubscriptionsModule } from "../subscriptions/subscriptions.module";
import { KdsModule } from "../kds/kds.module";
import { CallerSettingsService } from "./caller-settings.service";
import { CallerPopupRelay } from "./caller-popup.relay";

@Module({
  imports: [PrismaModule, SubscriptionsModule, forwardRef(() => KdsModule)],
  controllers: [CallerController],
  providers: [
    CallerService,
    MockCallerProvider,
    CallerProviderRegistry,
    CallerSettingsService,
    CallerPopupRelay,
  ],
  exports: [CallerService],
})
export class CallerModule {}
