/**
 * HotelRunner POS-integration API (Custom Apps → POS Integrations).
 * Docs: https://developers.hotelrunner.com/custom-apps/pos-integrations
 *
 * Every call authenticates with `token` + `hr_id` query parameters issued on
 * the integration's setup page. Responses are `{ status: "success", data }`.
 */

export interface HotelRunnerCreds {
  baseUrl: string;
  token: string;
  hrId: string;
}

export interface InHouseGuest {
  roomId: number | string;
  roomNumber: string;
  reservationRef: string;
  guestName: string;
}

export interface HotelRunnerCode {
  id: string; // api_code, e.g. "HR:37"
  name: string;
  type?: string; // expense | payment
  typeCode?: string;
}

export interface HotelRunnerPost {
  post_type: "expense" | "payment" | "refund" | "discount";
  department_id: string | null;
  revenue_account_id: string | null;
  product_id: string | null;
  product_name?: string;
  quantity: number;
  unit?: string;
  amount: number;
  currency?: string | null;
  exchange_rate?: string | null;
}

export interface HotelRunnerPosting {
  transaction_id: string;
  invoice_number: string;
  pos_id: string;
  reservation_id_customer_id: string;
  note?: string;
  posts: HotelRunnerPost[];
}

export class HotelRunnerError extends Error {}

export const HOTELRUNNER_DEFAULT_BASE_URL = "https://app.hotelrunner.com";

type Fetch = typeof fetch;

export class HotelRunnerClient {
  constructor(
    private readonly creds: HotelRunnerCreds,
    private readonly fetchImpl: Fetch = fetch,
  ) {}

  private url(path: string) {
    const q = new URLSearchParams({
      token: this.creds.token,
      hr_id: this.creds.hrId,
    });
    return `${this.creds.baseUrl.replace(/\/+$/, "")}/api/v1/apps/${path}?${q}`;
  }

  /**
   * HotelRunner echoes the API token back in some errors ("Invalid API key
   * (<token>) specified."). These messages reach the till, where waiters
   * read them, so never let the token through.
   */
  private redact(message: string): string {
    const token = this.creds.token;
    return token ? message.split(token).join("***") : message;
  }

  private async request<T>(
    method: "GET" | "POST",
    path: string,
    body?: unknown,
  ): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchImpl(this.url(path), {
        method,
        headers: body
          ? { "Content-Type": "application/json", Accept: "application/json" }
          : { Accept: "application/json" },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15_000),
      });
    } catch (e: any) {
      throw new HotelRunnerError(
        `HotelRunner unreachable: ${this.redact(e?.message ?? String(e))}`,
      );
    }
    const json: any = await res.json().catch(() => null);
    if (!res.ok || !json || json.status !== "success") {
      const msg =
        json?.message ??
        json?.error ??
        (Array.isArray(json?.errors) ? json.errors.join(", ") : json?.errors) ??
        `HTTP ${res.status}`;
      throw new HotelRunnerError(`HotelRunner: ${this.redact(String(msg))}`);
    }
    return json as T;
  }

  async inHouse(): Promise<InHouseGuest[]> {
    const r = await this.request<{ data?: any[] }>(
      "GET",
      "line_items/in_house",
    );
    return (r.data ?? [])
      .filter((g) => g?.reservation_id_customer_id)
      .map((g) => ({
        roomId: g.room_id,
        roomNumber: String(g.room_identifier ?? ""),
        reservationRef: String(g.reservation_id_customer_id),
        guestName: String(g.customer_name ?? ""),
      }));
  }

  async departments(): Promise<HotelRunnerCode[]> {
    const r = await this.request<{ data?: any[] }>("GET", "sales_departments");
    return (r.data ?? []).map((d) => ({
      id: String(d.api_code ?? `HR:${d.id}`),
      name: String(d.name ?? ""),
      type: d.type,
      typeCode: d.type_code,
    }));
  }

  async revenueAccounts(): Promise<HotelRunnerCode[]> {
    const r = await this.request<{ data?: any[] }>("GET", "revenue_accounts");
    return (r.data ?? []).map((d) => ({
      id: String(d.api_code ?? `HR:${d.id}`),
      name: String(d.name ?? ""),
      type: d.type,
      typeCode: d.type_code,
    }));
  }

  async post(posting: HotelRunnerPosting): Promise<void> {
    await this.request("POST", "pos/postings", posting);
  }

  async cancel(posId: string, transactionId: string): Promise<void> {
    await this.request("POST", "pos/postings/cancel", {
      pos_id: posId,
      transaction_id: transactionId,
    });
  }
}
