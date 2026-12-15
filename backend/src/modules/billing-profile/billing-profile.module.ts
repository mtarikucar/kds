import { Module } from "@nestjs/common";
import { PrismaModule } from "../../prisma/prisma.module";
import { PaytrAdapterModule } from "../payments/adapters/paytr-adapter.module";
import { TenantBillingProfileService } from "./tenant-billing-profile.service";
import { BillingProfileController } from "./billing-profile.controller";

/**
 * Stored card + auto-renew preference. Imported by PaymentsModule (the
 * webhook saves the card) and LicensingModule (the auto-renew job charges
 * it). Depends only on the PayTR adapter, so neither import cycles.
 */
@Module({
  imports: [PrismaModule, PaytrAdapterModule],
  controllers: [BillingProfileController],
  providers: [TenantBillingProfileService],
  exports: [TenantBillingProfileService],
})
export class BillingProfileModule {}
