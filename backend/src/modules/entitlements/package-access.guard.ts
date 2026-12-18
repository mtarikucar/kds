import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { IS_PUBLIC_KEY } from "../auth/decorators/public.decorator";
import { EntitlementService } from "./entitlement.service";
import { featureKey } from "./entitlement-keys.const";

/**
 * No free package (owner's decision, 18 Dec 2026): a restaurant uses the
 * panel during its 14-day trial or while it holds a paid package. After that
 * it can still LOG IN, READ its data, export it, close its account and BUY a
 * package — it cannot keep working (take orders, edit the menu…) for free.
 *
 * So the lock is on writes only. GET/HEAD/OPTIONS always pass, which keeps
 * the SPA shell, reports and KVKK export working, and a lapsed customer's
 * data is never hidden from them. Writes pass on the paths below, which are
 * exactly what buying a package and running the account needs.
 *
 * Access = `feature.coreAccess` (licence, trial, ops exemption) or
 * `feature.license` (a licence held since before this key existed).
 */
export const PACKAGE_ACCESS_WRITE_ALLOWLIST: readonly string[] = [
  "/api/auth",
  "/api/users",
  "/api/privacy",
  "/api/contact",
  "/api/legal",
  "/api/notifications",
  "/api/onboarding",
  "/api/subscriptions",
  "/api/v1/me",
  "/api/v1/catalog",
  "/api/v1/checkout",
  "/api/v1/billing",
  "/api/v1/payments",
  "/api/v1/marketplace",
  "/api/v1/hardware-orders",
  "/api/webhooks",
  "/api/v1/webhooks",
];

export const PACKAGE_REQUIRED_CODE = "PACKAGE_REQUIRED";

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function isAllowlistedWrite(path: string): boolean {
  const p = (path ?? "").split("?")[0];
  return PACKAGE_ACCESS_WRITE_ALLOWLIST.some(
    (prefix) => p === prefix || p.startsWith(`${prefix}/`),
  );
}

@Injectable()
export class PackageAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly entitlements: EntitlementService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== "http") return true;
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest();
    const tenantId: string | undefined = req.user?.tenantId;
    // Superadmin realm and API-less internals carry no tenant.
    if (!tenantId) return true;
    if (READ_METHODS.has(String(req.method ?? "GET").toUpperCase())) {
      return true;
    }
    if (isAllowlistedWrite(req.originalUrl ?? req.url ?? "")) return true;

    const set = await this.entitlements.getForTenant(tenantId, null);
    const features = set.features ?? {};
    if (
      features[featureKey("coreAccess")] === true ||
      features[featureKey("license")] === true
    ) {
      return true;
    }
    throw new HttpException(
      {
        statusCode: HttpStatus.PAYMENT_REQUIRED,
        code: PACKAGE_REQUIRED_CODE,
        message:
          "Deneme süreniz bitti. Devam etmek için Mağaza'dan bir paket seçin.",
      },
      HttpStatus.PAYMENT_REQUIRED,
    );
  }
}
