import { Module, NestModule, MiddlewareConsumer } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { ScheduleModule } from "@nestjs/schedule";
import { ThrottlerModule } from "@nestjs/throttler";
import { THROTTLER_PROFILES } from "./common/config/throttler.config";
import { MachineThrottlerGuard } from "./common/guards/machine-throttler.guard";
import { APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { RequestContextInterceptor } from "./common/context/request-context.interceptor";
import { AppController } from "./app.controller";
import { AppService } from "./app.service";
import { PrismaModule } from "./prisma/prisma.module";
import { CommonModule } from "./common/common.module";
import { AuthModule } from "./modules/auth/auth.module";
import { TenantsModule } from "./modules/tenants/tenants.module";
import { UsersModule } from "./modules/users/users.module";
import { MenuModule } from "./modules/menu/menu.module";
import { TablesModule } from "./modules/tables/tables.module";
import { OrdersModule } from "./modules/orders/orders.module";
import { OrderControlsModule } from "./modules/order-controls/order-controls.module";
import { PrivacyModule } from "./modules/privacy/privacy.module";
import { McpModule } from "./modules/mcp/mcp.module";
import { MobilePushModule } from "./modules/mobile-push/mobile-push.module";
import { PriceRulesModule } from "./modules/price-rules/price-rules.module";
import { VirtualBrandsModule } from "./modules/virtual-brands/virtual-brands.module";
import { KdsModule } from "./modules/kds/kds.module";
import { StockModule } from "./modules/stock/stock.module";
import { ReportsModule } from "./modules/reports/reports.module";
import { SubscriptionsModule } from "./modules/subscriptions/subscriptions.module";
import { PaymentsModule } from "./modules/payments/payments.module";
import { UploadModule } from "./modules/upload/upload.module";
import { QrModule } from "./modules/qr/qr.module";
import { PosSettingsModule } from "./modules/pos-settings/pos-settings.module";
import { SettingsModule } from "./modules/settings/settings.module";
import { ContactModule } from "./modules/contact/contact.module";
import { NotificationsModule } from "./modules/notifications/notifications.module";
import { ZReportsModule } from "./modules/z-reports/z-reports.module";
import { CustomersModule } from "./modules/customers/customers.module";
import { ModifiersModule } from "./modules/modifiers/modifiers.module";
import { CustomerOrdersModule } from "./modules/customer-orders/customer-orders.module";
import { DesktopAppModule } from "./modules/desktop-app/desktop-app.module";
import { PublicStatsModule } from "./modules/public-stats/public-stats.module";
import { SuperAdminModule } from "./modules/superadmin/superadmin.module";
import { AnalyticsModule } from "./modules/analytics/analytics.module";
import { ReservationsModule } from "./modules/reservations/reservations.module";
import { DeliveryPlatformsModule } from "./modules/delivery-platforms/delivery-platforms.module";
import { DeliveriesModule } from "./modules/deliveries/deliveries.module";
import { PersonnelModule } from "./modules/personnel/personnel.module";
import { StockManagementModule } from "./modules/stock-management/stock-management.module";
import { ProvisioningModule } from "./modules/provisioning/provisioning.module";
import { AccountingModule } from "./modules/accounting/accounting.module";
import { SmsSettingsModule } from "./modules/sms-settings/sms-settings.module";
import { EntitlementsModule } from "./modules/entitlements/entitlements.module";
import { LicensingModule } from "./modules/licensing/licensing.module";
import { CreditsModule } from "./modules/credits/credits.module";
import { OutboxModule } from "./modules/outbox/outbox.module";
import { MarketplaceModule } from "./modules/marketplace/marketplace.module";
import { DeviceMeshModule } from "./modules/device-mesh/device-mesh.module";
import { TownMapsModule } from "./modules/town-maps/town-maps.module";
import { LocalBridgeModule } from "./modules/local-bridge/local-bridge.module";
import { KdsRoutingModule } from "./modules/kds-routing/kds-routing.module";
import { CatalogModule } from "./modules/catalog/catalog.module";
import { CheckoutModule } from "./modules/checkout/checkout.module";
import { CashDrawerModule } from "./modules/cash-drawer/cash-drawer.module";
import { ExpensesModule } from "./modules/expenses/expenses.module";
import { PaymentsCoreModule } from "./modules/payments-core/payments-core.module";
import { FiscalCoreModule } from "./modules/fiscal-core/fiscal-core.module";
import { SmsCoreModule } from "./modules/sms-core/sms-core.module";
import { PaymentTerminalModule } from "./modules/payment-terminal/payment-terminal.module";
import { CallerModule } from "./modules/caller/caller.module";
import { HotelPmsModule } from "./modules/hotel-pms/hotel-pms.module";
import { MerchantGatewayModule } from "./modules/merchant-gateway/merchant-gateway.module";
import { FulfillmentModule } from "./modules/fulfillment/fulfillment.module";
import { Print3dModule } from "./modules/print3d/print3d.module";
import { IntegrationGatewayModule } from "./modules/integration-gateway/integration-gateway.module";
import { HealthDashboardModule } from "./modules/health-dashboard/health-dashboard.module";
import { WebhooksOutboundModule } from "./modules/webhooks-outbound/webhooks-outbound.module";
import { PartnerModule } from "./modules/partner/partner.module";
import { KmsModule } from "./modules/kms/kms.module";
import { RequestLoggerMiddleware } from "./common/middleware/request-logger.middleware";
import { MetricsModule } from "./common/metrics/metrics.module";
import { validate } from "./config/env.validation";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ".env",
      // Typed env validation (NODE_ENV enum, PORT bounds, URL shapes).
      // Secret presence/strength stays with common/helpers/env-validation.ts,
      // which main.ts runs before Nest boots — see src/config/env.validation.ts
      // for the division of labor.
      validate,
    }),
    // Single root-level scheduler. Previously `ScheduleModule.forRoot()` was
    // called in z-reports, delivery-platforms, public-stats, and subscriptions
    // submodules. Nest tolerated it but every replica still runs every job;
    // leader-election / distributed locks live in the schedulers themselves.
    ScheduleModule.forRoot(),
    // Profiles live in common/config/throttler.config.ts so a spec pins the
    // `default` throttler's presence — without it, every route-level
    // @Throttle({default:{...}}) (OTP, pairing, public lookups…) is INERT.
    ThrottlerModule.forRoot(THROTTLER_PROFILES),
    PrismaModule,
    CommonModule,
    // Prometheus /api/metrics + the request-duration histogram fed by
    // RequestLoggerMiddleware. @Global, like CommonModule.
    MetricsModule,
    AuthModule,
    SubscriptionsModule,
    PaymentsModule,
    TenantsModule,
    UsersModule,
    MenuModule,
    TablesModule,
    OrdersModule,
    OrderControlsModule,
    PrivacyModule,
    PriceRulesModule,
    MobilePushModule,
    McpModule,
    VirtualBrandsModule,
    KdsModule,
    StockModule,
    ReportsModule,
    UploadModule,
    QrModule,
    PosSettingsModule,
    SettingsModule,
    ContactModule,
    NotificationsModule,
    ZReportsModule,
    CustomersModule,
    ModifiersModule,
    CustomerOrdersModule,
    DesktopAppModule,
    PublicStatsModule,
    SuperAdminModule,
    AnalyticsModule,
    ReservationsModule,
    DeliveryPlatformsModule,
    DeliveriesModule,
    PersonnelModule,
    StockManagementModule,
    // Composition root for the cross-context ports
    // (CoreProvisioningPort / ReferralDirectoryPort). The marketing bounded
    // context itself was extracted into the separate kds-marketing service
    // (Phase-5 split); this module now also exposes core's side of
    // CoreProvisioningPort over /api/internal/provisioning/* and binds the
    // referral port to an HTTP client when MARKETING_SERVICE_URL is set.
    ProvisioningModule,
    SmsSettingsModule,
    AccountingModule,
    // HummyTummy Phase 1: outbox must load before any feature module that
    // wants to append events at bootstrap. Marked @Global so feature modules
    // need not re-import it. Entitlements depends on Prisma only.
    OutboxModule,
    EntitlementsModule,
    LicensingModule,
    CreditsModule,
    // HummyTummy Phase 2: add-on marketplace.
    MarketplaceModule,
    // HummyTummy Phase 3: branches + device mesh + local bridge.
    LocalBridgeModule,
    DeviceMeshModule,
    TownMapsModule,
    // HummyTummy Phase 4: bridge Order events → KDS mesh commands.
    KdsRoutingModule,
    // HummyTummy Phase 5: hardware catalog + checkout (mixed cart).
    CatalogModule,
    CheckoutModule,
    CashDrawerModule,
    ExpensesModule,
    // HummyTummy Phase 6 & 7: payment + fiscal abstractions (vendor-neutral).
    // NOTE: the legacy `okc` module was retired here — its on-demand fiscal-print
    // path was unused (no frontend caller) and lacked persistence/idempotency/
    // double-fiscalization guards. FiscalCoreModule is the single fiscal rail.
    PaymentsCoreModule,
    FiscalCoreModule,
    // Task 11: SMS provider registry (NetGSM/Twilio self-register here),
    // mirroring PaymentsCoreModule/FiscalCoreModule above. @Global(), so
    // SmsService (customers module) resolves SmsProviderRegistry ambiently.
    SmsCoreModule,
    PaymentTerminalModule,
    // HummyTummy Phase 9: caller / phone-order ingest.
    CallerModule,
    // Oda hesabına yazma: restaurant bills posted to a hotel PMS folio.
    HotelPmsModule,
    MerchantGatewayModule,
    // HummyTummy Phase 10: shipments, warranty, installation.
    FulfillmentModule,
    // v3.7.0 — 3D baskı figür hizmeti: canlı teklif + kiracı iş okumaları.
    Print3dModule,
    // HummyTummy Phase 11: unified integration gateway.
    IntegrationGatewayModule,
    // HummyTummy Phase 12: branch health-score dashboard.
    HealthDashboardModule,
    // Outbound webhook delivery to tenant endpoints.
    WebhooksOutboundModule,
    // Partner Display API — third-party/remote-screen integration.
    PartnerModule,
    // KMS abstraction (env-derived today; AWS KMS stub for production).
    KmsModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      // Per-principal tracker (api-key / screen token) instead of per-IP so a
      // venue of partner screens behind one NAT IP doesn't share a bucket.
      useClass: MachineThrottlerGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: RequestContextInterceptor,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    // InputSanitizerMiddleware (HTML-escape every request string) and
    // SqlInjectionPreventionMiddleware (regex pattern theater; Prisma is
    // parameterized anyway) were removed — they corrupted legitimate input
    // (O'Brien → O&#x27;Brien, OAuth codes, Apple JWTs) and raised
    // false-positive 400s on every apostrophe.
    consumer.apply(RequestLoggerMiddleware).forRoutes("*");
  }
}
