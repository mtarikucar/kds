# PayTR Direkt API, stored cards and licence auto-renew

This change moves licence checkout from the PayTR iFrame to the PayTR **Direkt
API**, so the buyer can store a card at PayTR and have the next renewal charged
automatically. The integration is switched by `PAYTR_INTEGRATION`:

| Value | Behaviour |
|---|---|
| `direct` (default, also when unset) | Our own `/pay/:sessionId` card page. Supports stored cards and auto-renew. |
| `iframe` | The old hosted iFrame. No stored cards; the auto-renew job finds no card and does nothing. **This is the rollback switch.** |

The PayTR store must have **Direkt API** enabled. Stored-card (CAPI) and
recurring payments (`recurring_payment=1`, `non_3d=1`) also need PayTR to
enable them for the store.

## Card data never reaches us

Card number, expiry, CVV and holder name are typed into the `/pay` page and
sent **from the browser straight to PayTR** in a normal HTML form POST, which
is a top-level navigation. Our API receives only the store-card choice
(`{ storeCard: boolean }`). Nothing card-related is logged. On the server the
PayTR notification is logged by **field names only**. The stored-card tokens
(`utoken`, `ctoken`) are kept encrypted (`encryptString`, contexts
`paytr:utoken` / `paytr:ctoken`).

## Payment flow (first purchase or renewal paid by hand)

1. Checkout (`CheckoutIntentService`) creates an intent with an alphanumeric
   ref: `CK` + 32 hex characters. PayTR's `merchant_oid` allows letters and
   digits only. Legacy `CK-…` refs are still dispatched.
2. `PaytrAdapter.getIframeToken` creates a `PaytrPaymentSession` (24 h TTL) and
   returns `paymentLink = ${FRONTEND_URL}/pay/<sessionId>`. The SPA navigates
   there exactly as it used to navigate to the iFrame link.
3. The page calls `GET /api/v1/payments/paytr/sessions/:id`, which is public
   and throttled. It returns the summary, the basket, the store-card offer and
   the hidden fields signed for the caller's IP (`paytr_token`). Responses:
   404 for an unknown session, 409 if completed or failed, 410 if expired.
4. On submit, the page calls `POST …/sessions/:id/submit { storeCard }`. That
   records the choice and the IP and returns freshly signed fields. When the
   buyer opted in it adds `store_card=1` and, if the tenant already has one,
   its existing `utoken`. The page then builds a hidden `<form>` with the
   signed fields plus `cc_owner`, `card_number`, `expiry_month`, `expiry_year`
   and `cvv`, and submits it to `https://www.paytr.com/odeme`. 3D Secure runs
   at PayTR.
5. PayTR redirects the buyer, by POST, to
   `${PAYTR_RETURN_BASE_URL || FRONTEND_URL}/api/v1/payments/paytr/return/:id/ok|fail`.
   The backend answers with a 303 to the session's ok/fail URL. This is needed
   because the static SPA host would answer a POST with 405.
6. PayTR's server notification (`POST /api/webhooks/paytr`) settles the
   intent as before. If it carries a `utoken` and the session offered card
   storage, `TenantBillingProfileService.saveCardFromNotification` lists the
   cards via CAPI and stores the new card's `ctoken` and display data on
   `TenantBillingProfile`. Auto-renew is turned on unless the buyer unticked
   the box. A previously stored card is deleted at PayTR.

**Test-mode guard:** a notification with `test_mode=1` arriving while the
deployment is live (`PAYTR_TEST_MODE=0`) is acknowledged with `OK` but never
settles anything.

The store-card checkbox is offered only for tenant licence checkouts, never
for QR-menu guest self-pay. Its text quotes the renewal amount, and it is
ticked by default.

## Auto-renew job

`RenewalAutoChargeService` runs every day at 07:00 Europe/Istanbul under the
advisory lock `renewal-auto-charge`. It handles every open renewal cycle whose
anniversary is within 1 day and whose grace period has not ended, for tenants
with `autoRenew=true` and a stored card.

- It creates the intent with `createAutoRenewIntent` (`consentSource =
  auto_renew_stored`) and charges the stored card (`recurring_payment=1`,
  `non_3d=1`; no `sync_mode` — the store lacks that permission and the
  recurring answer is synchronous JSON anyway).
- It makes up to **4 attempts**, at least 20 h apart, inside the 7-day grace.
  Each failure emails the tenant admins and `BILLING_ALERT_EMAIL`.
- A network error or an unreadable answer is recorded as `unknown`, and the
  intent stays pending. Before any new attempt, pending auto-charge intents
  older than 2 h are checked with PayTR inquiry. This prevents a double charge.
- A success settles through the normal checkout settlement. The receipt email
  goes out once (`autoChargeReceiptSentAt`), including when the success
  arrives later by notification.

## Tenant panel

Lisans & Erişim → **Abonelik ve ödeme / Otomatik yenileme** (ADMIN only):

- `GET /api/v1/billing/auto-renew` returns the state, the card (last 4, bank,
  expiry) and the next charge.
- `PATCH /api/v1/billing/auto-renew { autoRenew }` changes the switch. Turning
  it on without a card returns `NO_STORED_CARD`.
- `DELETE /api/v1/billing/card` deletes the card at PayTR (best effort),
  clears it and turns auto-renew off.
- "Kartı değiştir" opens the open renewal's payment page. Paying there with the
  box ticked replaces the stored card.

Renewal reminder emails mention the automatic charge and the card's last four
digits when auto-renew is on.

## Configuration

| Variable | Default | Notes |
|---|---|---|
| `PAYTR_INTEGRATION` | `direct` | `iframe` to roll back. |
| `PAYTR_TEST_MODE` | test | Must be `0`/`false` in production. |
| `PAYTR_RETURN_BASE_URL` | `FRONTEND_URL` | Base for the return redirector. |
| `BILLING_ALERT_EMAIL` | `contact@hummytummy.com` | Copy of auto-renew failure emails. |
| `PAYTR_FAKE_RECURRING_STATUS` | – | Fake adapter only: forces the recurring charge result. |

## Legal

Mesafeli Satış Sözleşmesi v3.1 (migration
`20261215130000_publish_distance_sales_v3_1`) adds §4.3 "Kart Saklama ve
Otomatik Yenileme". The Terms of Service page carries the same clause.

## Migrations

- `20261215120000_paytr_direct_autorenew` adds `paytr_payment_sessions`,
  `tenant_billing_profiles`, the auto-charge columns on `renewal_cycles` and
  `checkout_intents.consentSource`. It is idempotent.
- `20261215130000_publish_distance_sales_v3_1` publishes the new contract
  version.
