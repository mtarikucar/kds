import { Module } from "@nestjs/common";
import { CustomersService } from "./customers.service";
import { CustomersController } from "./customers.controller";
import { CustomerPublicController } from "./customer-public.controller";
import { LoyaltyService } from "./loyalty.service";
import { LoyaltySettingsController } from "./loyalty-settings.controller";
import { BirthdayBonusService } from "./birthday-bonus.service";
import { CustomerSessionService } from "./customer-session.service";
import { PhoneVerificationService } from "./phone-verification.service";
import { ReferralService } from "./referral.service";
import { SmsService } from "./sms.service";
import { CustomerAccountService } from "./account/customer-account.service";
import { CustomerAccountController } from "./account/customer-account.controller";

@Module({
  controllers: [
    CustomersController,
    CustomerPublicController,
    CustomerAccountController,
    LoyaltySettingsController,
  ],
  providers: [
    CustomersService,
    LoyaltyService,
    BirthdayBonusService,
    CustomerSessionService,
    PhoneVerificationService,
    ReferralService,
    SmsService,
    CustomerAccountService,
  ],
  exports: [
    CustomersService,
    LoyaltyService,
    CustomerSessionService,
    PhoneVerificationService,
    ReferralService,
    SmsService,
    CustomerAccountService,
  ],
})
export class CustomersModule {}
