import { createSign } from "node:crypto";
import { connect } from "node:http2";
import { JWT } from "google-auth-library";

export interface PushMessage {
  title: string;
  body: string;
  /** Page of the app to open when the notification is tapped. */
  path: string;
  /** Android notification channel, and the iOS group. */
  channel: string;
}

/** `gone`: the app was removed from that phone, so forget the token. */
export type PushOutcome = "sent" | "gone" | "failed";

export interface PushSender {
  send(
    batch: { token: string; message: PushMessage }[],
  ): Promise<{ outcome: PushOutcome; reason?: string }[]>;
}

const SEND_TIMEOUT_MS = 10_000;
/** A waiter call that arrives an hour late only confuses. */
const KEEP_TRYING_SECONDS = 15 * 60;
/** Apple refuses a token older than an hour and one renewed too often. */
const APNS_TOKEN_LIFE_MS = 45 * 60 * 1000;

/** Keys are multi-line; in the server's env file they travel as base64. */
export function decodeSecret(value: string): string {
  const text = value.trim();
  if (text.startsWith("{") || text.startsWith("-----")) {
    return text.replace(/\\n/g, "\n");
  }
  return Buffer.from(text, "base64").toString("utf8");
}

/** Apple Push Notification service, straight over HTTP/2. */
export class ApnsSender implements PushSender {
  private cached?: { value: string; madeAt: number };

  constructor(
    private readonly opts: {
      key: string;
      keyId: string;
      teamId: string;
      topic: string;
      host: string;
    },
  ) {}

  private bearer(now = Date.now()): string {
    if (this.cached && now - this.cached.madeAt < APNS_TOKEN_LIFE_MS) {
      return this.cached.value;
    }
    const part = (o: object) =>
      Buffer.from(JSON.stringify(o)).toString("base64url");
    const unsigned = `${part({ alg: "ES256", kid: this.opts.keyId })}.${part({
      iss: this.opts.teamId,
      iat: Math.floor(now / 1000),
    })}`;
    const signature = createSign("SHA256")
      .update(unsigned)
      .sign({ key: this.opts.key, dsaEncoding: "ieee-p1363" })
      .toString("base64url");
    this.cached = { value: `${unsigned}.${signature}`, madeAt: now };
    return this.cached.value;
  }

  async send(batch: { token: string; message: PushMessage }[]) {
    const bearer = this.bearer();
    const session = connect(this.opts.host);
    // Without a listener a refused connection would take the process down;
    // each request below reports the same failure on its own.
    session.on("error", () => undefined);
    try {
      return await Promise.all(
        batch.map(({ token, message }) =>
          this.sendOne(session, bearer, token, message),
        ),
      );
    } finally {
      session.close();
    }
  }

  private sendOne(
    session: ReturnType<typeof connect>,
    bearer: string,
    token: string,
    message: PushMessage,
  ): Promise<{ outcome: PushOutcome; reason?: string }> {
    return new Promise((resolve) => {
      const request = session.request({
        ":method": "POST",
        ":path": `/3/device/${token}`,
        authorization: `bearer ${bearer}`,
        "apns-topic": this.opts.topic,
        "apns-push-type": "alert",
        "apns-priority": "10",
        "apns-expiration": String(
          Math.floor(Date.now() / 1000) + KEEP_TRYING_SECONDS,
        ),
      });
      let status = 0;
      let answer = "";
      request.setEncoding("utf8");
      request.setTimeout(SEND_TIMEOUT_MS, () => {
        request.close();
        resolve({ outcome: "failed", reason: "timeout" });
      });
      request.on("response", (h) => (status = Number(h[":status"])));
      request.on("data", (chunk: string) => (answer += chunk));
      request.on("error", (e) =>
        resolve({ outcome: "failed", reason: e.message }),
      );
      request.on("close", () => {
        if (status === 200) return resolve({ outcome: "sent" });
        const gone =
          status === 410 ||
          (status === 400 && answer.includes("BadDeviceToken"));
        resolve({
          outcome: gone ? "gone" : "failed",
          reason: `${status} ${answer}`.trim(),
        });
      });
      request.end(
        JSON.stringify({
          aps: {
            alert: { title: message.title, body: message.body },
            sound: "default",
            "thread-id": message.channel,
          },
          path: message.path,
        }),
      );
    });
  }
}

/** Firebase Cloud Messaging (HTTP v1) for Android. */
export class FcmSender implements PushSender {
  private readonly auth: JWT;
  private readonly url: string;

  constructor(account: {
    project_id: string;
    client_email: string;
    private_key: string;
  }) {
    this.auth = new JWT({
      email: account.client_email,
      key: account.private_key,
      scopes: ["https://www.googleapis.com/auth/firebase.messaging"],
    });
    this.url = `https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`;
  }

  async send(batch: { token: string; message: PushMessage }[]) {
    const { token: access } = await this.auth.getAccessToken();
    return Promise.all(
      batch.map(async ({ token, message }) => {
        try {
          const res = await fetch(this.url, {
            method: "POST",
            headers: {
              authorization: `Bearer ${access}`,
              "content-type": "application/json",
            },
            body: JSON.stringify({
              message: {
                token,
                notification: { title: message.title, body: message.body },
                data: { path: message.path },
                android: {
                  priority: "HIGH",
                  ttl: `${KEEP_TRYING_SECONDS}s`,
                  notification: {
                    channel_id: message.channel,
                    sound: "default",
                  },
                },
              },
            }),
            signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
          });
          if (res.ok) return { outcome: "sent" as const };
          return {
            outcome:
              res.status === 404 ? ("gone" as const) : ("failed" as const),
            reason: `${res.status} ${(await res.text()).slice(0, 200)}`,
          };
        } catch (e) {
          return { outcome: "failed" as const, reason: (e as Error).message };
        }
      }),
    );
  }
}
