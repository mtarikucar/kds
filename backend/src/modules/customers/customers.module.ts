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
import { StampCardService } from "./stamp-card.service";
import { WheelService } from "./wheel.service";
import { CustomerAppService } from "./customer-app.service";
import { PushService } from "./push/push.service";
import { PushCampaignService } from "./push/push-campaign.service";
import {
  PushCampaignController,
  PushPublicController,
} from "./push/push.controller";
import {
  CustomerAppController,
  CustomerAppPublicController,
} from "./customer-app.controller";
import { WheelController, WheelPublicController } from "./wheel.controller";
import {
  StampCardController,
  StampCardPublicController,
} from "./stamp-card.controller";
import { CustomerAccountController } from "./account/customer-account.controller";

@Module({
  controllers: [
    CustomersController,
    CustomerPublicController,
    CustomerAccountController,
    LoyaltySettingsController,
    StampCardController,
    StampCardPublicController,
    WheelController,
    WheelPublicController,
    CustomerAppController,
    CustomerAppPublicController,
    PushCampaignController,
    PushPublicController,
  ],
  providers: [
    CustomersService,
    CustomerAppService,
    PushService,
    PushCampaignService,
    LoyaltyService,
    BirthdayBonusService,
    CustomerSessionService,
    PhoneVerificationService,
    ReferralService,
    SmsService,
    CustomerAccountService,
    StampCardService,
    WheelService,
  ],
  exports: [
    CustomersService,
    LoyaltyService,
    CustomerSessionService,
    PhoneVerificationService,
    ReferralService,
    SmsService,
    CustomerAccountService,
    StampCardService,
  ],
})
export class CustomersModule {}
