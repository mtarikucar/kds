import { MEAL_VOUCHER_LABELS } from "../../common/constants/order-status.enum";

/** The meal cards of a stored Z-report, with the names people know. */
export function mealCardRows(report: {
  mealCardBreakdown?: unknown;
}): Array<{ name: string; amount: number; count: number }> {
  if (!Array.isArray(report.mealCardBreakdown)) return [];
  return report.mealCardBreakdown.map((m: any) => ({
    name: MEAL_VOUCHER_LABELS[m.method] ?? String(m.method),
    amount: Number(m.amount),
    count: Number(m.count),
  }));
}
