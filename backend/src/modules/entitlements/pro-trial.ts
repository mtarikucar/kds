import {
  ALACARTE_CATALOG_BY_CODE,
  PRO_ADDON_CODE,
  STANDARD_ADDON_CODE,
} from "../marketplace/alacarte-catalog.const";
import { LICENSE_PRODUCT_CODE } from "./entitlement-keys.const";
import type { EntitlementGrant } from "./entitlement.types";

/**
 * 14-day Pro trial for every new restaurant (18 Dec three-package model).
 *
 * The trial is a set of time-boxed entitlement rows under one source, not a
 * free TenantAddOn: an add-on row would start an anniversary, a renewal
 * cycle and an auto-charge schedule, which a trial must never touch. When
 * `validUntil` passes, the engine stops folding the rows in and the 5-minute
 * sweep deletes them; nothing re-creates them, so the trial is once only.
 *
 * Granted: every feature/integration of the three paid packages (licence =
 * Başlangıç, plan_standard, plan_pro) — `feature.coreAccess` included, which
 * is what lets a trial tenant use the panel at all — EXCEPT
 * - `feature.license`: the licence is what a paying business holds; a trial
 *   tenant still sees "Lisans al" and the store still sells it.
 * - `feature.prioritySupport`: a support promise, not something to try.
 * - `integration.fiscal`: e-Fatura issues legally binding documents; an
 *   invoice flow that switches off on day 15 is worse than none.
 */
export const PRO_TRIAL_DAYS = 14;
export const PRO_TRIAL_SOURCE = "trial:pro";

const EXCLUDED = new Set([
  "feature.license",
  "feature.prioritySupport",
  "integration.fiscal",
]);

export function proTrialEndsAt(from: Date): Date {
  return new Date(from.getTime() + PRO_TRIAL_DAYS * 24 * 3600 * 1000);
}

export function proTrialGrants(
  now: Date,
): Array<Omit<EntitlementGrant, "tenantId" | "source">> {
  const validUntil = proTrialEndsAt(now);
  const merged = new Map<string, boolean | string[]>();
  for (const code of [
    LICENSE_PRODUCT_CODE,
    STANDARD_ADDON_CODE,
    PRO_ADDON_CODE,
  ]) {
    const product = ALACARTE_CATALOG_BY_CODE.get(code);
    if (!product) continue;
    for (const [key, raw] of Object.entries(product.grants)) {
      if (EXCLUDED.has(key)) continue;
      if (key.startsWith("feature.") && raw === true) {
        merged.set(key, true);
      } else if (key.startsWith("integration.") && Array.isArray(raw)) {
        const prev = (merged.get(key) as string[] | undefined) ?? [];
        merged.set(key, Array.from(new Set([...prev, ...raw])));
      }
    }
  }
  return Array.from(merged, ([key, value]) => ({
    scope: "tenant" as const,
    branchId: null,
    key,
    value,
    validUntil,
  }));
}
