import { SetupReminderService } from "./setup-reminder/setup-reminder.service";
import { TrialReminderService } from "./trial-reminder/trial-reminder.service";
import { Module } from "@nestjs/common";
import { CustomDomainController } from "./custom-domain/custom-domain.controller";
import { CustomDomainService } from "./custom-domain/custom-domain.service";
import { CloudflareSaasClient } from "./custom-domain/cloudflare-saas.client";
import { CloudflareRegistrarClient } from "./custom-domain/cloudflare-registrar.client";
import { DomainRegistrationService } from "./custom-domain/domain-registration.service";
import { SetupProgressController } from "./setup-progress/setup-progress.controller";
import { SetupProgressService } from "./setup-progress/setup-progress.service";
import { GrowthService } from "./growth/growth.service";
import { TenantsService } from "./tenants.service";
import { TenantsController } from "./tenants.controller";
import { PrismaModule } from "../../prisma/prisma.module";
import { EntitlementsModule } from "../entitlements/entitlements.module";

@Module({
  imports: [PrismaModule, EntitlementsModule],
  controllers: [
    TenantsController,
    SetupProgressController,
    CustomDomainController,
  ],
  providers: [
    TenantsService,
    SetupReminderService,
    TrialReminderService,
    SetupProgressService,
    GrowthService,
    CustomDomainService,
    CloudflareSaasClient,
    CloudflareRegistrarClient,
    DomainRegistrationService,
  ],
  exports: [TenantsService, SetupProgressService, CustomDomainService],
})
export class TenantsModule {}
