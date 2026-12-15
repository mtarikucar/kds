import { Module } from "@nestjs/common";
import { PaytrAdapter } from "./paytr.adapter";
import { PaytrSessionService } from "./paytr-session.service";

/**
 * Standalone module wrapping the PayTR HTTP adapter.
 *
 * Both PaymentsModule (intent creation, webhook) and SubscriptionsModule
 * (recurring auto-charge in the scheduler) need the adapter. Keeping it
 * in PaymentsModule and importing PaymentsModule from SubscriptionsModule
 * would create a cycle (PaymentsModule already imports SubscriptionsModule
 * for BillingService). Hoisting the adapter into its own tiny module
 * breaks the cycle cleanly.
 */
@Module({
  // PaytrSessionService backs the Direkt API hosted page (/pay/:id); the
  // adapter creates sessions through it. PrismaModule is @Global().
  providers: [PaytrAdapter, PaytrSessionService],
  exports: [PaytrAdapter, PaytrSessionService],
})
export class PaytrAdapterModule {}
