import { ConfigService } from "@nestjs/config";
import axios from "axios";
import sharp from "sharp";

const CF_API = "https://api.cloudflare.com/client/v4";
const DEFAULT_MODEL = "@cf/google/gemma-4-26b-a4b-it";
/** Gemma sees every picture at a fixed token budget, so more pixels than this
    only make the upload slower. */
const MAX_IMAGE_SIDE = 2000;
/** nginx gives an API call 180s; the backup must answer inside what is left. */
const REQUEST_BUDGET_MS = 170_000;
const MIN_BACKUP_MS = 15_000;

/**
 * Backup for the menu text/vision calls that normally go to Claude.
 *
 * On 22 Dec 2026 the Anthropic account ran out of credit and every photo menu
 * import died with a 503. Cloudflare Workers AI is already wired for product
 * photos (same token + account), reads a printed Turkish menu well, and has a
 * free daily allowance, so it takes over whenever the Claude call fails or no
 * Anthropic key is set.
 */
function credentials(config: ConfigService) {
  const token = config.get<string>("CLOUDFLARE_AI_API_TOKEN");
  const account = config.get<string>("CLOUDFLARE_ACCOUNT_ID");
  return token && account && /^[a-f0-9]{32}$/.test(account)
    ? { token, account }
    : null;
}

export function isWorkersAiTextConfigured(config: ConfigService): boolean {
  return !!credentials(config);
}

/** Time left for the backup after a primary call that began at `startedAt`. */
export function backupBudgetMs(startedAt: number): number {
  const left = REQUEST_BUDGET_MS - (Date.now() - startedAt);
  return left >= MIN_BACKUP_MS ? left : 0;
}

/** Upright (EXIF), bounded JPEG; the original bytes when sharp can't read it. */
async function toDataUri(b64: string, mediaType: string): Promise<string> {
  try {
    const jpeg = await sharp(Buffer.from(b64, "base64"))
      .rotate()
      .resize(MAX_IMAGE_SIDE, MAX_IMAGE_SIDE, {
        fit: "inside",
        withoutEnlargement: true,
      })
      .jpeg({ quality: 85 })
      .toBuffer();
    return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  } catch {
    return `data:${mediaType};base64,${b64}`;
  }
}

/**
 * Ask Workers AI with Anthropic-shaped content blocks (text / image /
 * document) and return the answer text. A document is turned into Markdown
 * first, since the model takes no PDFs. Throws on any failure.
 *
 * Set `json` whenever the answer is parsed: left to itself the model closes
 * nested objects with one brace too many, and the whole answer is lost.
 */
export async function askWorkersAi(
  config: ConfigService,
  blocks: any[],
  opts: { maxTokens: number; timeoutMs: number; json?: boolean },
): Promise<string> {
  const creds = credentials(config);
  if (!creds) throw new Error("Workers AI is not configured");
  const model = config.get<string>("CLOUDFLARE_AI_TEXT_MODEL") || DEFAULT_MODEL;
  const base = `${CF_API}/accounts/${creds.account}/ai`;
  const headers = { Authorization: `Bearer ${creds.token}` };
  const deadline = Date.now() + opts.timeoutMs;
  const timeLeft = () => Math.max(1, deadline - Date.now());

  const content = await Promise.all(
    blocks.map(async (b) => {
      if (b.type === "image") {
        const url = await toDataUri(b.source.data, b.source.media_type);
        return { type: "image_url", image_url: { url } };
      }
      if (b.type === "document") {
        const form = new FormData();
        form.append(
          "files",
          new Blob([new Uint8Array(Buffer.from(b.source.data, "base64"))], {
            type: b.source.media_type,
          }),
          "menu.pdf",
        );
        const res = await axios.post(`${base}/tomarkdown`, form, {
          headers,
          timeout: timeLeft(),
        });
        const text = res.data?.result?.[0]?.data;
        if (typeof text !== "string" || !text.trim()) {
          throw new Error("Workers AI could not read the document");
        }
        return { type: "text", text };
      }
      return { type: "text", text: b.text };
    }),
  );

  const res = await axios.post(
    `${base}/run/${model}`,
    {
      messages: [{ role: "user", content }],
      max_tokens: opts.maxTokens,
      temperature: 0,
      // Reading a menu needs no reasoning, and thinking tokens would eat the
      // answer budget.
      chat_template_kwargs: { enable_thinking: false },
      ...(opts.json ? { response_format: { type: "json_object" } } : {}),
    },
    { headers, timeout: timeLeft() },
  );
  const answer = res.data?.result?.choices?.[0]?.message?.content;
  if (typeof answer !== "string" || !answer.trim()) {
    throw new Error("empty Workers AI answer");
  }
  return answer;
}

/** Short reason for the log: the provider's own sentence when it sent one. */
export function providerErrorDetail(err: any): string {
  return (
    err?.response?.data?.error?.message ??
    err?.response?.data?.errors?.[0]?.message ??
    err?.message ??
    "unknown"
  );
}
