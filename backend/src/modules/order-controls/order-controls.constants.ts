/**
 * Money-reducing order actions that need a reason, a permission, or both.
 * ADMIN and MANAGER hold every permission implicitly; other roles need the
 * key on User.permissions or a manager's approval PIN on the request.
 */
export enum OrderPermission {
  ORDER_DISCOUNT = "ORDER_DISCOUNT",
  ORDER_CANCEL = "ORDER_CANCEL",
  ITEM_VOID = "ITEM_VOID",
  ITEM_COMP = "ITEM_COMP",
}

export const ALL_ORDER_PERMISSIONS: readonly string[] =
  Object.values(OrderPermission);

export enum OrderAuditType {
  DISCOUNT = "DISCOUNT",
  CANCEL = "CANCEL",
  ITEM_VOID = "ITEM_VOID",
  COMP = "COMP",
  ORDER_DELETE = "ORDER_DELETE",
  /** A taken payment was given back ("Ödemeyi geri al"). */
  REFUND = "REFUND",
}

/** Request headers the POS sends when the server asks for them. */
export const APPROVAL_PIN_HEADER = "x-approval-pin";
export const ACTION_REASON_HEADER = "x-action-reason";

/** Error code the frontend keys its reason / PIN dialog on. */
export const CONTROL_REQUIRED_CODE = "ORDER_CONTROL_REQUIRED";

export const REASON_MAX_LENGTH = 300;
