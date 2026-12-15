import { Global, Module, forwardRef } from "@nestjs/common";
import { PrismaModule } from "../../prisma/prisma.module";
import { LicensingService } from "./licensing.service";
import { RenewalCycleService } from "./renewal-cycle.service";
import { RenewalSchedulerService } from "./renewal-scheduler.service";
import { LicensingController } from "./licensing.controller";
import { RenewalNotificationsService } from "./renewal-notifications.service";
import { SubscriptionsModule } from "../subscriptions/subscriptions.module";
import { CheckoutModule } from "../checkout/checkout.module";
import { OutboxModule } from "../outbox/outbox.module";
import { PaytrAdapterModule } from "../payments/adapters/paytr-adapter.module";
import { BillingProfileModule } from "../billing-profile/billing-profile.module";
import { RenewalAutoChargeService } from "./renewal-auto-charge.service";
import { BillingIntervalService } from "./billing-interval.service";
import { BillingIntervalController } from "./billing-interval.controller";

/**
 * Anniversary + proration for the à-la-carte model.
 *
 * `@Global()` for the same reason EntitlementsModule is: pricing is needed by
 * the checkout quote engine, the marketplace provisioner, the renewal
 * scheduler and the licence read API, which live in four unrelated feature
 * modules. Making each of them import a licensing module would be four
 * chances to forget one — and forgetting one means a product provisioned with
 * a rolling 30-day period instead of an anniversary-aligned one, which does
 * not fail loudly; it just quietly bills the customer wrong.
 *
 * EntitlementService (the `feature.license` read) is itself global, so this
 * module only has to bring Prisma.
 */
@Global()
@Module({
  // forwardRef-free: CheckoutModule provides QuoteService (the renewal cart is
  // priced through the same engine as any other cart) and does not import
  // this module back — LicensingService reaches checkout through the @Global()
  // export, not an import.
  imports: [
    PrismaModule,
    CheckoutModule,
    OutboxModule,
    // Auto-renew charges the stored card (PayTR recurring Direkt API).
    PaytrAdapterModule,
    BillingProfileModule,
    // NotificationService (the email templates + transporter) still lives in
    // SubscriptionsModule; the renewal reminder reuses it rather than
    // standing up a second mailer.
    forwardRef(() => SubscriptionsModule),
  ],
  controllers: [LicensingController, BillingIntervalController],
  providers: [
    LicensingService,
    RenewalCycleService,
    RenewalSchedulerService,
    RenewalNotificationsService,
    RenewalAutoChargeService,
    BillingIntervalService,
  ],
  exports: [LicensingService, RenewalCycleService],
})
export class LicensingModule {}
