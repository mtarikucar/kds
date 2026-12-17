import { createParamDecorator, ExecutionContext } from "@nestjs/common";
import {
  ACTION_REASON_HEADER,
  APPROVAL_PIN_HEADER,
  REASON_MAX_LENGTH,
} from "./order-controls.constants";

export interface ControlInput {
  /** Manager approval PIN typed on the device (digits only). */
  approverPin?: string;
  /** Free-text reason; required for cancel / void / comp. */
  reason?: string;
}

function header(req: any, name: string): string | undefined {
  const v = req?.headers?.[name];
  if (Array.isArray(v)) return v[0];
  return typeof v === "string" ? v : undefined;
}

/**
 * Reads the approval PIN and action reason from request headers. Headers
 * (not body fields) so every existing endpoint — PATCH /orders/:id, the KDS
 * cancel, DELETE item — gains the control without a DTO change; the POS
 * retries the same request with the headers once the operator fills in the
 * dialog.
 */
export function readControlInput(req: any): ControlInput {
  const rawPin = header(req, APPROVAL_PIN_HEADER);
  const rawReason = header(req, ACTION_REASON_HEADER);
  let reason: string | undefined;
  if (rawReason) {
    try {
      reason = decodeURIComponent(rawReason);
    } catch {
      reason = rawReason;
    }
    reason = reason.trim().slice(0, REASON_MAX_LENGTH) || undefined;
  }
  const pin =
    rawPin && /^\d{4,8}$/.test(rawPin.trim()) ? rawPin.trim() : undefined;
  return { approverPin: pin, reason };
}

export const ControlContext = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): ControlInput =>
    readControlInput(ctx.switchToHttp().getRequest()),
);
