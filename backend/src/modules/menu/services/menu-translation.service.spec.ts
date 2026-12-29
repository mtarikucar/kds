import axios from "axios";
import { MenuTranslationService } from "./menu-translation.service";

jest.mock("axios");
const mockedPost = axios.post as jest.Mock;

const makeService = (opts: Record<string, string | undefined> = { key: "k" }) => {
  const prisma: any = {
    product: {
      findMany: jest.fn().mockResolvedValue([
        { id: "prod-1", name: "Mercimek çorbası", description: "Günlük", translations: null },
        {
          id: "prod-2",
          name: "Çay",
          description: null,
          translations: { en: { name: "Turkish tea" }, ru: { name: "Чай" } },
        },
      ]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    category: {
      findMany: jest
        .fn()
        .mockResolvedValue([{ id: "cat-1", name: "Çorbalar", description: null, translations: null }]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const config: any = { get: (k: string) => (k === "ANTHROPIC_API_KEY" ? opts.key : opts[k]) };
  const cache: any = { invalidate: jest.fn().mockResolvedValue(undefined) };
  return { svc: new MenuTranslationService(prisma, config, cache), prisma, cache };
};

describe("MenuTranslationService", () => {
  beforeEach(() => mockedPost.mockReset());

  it("refuses when no AI key is configured", async () => {
    const { svc } = makeService({ key: undefined });
    await expect(svc.translateMenu("t1")).rejects.toThrow(/not configured/);
  });

  it("uses Workers AI when the Claude call fails", async () => {
    mockedPost.mockImplementation(async (url: string) => {
      if (url.includes("anthropic")) throw new Error("credit too low");
      const items = [{ id: "c0", t: { en: { name: "Soups" } } }];
      return {
        data: {
          result: {
            choices: [{ message: { content: JSON.stringify({ items }) } }],
          },
        },
      };
    });
    const { svc } = makeService({
      key: "k",
      CLOUDFLARE_AI_API_TOKEN: "cf",
      CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
    });
    const res = await svc.translateMenu("t1", { languages: ["en"] });
    expect(res.categoriesUpdated).toBe(1);
  });

  it("translates only what is missing and keeps hand-edited text", async () => {
    mockedPost.mockResolvedValue({
      data: {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              items: [
                { id: "c0", t: { en: { name: "Soups" } } },
                { id: "p0", t: { en: { name: "Lentil soup", description: "Daily" } } },
                { id: "zz", t: { en: { name: "Injected" } } },
              ],
            }),
          },
        ],
      },
    });
    const { svc, prisma, cache } = makeService();
    const res = await svc.translateMenu("t1", { languages: ["en"] });

    // Çay already has English -> not sent to the model.
    const prompt = mockedPost.mock.calls[0][1].messages[0].content as string;
    expect(prompt).toContain("Mercimek");
    expect(prompt).not.toContain('"Çay"');
    expect(res).toEqual({
      languages: ["en"],
      productsUpdated: 1,
      categoriesUpdated: 1,
      skipped: 1,
    });
    expect(prisma.product.updateMany).toHaveBeenCalledWith({
      where: { id: "prod-1", tenantId: "t1" },
      data: { translations: { en: { name: "Lentil soup", description: "Daily" } } },
    });
    expect(prisma.category.updateMany).toHaveBeenCalledWith({
      where: { id: "cat-1", tenantId: "t1" },
      data: { translations: { en: { name: "Soups" } } },
    });
    expect(cache.invalidate).toHaveBeenCalledWith("t1");
  });

  it("surfaces an unreadable model answer as a retryable error", async () => {
    mockedPost.mockResolvedValue({ data: { content: [{ type: "text", text: "sorry" }] } });
    const { svc } = makeService();
    await expect(svc.translateMenu("t1")).rejects.toThrow(/try again/);
  });

  describe("backup model", () => {
    const cf = {
      key: "k",
      CLOUDFLARE_AI_API_TOKEN: "cf",
      CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
    };
    const menu = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: `prod-${i}`,
        name: `Ürün ${i}`,
        description: null,
        translations: null,
      }));
    /** Answers every item it was asked for, except when `broken` says so. */
    const backup = (broken: (ids: string[]) => boolean) =>
      mockedPost.mockImplementation(async (url: string, body: any) => {
        if (url.includes("anthropic")) throw new Error("credit too low");
        const text = body.messages[0].content[0].text as string;
        const ids = JSON.parse(text.slice(text.lastIndexOf("Items:\n") + 7)).map(
          (x: any) => x.id,
        );
        const items = ids.map((id: string) => ({ id, t: { en: { name: id } } }));
        // What the live model did on 29 Dec 2026: one closing brace too many.
        const content = broken(ids)
          ? JSON.stringify({ items }).replace("}}}", "}}}}")
          : JSON.stringify({ items });
        return { data: { result: { choices: [{ message: { content } }] } } };
      });

    it("asks for strict JSON, in pieces small enough to finish in time", async () => {
      backup(() => false);
      const { svc, prisma } = makeService(cf);
      prisma.product.findMany.mockResolvedValue(menu(40));
      const res = await svc.translateMenu("t1", { languages: ["en"] });
      expect(res.productsUpdated).toBe(40);
      const asked = mockedPost.mock.calls.filter(([url]) => url.includes("cloudflare"));
      expect(asked).toHaveLength(3);
      for (const [, body] of asked) {
        expect(body.response_format).toEqual({ type: "json_object" });
      }
    });

    it("keeps what was translated when one piece fails", async () => {
      backup((ids) => ids.includes("p20"));
      const { svc, prisma } = makeService(cf);
      prisma.product.findMany.mockResolvedValue(menu(40));
      const res = await svc.translateMenu("t1", { languages: ["en"] });
      expect(res.productsUpdated).toBe(25);
    });

    it("reports an error when nothing could be translated", async () => {
      backup(() => true);
      const { svc } = makeService(cf);
      await expect(svc.translateMenu("t1", { languages: ["en"] })).rejects.toThrow(/try again/);
    });

    it("steps in when Claude's answer cannot be read", async () => {
      backup(() => false);
      const answer = mockedPost.getMockImplementation()!;
      mockedPost.mockImplementation(async (url: string, body: any) =>
        url.includes("anthropic")
          ? { data: { content: [{ type: "text", text: "sorry" }] } }
          : answer(url, body),
      );
      const { svc } = makeService(cf);
      const res = await svc.translateMenu("t1", { languages: ["en"] });
      expect(res.categoriesUpdated).toBe(1);
    });
  });
});
