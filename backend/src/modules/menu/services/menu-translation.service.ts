import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import axios from "axios";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import { MenuCacheService } from "./menu-cache.service";
import {
  MENU_TRANSLATION_LANGS,
  MenuTranslationLang,
  MenuTranslations,
  mergeMenuTranslations,
  sanitizeMenuTranslations,
} from "./menu-translations.util";
import {
  askWorkersAi,
  backupBudgetMs,
  isWorkersAiTextConfigured,
  providerErrorDetail,
} from "./workers-ai-text";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const CHUNK = 60;
/** The backup model writes ~50 tokens a second: 60 described items in four
    languages would not fit in the time a request has. */
const BACKUP_CHUNK = 15;
/** Chunks asked at once: one after another, a long menu outlives the request. */
const PARALLEL = 5;
const MAX_ITEMS = 600;

const LANG_NAMES: Record<MenuTranslationLang, string> = {
  tr: "Turkish",
  en: "English",
  ru: "Russian",
  uz: "Uzbek (Latin script)",
  ar: "Arabic",
};

interface SourceItem {
  key: string; // short id used in the prompt (p0, c3, ...)
  kind: "product" | "category";
  id: string;
  name: string;
  description: string | null;
  translations: unknown;
}

export interface TranslateMenuResult {
  languages: MenuTranslationLang[];
  productsUpdated: number;
  categoriesUpdated: number;
  skipped: number;
}

/**
 * One-click menu translation: product and category names/descriptions into
 * the QR menu languages, with Claude. Hand-edited translations are kept
 * unless `overwrite` is set. Text-only and small, so it is not metered
 * against AI credits (photo/video generation are).
 */
@Injectable()
export class MenuTranslationService {
  private readonly logger = new Logger(MenuTranslationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly menuCache: MenuCacheService,
  ) {}

  isConfigured(): boolean {
    return (
      !!this.config.get<string>("ANTHROPIC_API_KEY") ||
      isWorkersAiTextConfigured(this.config)
    );
  }

  async translateMenu(
    tenantId: string,
    opts: { languages?: string[]; overwrite?: boolean } = {},
  ): Promise<TranslateMenuResult> {
    if (!this.isConfigured()) {
      throw new ServiceUnavailableException(
        "Automatic translation is not configured (ANTHROPIC_API_KEY missing).",
      );
    }
    const languages = (
      opts.languages?.length ? opts.languages : ["en", "ru", "uz", "ar"]
    ).filter((l): l is MenuTranslationLang =>
      (MENU_TRANSLATION_LANGS as readonly string[]).includes(l),
    );
    if (!languages.length) {
      throw new BadRequestException("Choose at least one language");
    }
    const overwrite = !!opts.overwrite;

    const [products, categories] = await Promise.all([
      this.prisma.product.findMany({
        where: { tenantId },
        select: { id: true, name: true, description: true, translations: true },
        orderBy: { displayOrder: "asc" },
      }),
      this.prisma.category.findMany({
        where: { tenantId },
        select: { id: true, name: true, description: true, translations: true },
        orderBy: { displayOrder: "asc" },
      }),
    ]);

    const items: SourceItem[] = [
      ...categories.map((c, i) => ({
        key: `c${i}`,
        kind: "category" as const,
        ...c,
      })),
      ...products.map((p, i) => ({
        key: `p${i}`,
        kind: "product" as const,
        ...p,
      })),
    ];
    if (!items.length) {
      throw new BadRequestException("The menu has no products yet");
    }

    // Only send what still needs work (unless overwriting everything).
    const todo = items.filter((it) => {
      if (overwrite) return true;
      const t = sanitizeMenuTranslations(it.translations) ?? {};
      return languages.some(
        (l) => !t[l]?.name || (!!it.description && !t[l]?.description),
      );
    });
    const skipped = items.length - todo.length;
    if (todo.length > MAX_ITEMS) {
      throw new BadRequestException(
        `Menu is too large to translate at once (${todo.length} items, max ${MAX_ITEMS})`,
      );
    }

    let productsUpdated = 0;
    let categoriesUpdated = 0;
    const chunks: SourceItem[][] = [];
    for (let i = 0; i < todo.length; i += CHUNK) {
      chunks.push(todo.slice(i, i + CHUNK));
    }
    for (let i = 0; i < chunks.length; i += PARALLEL) {
      const batch = chunks.slice(i, i + PARALLEL);
      const results = await Promise.all(
        batch.map((chunk) => this.translateChunk(chunk, languages)),
      );
      const result = Object.assign({}, ...results);
      for (const it of batch.flat()) {
        const incoming = sanitizeMenuTranslations(result[it.key]);
        if (!incoming) continue;
        const merged = mergeMenuTranslations(
          it.translations,
          incoming,
          overwrite,
        );
        const data = {
          translations: (merged ?? Prisma.DbNull) as any,
        };
        if (it.kind === "product") {
          await this.prisma.product.updateMany({
            where: { id: it.id, tenantId },
            data,
          });
          productsUpdated++;
        } else {
          await this.prisma.category.updateMany({
            where: { id: it.id, tenantId },
            data,
          });
          categoriesUpdated++;
        }
      }
    }
    await this.menuCache.invalidate(tenantId);
    return { languages, productsUpdated, categoriesUpdated, skipped };
  }

