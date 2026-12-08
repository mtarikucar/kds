import { Injectable, Logger } from "@nestjs/common";
import { Interval } from "@nestjs/schedule";
import { PrismaService } from "../../../prisma/prisma.service";
import { withAdvisoryLock } from "../../../common/scheduling/advisory-lock";
import { DeliveryAuthService } from "../services/delivery-auth.service";

@Injectable()
export class TokenRefreshScheduler {
  private readonly logger = new Logger(TokenRefreshScheduler.name);

  constructor(
    private prisma: PrismaService,
    private authService: DeliveryAuthService,
  ) {}

  @Interval(300_000)
  async refreshTokens() {
    try {
      await withAdvisoryLock(
        this.prisma,
        "token-refresh",
        async () => {
          const count = await this.authService.refreshExpiringTokens();
          if (count > 0) {
            this.logger.log(`Refreshed ${count} expiring tokens`);
          }
        },
        this.logger,
      );
    } catch (error: any) {
      this.logger.error(`Token refresh scheduler error: ${error.message}`);
    }
  }
}
