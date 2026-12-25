/** What a person can switch off on their own phone. */
export const PUSH_KINDS = [
  "order",
  "kitchen",
  "call",
  "delivery",
  "notice",
] as const;
export type PushKind = (typeof PUSH_KINDS)[number];