  /**
   * Returns { key: { lang: { name, description } } } for the chunk: Claude
   * first, the backup model in smaller pieces when Claude gives no usable
   * answer. A failed piece leaves its items untranslated (the next click picks
   * them up); only a chunk with nothing at all is an error.
   */
  private async translateChunk(
    chunk: SourceItem[],
    languages: MenuTranslationLang[],
  ): Promise<Record<string, unknown>> {
    const startedAt = Date.now();
    const apiKey = this.config.get<string>("ANTHROPIC_API_KEY");
    if (apiKey) {
      try {
        const text = await this.askClaude(
          apiKey,
          this.promptFor(chunk, languages),
        );
        return this.parseAnswer(text, chunk, languages);
      } catch (err) {
        this.logger.error(
          `Anthropic translate failed: ${providerErrorDetail(err)}`,
        );
      }
    }

    const timeoutMs = backupBudgetMs(startedAt);
    if (!isWorkersAiTextConfigured(this.config) || !timeoutMs) {
      throw this.unavailable();
    }
    const pieces: SourceItem[][] = [];
    for (let i = 0; i < chunk.length; i += BACKUP_CHUNK) {
      pieces.push(chunk.slice(i, i + BACKUP_CHUNK));
    }
    const answers = await Promise.allSettled(
      pieces.map(async (piece) => {
        const text = await askWorkersAi(
          this.config,
          [{ type: "text", text: this.promptFor(piece, languages) }],
          { maxTokens: 8000, timeoutMs, json: true },
        );
        return this.parseAnswer(text, piece, languages);
      }),
    );
    const out: Record<string, unknown> = {};
    for (const answer of answers) {
      if (answer.status === "fulfilled") Object.assign(out, answer.value);
      else {
        this.logger.error(
          `Workers AI translate failed: ${providerErrorDetail(answer.reason)}`,
        );
      }
    }
    if (!Object.keys(out).length) throw this.unavailable();
    return out;
  }

  private unavailable(): ServiceUnavailableException {
    return new ServiceUnavailableException(
      "Translation service is temporarily unavailable — try again.",
    );
  }

  private promptFor(
    chunk: SourceItem[],
    languages: MenuTranslationLang[],
  ): string {
    const payload = chunk.map((it) => ({
      id: it.key,
      name: it.name,
      ...(it.description ? { description: it.description } : {}),
    }));
    const langList = languages.map((l) => `"${l}" (${LANG_NAMES[l]})`);
    return `You translate a restaurant menu for its QR menu.

Translate each item's "name" (and "description" when present) into: ${langList.join(", ")}.

Rules:
- Keep dish names natural for a guest reading the menu. Well-known dish names (e.g. Adana kebap, Lahmacun, Baklava, Pizza Margherita) stay recognisable: keep the original name and add a short clarification only if a guest would not understand it.
- Do not translate brand names (Coca-Cola, Nescafé, ...).
- If an item is already in a target language, copy it as is.
- Never add prices, emojis or extra items.
- Return ONLY JSON, no prose, no markdown fences, with this exact shape:
{"items":[{"id":"<id>","t":{"<lang>":{"name":"...","description":"..."}}}]}
  (omit "description" when the item has none)

Items:
${JSON.stringify(payload)}`;
  }

  /** The usable rows of a model's answer; throws when there are none. */
  private parseAnswer(
    text: string,
    chunk: SourceItem[],
    languages: MenuTranslationLang[],
  ): Record<string, unknown> {
    const parsed = JSON.parse(
      text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1),
    );
    const out: Record<string, unknown> = {};
    const wanted = new Set(chunk.map((c) => c.key));
    for (const row of Array.isArray(parsed?.items) ? parsed.items : []) {
      if (typeof row?.id !== "string" || !wanted.has(row.id)) continue;
      const t: MenuTranslations = {};
      for (const l of languages) {
        if (row.t?.[l]) t[l] = row.t[l];
      }
      if (Object.keys(t).length) out[row.id] = t;
    }
    if (!Object.keys(out).length) throw new Error("no translated items");
    return out;
  }

  private async askClaude(apiKey: string, prompt: string): Promise<string> {
    const model =
      this.config.get<string>("MENU_TRANSLATE_MODEL") ||
      this.config.get<string>("MENU_IMPORT_MODEL") ||
      "claude-sonnet-5";
    const res = await axios.post(
      ANTHROPIC_URL,
      {
        model,
        max_tokens: 16000,
        messages: [{ role: "user", content: prompt }],
      },
      {
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        timeout: 180_000,
      },
    );
    return (res.data?.content ?? [])
      .filter((b: any) => b?.type === "text")
      .map((b: any) => b.text)
      .join("\n");
  }
}
