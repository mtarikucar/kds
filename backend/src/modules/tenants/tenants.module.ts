import { SetupReminderService } from "./setup-reminder/setup-reminder.service";
import { TrialReminderService } from "./trial-reminder/trial-reminder.service";
import { Module } from "@nestjs/common";
import { SetupProgressController } from "./setup-progress/setup-progress.controller";
import { SetupProgressService } from "./setup-progress/setup-progress.service";
import { TenantsService } from "./tenants.service";
import { TenantsController } from "./tenants.controller";
import { PrismaModule } from "../../prisma/prisma.module";
import { EntitlementsModule } from "../entitlements/entitlements.module";

@Module({
  imports: [PrismaModule, EntitlementsModule],
  controllers: [TenantsController, SetupProgressController],
  providers: [
    TenantsService,
    SetupReminderService,
    TrialReminderService,
    SetupProgressService,
  ],
  exports: [TenantsService, SetupProgressService],
})
export class TenantsModule {}
