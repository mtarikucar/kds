import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { Test, TestingModule } from "@nestjs/testing";
import { ThrottlerException, ThrottlerModule } from "@nestjs/throttler";
import * as appleSignin from "apple-signin-auth";
import { THROTTLER_PROFILES } from "../../common/config/throttler.config";
import { EmailService } from "../../common/services/email.service";
import {
  mockPrismaClient,
  MockPrismaClient,
} from "../../common/test/prisma-mock.service";
import { PrismaService } from "../../prisma/prisma.service";
import { NotificationsService } from "../notifications/notifications.service";
import { AuthService } from "./auth.service";

jest.mock("apple-signin-auth");

/**
 * A first sign-in with Google or Apple creates a restaurant, so one address
 * gets three of those an hour. Whoever already has an account is not held up.
 */
describe("AuthService: new restaurants through Google and Apple", () => {
  const HOME = "203.0.113.7";
  let app: TestingModule;
  let prisma: MockPrismaClient;
  let svc: AuthService;
  let create: jest.SpyInstance;

  // Put together the way the app does it: the counter is optional, so a
  // missing one would go unnoticed and nothing would be limited.
  beforeEach(async () => {
    prisma = mockPrismaClient();
    prisma.user.findUnique.mockResolvedValue(null);
    app = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot(THROTTLER_PROFILES)],
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prisma },
        { provide: JwtService, useValue: {} },
        { provide: ConfigService, useValue: { get: () => undefined } },
        { provide: EmailService, useValue: {} },
        { provide: NotificationsService, useValue: {} },
      ],
    }).compile();
    svc = app.get(AuthService);
    create = jest
      .spyOn(svc as any, "createSocialAuthUser")
      .mockResolvedValue({ accessToken: "new" });
    jest
      .spyOn(svc as any, "generateTokens")
      .mockResolvedValue({ accessToken: "known" });
    jest.spyOn(svc as any, "assertTenantActive").mockResolvedValue(undefined);
  });
  afterEach(() => app.close());

  const google = (ip: string) => {
    (svc as any).googleClient = {
      verifyIdToken: async () => ({
        getPayload: () => ({
          sub: "g-1",
          email: "owner@example.com",
          email_verified: true,
        }),
      }),
    };
    return svc.googleAuth({ credential: "id-token" } as any, ip);
  };
  const apple = (ip: string) => {
    (appleSignin.verifyIdToken as jest.Mock).mockResolvedValue({
      sub: "a-1",
      email: "owner@example.com",
    });
    return svc.appleAuth({ identityToken: "id-token" } as any, ip);
  };

  it("lets one address create three an hour, whichever of the two it uses", async () => {
    await google(HOME);
    await apple(HOME);
    await google(HOME);
    await expect(google(HOME)).rejects.toBeInstanceOf(ThrottlerException);
    await expect(apple(HOME)).rejects.toBeInstanceOf(ThrottlerException);
    expect(create).toHaveBeenCalledTimes(3);
    await expect(google("198.51.100.4")).resolves.toMatchObject({
      accessToken: "new",
    });
  });

  it("does not count people who already have an account", async () => {
    for (let i = 0; i < 4; i++) await google(HOME).catch(() => undefined);
    prisma.user.findUnique.mockResolvedValue({
      id: "u-1",
      role: "ADMIN",
      status: "ACTIVE",
      tenantId: "t-1",
    } as any);
    for (let i = 0; i < 5; i++) {
      await expect(google(HOME)).resolves.toMatchObject({
        accessToken: "known",
      });
      await expect(apple(HOME)).resolves.toMatchObject({
        accessToken: "known",
      });
    }
  });
});
