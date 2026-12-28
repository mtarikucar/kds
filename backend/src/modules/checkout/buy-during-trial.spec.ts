import { AddonPurchasabilityService } from "./addon-purchasability.service";
import { EntitlementService } from "../entitlements/entitlement.service";
import { PRO_TRIAL_SOURCE, proTrialGrants } from "../entitlements/pro-trial";
import {
  ALACARTE_CATALOG_BY_CODE,
  PRO_ADDON_CODE,
  STANDARD_ADDON_CODE,
} from "../marketplace/alacarte-catalog.const";
import { LICENSE_PRODUCT_CODE } from "../entitlements/entitlement-keys.const";
import { mockPrismaClient } from "../../common/test/prisma-mock.service";

/**
 * A restaurant on its 14-day Pro trial must be able to BUY every package.
 *
 * The trial grants everything plan_pro grants, so the "already covered" rule
 * refused Pro (with or without KURUCU) until the trial ran out. Uses the real
 * entitlement service, trial grants and catalog: with hand-written fixtures
 * the two sides never meet and the bug stays invisible.
 */
describe("buying a package during the Pro trial", () => {
  const TENANT = "t-1";
  const PACKAGES: Record<string, string[]> = {
    Başlangıç: [LICENSE_PRODUCT_CODE],
    Standart: [LICENSE_PRODUCT_CODE, STANDARD_ADDON_CODE],
    Pro: [LICENSE_PRODUCT_CODE, STANDARD_ADDON_CODE, PRO_ADDON_CODE],
  };

  const trialRows = () =>
    proTrialGrants(new Date()).map((g) => ({
      ...g,
      tenantId: TENANT,
      source: PRO_TRIAL_SOURCE,
    }));
  /** What the projector writes once these products are paid for. */
  const paidRows = (codes: string[]) =>
    codes.flatMap((code) =>
      Object.entries(ALACARTE_CATALOG_BY_CODE.get(code)!.grants).map(
        ([key, value]) => ({
          tenantId: TENANT,
          branchId: null,
          scope: "tenant",
          key,
          value,
          source: `addon:${code}`,
          validUntil: null,
        }),
      ),
    );

  function setup(rows: unknown[], ownedCodes: string[] = []) {
    const prisma = mockPrismaClient();
    (prisma.tenant.findUnique as any).mockResolvedValue({ id: TENANT });
    (prisma.featureEntitlement.findMany as any).mockResolvedValue(rows);
    (prisma.tenantAddOn.findFirst as any).mockImplementation(
      async ({ where }: any) =>
        ownedCodes.includes(where.addOnId) ? { id: "row", quantity: 1 } : null,
    );
    (prisma.tenantAddOn.findMany as any).mockResolvedValue(
      ownedCodes.map((code) => ({ addOn: { code } })),
    );
    const catalog = {
      findByCodeOrThrow: async (code: string) => ({
        id: code,
        status: "published",
        maxQuantity: null,
        ...ALACARTE_CATALOG_BY_CODE.get(code),
      }),
    };
    const entitlements = new EntitlementService(prisma as any);
    const svc = new AddonPurchasabilityService(
      prisma as any,
      catalog as any,
      entitlements,
    );
    const buy = async (codes: string[], couponCode?: string) => {
      for (const addOnCode of codes) {
        await svc.assertPurchasable(
          TENANT,
          { addOnCode, quantity: 1 },
          { cartCodes: new Set(codes), couponCode },
        );
      }
    };
    return { buy, entitlements };
  }

  it.each(Object.entries(PACKAGES))("sells %s", async (_name, codes) => {
    await expect(setup(trialRows()).buy(codes)).resolves.toBeUndefined();
  });

  it("sells Pro with the founder code", async () => {
    await expect(
      setup(trialRows()).buy(PACKAGES.Pro, "KURUCU"),
    ).resolves.toBeUndefined();
  });

  it("keeps the trial's features on while leaving them out of the sale check", async () => {
    const { entitlements } = setup(trialRows());
    const plain = await entitlements.getForTenant(TENANT);
    const held = await entitlements.getForTenant(TENANT, null, {
      excludeTrial: true,
    });
    expect(plain.features["feature.inventoryTracking"]).toBe(true);
    expect(held.features["feature.inventoryTracking"]).toBeUndefined();
    // The two reads must not share a cache entry.
    const again = await entitlements.getForTenant(TENANT);
    expect(again.features["feature.inventoryTracking"]).toBe(true);
  });

  it.each(PACKAGES.Pro)(
    "still refuses a second %s once Pro is paid for, trial running or not",
    async (code) => {
      const paid = paidRows(PACKAGES.Pro);
      for (const rows of [paid, [...trialRows(), ...paid]]) {
        await expect(
          setup(rows, PACKAGES.Pro).buy([code]),
        ).rejects.toMatchObject({
          response: {
            code: expect.stringMatching(/^ADDON_ALREADY_(OWNED|GRANTED)$/),
          },
        });
      }
    },
  );
});
