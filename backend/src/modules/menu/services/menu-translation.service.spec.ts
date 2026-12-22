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
});
