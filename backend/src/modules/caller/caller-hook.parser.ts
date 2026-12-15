import { createHash } from "node:crypto";
import {
  CallerEventKind,
  NormalisedCallerEvent,
} from "./caller-provider.interface";
import { normalizePhoneToE164 } from "../../common/dto/normalize-phone";

/**
 * Forgiving parser for the URL-token webhook. Cloud PBXs (Netgsm,
 * Verimor, Alo-Tech, 3CX, Yeastar…) can all "call a URL when the phone
 * rings", but each names its fields differently and few sign the request.
 * So instead of one strict schema we read the usual field names from the
 * query string and the body (JSON or form) and ignore the rest.
 */
const NUMBER_KEYS = [
  "caller",
  "caller_num",
  "callernum",
  "caller_number",
  "caller_id",
  "callerid",
  "callerId",
  "caller_id_number",
  "arayan",
  "arayan_no",
  "arayanno",
  "from",
  "cli",
  "ani",
  "number",
  "phone",
  "msisdn",
];
const CALL_ID_KEYS = [
  "uniqueid",
  "unique_id",
  "uuid",
  "call_id",
  "callId",
  "callid",
  "linkedid",
  "id",
];
const KIND_KEYS = [
  "event",
  "event_type",
  "eventType",
  "status",
  "kind",
  "type",
  "state",
];

function pick(
  src: Record<string, unknown>,
  keys: string[],
): string | undefined {
  for (const k of keys) {
    const v = src[k];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
  }
  return undefined;
}

export function coerceLooseKind(raw: string | undefined): CallerEventKind {
  const v = (raw ?? "").toLowerCase();
  if (!v) return "incoming";
  if (/(miss|noanswer|no_answer|cevapsiz|cevapsız|abandon)/.test(v))
    return "missed";
  if (/(hang|end|bitti|complete|finish|kapandi|kapandı)/.test(v))
    return "ended";
  if (/(answer|cevap|connect|bridge|up$)/.test(v)) return "answered";
  return "incoming";
}

/**
 * Returns null when no caller number can be found (nothing to show).
 * The call id falls back to a hash of number + minute so a PBX that sends
 * the same ring twice (or rings several extensions) is deduped by the
 * existing unique index instead of popping twice.
 */
export function parseLooseCallerPayload(
  providerId: string,
  query: Record<string, unknown> | undefined,
  body: unknown,
  now: Date = new Date(),
): NormalisedCallerEvent | null {
  const src: Record<string, unknown> = {
    ...(query ?? {}),
    ...(body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {}),
  };
  const rawNumber = pick(src, NUMBER_KEYS);
  if (!rawNumber) return null;
  const digits = rawNumber.replace(/[^\d+]/g, "");
  if (digits.replace(/\D/g, "").length < 6) return null;
  const e164 = normalizePhoneToE164(digits);
  const kind = coerceLooseKind(pick(src, KIND_KEYS));
  const minute = Math.floor(now.getTime() / 60_000);
  const callId =
    pick(src, CALL_ID_KEYS) ??
    createHash("sha256").update(`${e164}|${minute}`).digest("hex").slice(0, 24);
  return {
    providerId,
    callId,
    kind,
    e164,
    occurredAt: now.toISOString(),
  };
}
