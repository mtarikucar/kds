import { ProductMediaService } from "./product-media.service";
import {
  mockPrismaClient,
  MockPrismaClient,
} from "../../../common/test/prisma-mock.service";

jest.mock("axios");
import axios from "axios";

jest.mock("fs", () => {
  const actual = jest.requireActual("fs");
  return {
    ...actual,
    promises: {
      ...actual.promises,
      mkdir: jest.fn().mockResolvedValue(undefined),
      writeFile: jest.fn().mockResolvedValue(undefined),
      stat: jest.fn().mockResolvedValue({ size: 1234 }),
    },
  };
});

describe("ProductMediaService", () => {
  let prisma: MockPrismaClient;
  let svc: ProductMediaService;
  const TENANT = "t1";

  const cfg = (over: Record<string, string> = {}) => ({
    get: jest.fn(
      (k: string) => ({ BACKEND_URL: "https://api.test", ...over })[k],
    ),
  });

  beforeEach(() => {
    jest.clearAllMocks();
    prisma = mockPrismaClient();
    (prisma as any).$transaction = jest.fn(async (cb: any) => cb(prisma));
    // pollPendingJobs now runs under a Postgres advisory lock (multi-replica
    // guard). Grant it by default so the poll body runs.
    (prisma.$queryRawUnsafe as any).mockResolvedValue([{ locked: true }]);
    let seq = 0;
    (prisma.productMediaJob.create as any).mockImplementation(
      async ({ data }: any) => ({ id: `job${++seq}`, ...data }),
    );
    (prisma.productMediaJob.update as any).mockImplementation(
      async ({ where, data }: any) => ({ id: where.id, ...data }),
    );
    (prisma.productMediaJob.updateMany as any).mockResolvedValue({ count: 1 });
    (prisma.productMediaJob.findUnique as any).mockResolvedValue({
      id: "job1",
      kind: "PHOTO",
      status: "COMPLETED",
      resultUrls: ["https://api.test/uploads/media/x.png"],
    });
    (prisma.productImage.create as any).mockResolvedValue({ id: "img1" });
    (prisma.productToImage.count as any).mockResolvedValue(0);
    (prisma.productToImage.create as any).mockResolvedValue({});
    (prisma.product.update as any).mockImplementation(
      async ({ data }: any) => ({
        id: "p1",
        ...data,
      }),
    );
    (prisma.product.findUnique as any).mockResolvedValue({
      name: "Adana",
      image: null,
    });
  });

  // Quota stub: always grants (quota behavior has its own spec —
  // menu-ai-quota.service.spec.ts); these tests exercise the fal lifecycle.
  const quotaStub = () => ({
    claim: jest.fn().mockResolvedValue("usage1"),
    attachJob: jest.fn().mockResolvedValue(undefined),
    voidUsage: jest.fn().mockResolvedValue(undefined),
    voidByJob: jest.fn().mockResolvedValue(undefined),
    getUsage: jest
      .fn()
      .mockResolvedValue({ used: 0, limit: -1, remaining: -1 }),
  });

  const CF = {
    CLOUDFLARE_AI_API_TOKEN: "cf-token",
    CLOUDFLARE_ACCOUNT_ID: "0b827a0cc786faa26b6c7c3d6496a9f5",
  };
  // A tiny JPEG header is enough: the service sniffs the extension.
  const JPEG_B64 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString(
    "base64",
  );

  /** Workers AI image calls only: the same mock also gets the text call that
      describes how the dish looks. */
  const imageCalls = () =>
    (axios.post as any).mock.calls.filter((c: any[]) =>
      String(c[0]).includes("/ai/run/@cf/black-forest-labs/"),
    );

  const make = (over: Record<string, string> = {}) =>
    new ProductMediaService(
      prisma as any,
      cfg(over) as any,
      quotaStub() as any,
    );

  describe("gate", () => {
    it("throws when not configured", async () => {
      svc = make();
      expect(svc.isConfigured()).toBe(false);
      (prisma.product.findFirst as any).mockResolvedValue({ id: "p1" });
      await expect(svc.generatePhoto("p1", TENANT)).rejects.toThrow(
        /not configured/i,
      );
    });
    it("configured with a key / simulator", () => {
      expect(make({ FAL_KEY: "k" }).isConfigured()).toBe(true);
      expect(make({ FAL_SIMULATOR: "true" }).isConfigured()).toBe(true);
    });
    it("Cloudflare alone enables images but not video", async () => {
      svc = make(CF);
      expect(svc.isConfigured()).toBe(true);
      expect(svc.isImageConfigured()).toBe(true);
      expect(svc.isVideoConfigured()).toBe(false);
      (prisma.product.findFirst as any).mockResolvedValue({
        id: "p1",
        image: "/x.png",
        ingredientsImageUrl: "/f.png",
      });
      await expect(svc.generateIngredientsVideo("p1", TENANT)).rejects.toThrow(
        /FAL_KEY/,
      );
    });
    it("Cloudflare needs a valid account id", () => {
      expect(
        make({
          CLOUDFLARE_AI_API_TOKEN: "t",
          CLOUDFLARE_ACCOUNT_ID: "nope",
        }).isImageConfigured(),
      ).toBe(false);
    });
  });

  describe("generatePhoto", () => {
    beforeEach(() => {
      (prisma.product.findFirst as any).mockResolvedValue({
        id: "p1",
        name: "Adana",
        description: "acılı",
        ingredients: "dana kıyma",
      });
      (axios.get as any).mockResolvedValue({ data: Buffer.from("img") });
    });

    it("submits a queue job (real key) and returns IN_QUEUE", async () => {
      svc = make({ FAL_KEY: "k" });
      (axios.post as any).mockResolvedValue({ data: { request_id: "req-1" } });
      const out = await svc.generatePhoto("p1", TENANT, { count: 2 });
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining("queue.fal.run/fal-ai/flux/dev"),
        expect.objectContaining({ num_images: 2 }),
        expect.objectContaining({ headers: { Authorization: "Key k" } }),
      );
      expect(out.status).toBe("IN_QUEUE");
      expect(out.kind).toBe("PHOTO");
    });

    it("uses the operator prompt when given", async () => {
      svc = make({ FAL_KEY: "k" });
      (axios.post as any).mockResolvedValue({ data: { request_id: "req-1" } });
      await svc.generatePhoto("p1", TENANT, { prompt: "koyu arka plan" });
      expect((axios.post as any).mock.calls[0][1].prompt).toContain(
        "koyu arka plan",
      );
    });

    it("Cloudflare: generates inline, stores JPEGs, COMPLETED, no fal", async () => {
      svc = make({ ...CF, FAL_KEY: "k" });
      (axios.post as any).mockResolvedValue({
        data: { success: true, result: { image: JPEG_B64 } },
      });
      const out = await svc.generatePhoto("p1", TENANT, { count: 2 });
      expect(imageCalls()).toHaveLength(2);
      const [url, body, opts] = imageCalls()[0];
      expect(url).toBe(
        "https://api.cloudflare.com/client/v4/accounts/0b827a0cc786faa26b6c7c3d6496a9f5/ai/run/@cf/black-forest-labs/flux-2-klein-9b",
      );
      expect(body).toBeInstanceOf(FormData);
      expect((body as FormData).get("prompt")).toContain("Adana");
      expect((body as FormData).get("width")).toBe("1024");
      expect(opts.headers).toEqual({ Authorization: "Bearer cf-token" });
      expect(prisma.productMediaJob.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ status: "IN_PROGRESS", count: 2 }),
      });
      expect(prisma.productImage.create).toHaveBeenCalledTimes(2);
      expect(
        (prisma.productImage.create as any).mock.calls[0][0].data,
      ).toMatchObject({ mimeType: "image/jpeg" });
      expect(
        (prisma.productImage.create as any).mock.calls[0][0].data.url,
      ).toMatch(/-photo-cf\d+-0\.jpg$/);
      expect(prisma.product.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { image: expect.stringMatching(/\.jpg$/) },
        }),
      );
      expect(out.status).toBe("COMPLETED");
    });

    it("adds Claude's description of how the dish looks to the prompt", async () => {
      svc = make({ ...CF, ANTHROPIC_API_KEY: "ak" });
      (axios.post as any).mockImplementation(async (url: string) =>
        url.includes("anthropic")
          ? {
              data: {
                content: [{ text: "minced lamb along one long skewer" }],
              },
            }
          : { data: { success: true, result: { image: JPEG_B64 } } },
      );
      await svc.generatePhoto("p1", TENANT);
      const cfCall = imageCalls()[0];
      const prompt = (cfCall[1] as FormData).get("prompt") as string;
      expect(prompt).toContain('"Adana": minced lamb along one long skewer');
      expect(prompt).not.toContain("made with");
    });

    it("falls back to name + ingredients when the description fails", async () => {
      svc = make({ ...CF, ANTHROPIC_API_KEY: "ak" });
      (axios.post as any).mockImplementation(async (url: string) => {
        if (url.includes("anthropic") || url.includes("gemma")) {
          throw new Error("down");
        }
        return { data: { success: true, result: { image: JPEG_B64 } } };
      });
      const out = await svc.generatePhoto("p1", TENANT);
      const cfCall = imageCalls()[0];
      expect((cfCall[1] as FormData).get("prompt")).toContain(
        "made with dana kıyma",
      );
      expect(out.status).toBe("COMPLETED");
    });

    it("describes the dish with Workers AI when Claude has no credit", async () => {
      svc = make({ ...CF, ANTHROPIC_API_KEY: "ak" });
      (axios.post as any).mockImplementation(async (url: string) => {
        if (url.includes("anthropic")) throw new Error("credit too low");
        if (url.includes("gemma")) {
          return {
            data: {
              result: {
                choices: [{ message: { content: "shredded golden pastry" } }],
              },
            },
          };
        }
        return { data: { success: true, result: { image: JPEG_B64 } } };
      });
      await svc.generatePhoto("p1", TENANT);
      expect((imageCalls()[0][1] as FormData).get("prompt")).toContain(
        "shredded golden pastry",
      );
    });

    it("Cloudflare: failure fails the job and refunds the claim", async () => {
      const quota = quotaStub();
      svc = new ProductMediaService(
        prisma as any,
        cfg(CF) as any,
        quota as any,
      );
      (axios.post as any).mockRejectedValue(new Error("429"));
      (prisma.productMediaJob.findUnique as any).mockResolvedValue({
        id: "job1",
        kind: "PHOTO",
        status: "FAILED",
        error: "Görsel üretilemedi — tekrar deneyin.",
      });
      const out = await svc.generatePhoto("p1", TENANT);
      expect(prisma.productMediaJob.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: "FAILED" }),
        }),
      );
      expect(quota.voidByJob).toHaveBeenCalledWith("job1");
      expect(prisma.productImage.create).not.toHaveBeenCalled();
      expect(out.status).toBe("FAILED");
    });

    it("Cloudflare: empty response counts as a failure", async () => {
      svc = make(CF);
      (axios.post as any).mockResolvedValue({
        data: { success: false, errors: [{ message: "x" }], result: null },
      });
      await svc.generatePhoto("p1", TENANT);
      expect(prisma.productMediaJob.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: "FAILED" }),
        }),
      );
    });

    it("simulator finishes inline (COMPLETED) + adds to library", async () => {
      svc = make({ FAL_SIMULATOR: "true" });
      const out = await svc.generatePhoto("p1", TENANT);
      expect(axios.post).not.toHaveBeenCalled();
      expect(prisma.productImage.create).toHaveBeenCalled();
      expect(out.status).toBe("COMPLETED");
    });
  });

  describe("bulk photos", () => {
    const flush = () => new Promise((r) => setTimeout(r, 0));
    beforeEach(() => {
      (prisma.product.findMany as any).mockResolvedValue([
        { id: "p1", name: "Adana", description: null, ingredients: null },
        { id: "p2", name: "Künefe", description: null, ingredients: null },
      ]);
      (prisma.product.count as any).mockResolvedValue(2);
    });

    it("photographs every product without a photo on the bulk model", async () => {
      const quota = quotaStub();
      svc = new ProductMediaService(
        prisma as any,
        cfg(CF) as any,
        quota as any,
      );
      (axios.post as any).mockResolvedValue({
        data: { success: true, result: { image: JPEG_B64 } },
      });
      const run = await svc.startBulkPhotos(TENANT);
      expect(run).toMatchObject({ running: true, total: 2 });
      for (let i = 0; i < 20 && run.running; i++) await flush();
      expect(run).toMatchObject({ running: false, done: 2, failed: 0 });
      expect(quota.claim).toHaveBeenCalledTimes(2);
      expect(quota.claim).toHaveBeenCalledWith(TENANT, "PHOTO", 1);
      const urls = imageCalls().map((c: any[]) => c[0]);
      expect(urls.every((u: string) => u.endsWith("flux-2-klein-4b"))).toBe(
        true,
      );
      const where = (prisma.product.findMany as any).mock.calls[0][0].where;
      expect(where).toMatchObject({
        tenantId: TENANT,
        productImages: { none: {} },
      });
    });

    it("stops when credits run out", async () => {
      const quota = quotaStub();
      quota.claim
        .mockResolvedValueOnce("u1")
        .mockRejectedValueOnce(new Error("402 no credits"));
      svc = new ProductMediaService(
        prisma as any,
        cfg(CF) as any,
        quota as any,
      );
      (axios.post as any).mockResolvedValue({
        data: { success: true, result: { image: JPEG_B64 } },
      });
      const run = await svc.startBulkPhotos(TENANT);
      for (let i = 0; i < 20 && run.running; i++) await flush();
      expect(run).toMatchObject({ running: false, done: 1, total: 1 });
      expect(imageCalls()).toHaveLength(1);
    });

    it("refuses a second run while one is going", async () => {
      svc = make(CF);
      (axios.post as any).mockImplementation(() => new Promise(() => {}));
      await svc.startBulkPhotos(TENANT);
      await expect(svc.startBulkPhotos(TENANT)).rejects.toThrow(
        /already in progress/,
      );
    });

    it("refuses when every product has a photo", async () => {
      svc = make(CF);
      (prisma.product.findMany as any).mockResolvedValue([]);
      await expect(svc.startBulkPhotos(TENANT)).rejects.toThrow(
        /already has a photo/,
      );
    });

    it("status reports missing count and availability", async () => {
      svc = make(CF);
      await expect(svc.getBulkPhotoStatus(TENANT)).resolves.toMatchObject({
        available: true,
        missing: 2,
        run: { running: false },
      });
    });
  });

  describe("sweepStaleSyncJobs", () => {
    it("fails and refunds an orphaned Cloudflare job", async () => {
      const quota = quotaStub();
      svc = new ProductMediaService(
        prisma as any,
        cfg(CF) as any,
        quota as any,
      );
      (prisma.productMediaJob.findMany as any).mockResolvedValue([
        { id: "j9", kind: "PHOTO", productId: "p1", status: "IN_PROGRESS" },
      ]);
      await svc.sweepStaleSyncJobs();
      expect(prisma.productMediaJob.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "j9" },
          data: expect.objectContaining({ status: "FAILED" }),
        }),
      );
      expect(quota.voidByJob).toHaveBeenCalledWith("j9");
    });
  });

  describe("generateIngredientsFrame", () => {
    it("requires ingredients", async () => {
      svc = make({ FAL_KEY: "k" });
      (prisma.product.findFirst as any).mockResolvedValue({
        id: "p1",
        ingredients: "",
      });
      await expect(svc.generateIngredientsFrame("p1", TENANT)).rejects.toThrow(
        /ingredients/i,
      );
    });

    it("submits a FRAME queue job", async () => {
      svc = make({ FAL_KEY: "k" });
      (prisma.product.findFirst as any).mockResolvedValue({
        id: "p1",
        name: "Adana",
        ingredients: "dana kıyma, soğan",
      });
      (axios.post as any).mockResolvedValue({ data: { request_id: "req-2" } });
      const out = await svc.generateIngredientsFrame("p1", TENANT);
      expect(out.kind).toBe("FRAME");
      expect(out.status).toBe("IN_QUEUE");
    });
  });

  describe("generateIngredientsVideo", () => {
    const product = {
      id: "p1",
      image: "/uploads/products/dish.jpg",
      ingredients: "dana kıyma",
      ingredientsImageUrl: "https://api.test/uploads/media/frame.png",
      productImages: [],
    };

    it("requires a dish photo", async () => {
      svc = make({ FAL_KEY: "k" });
      (prisma.product.findFirst as any).mockResolvedValue({
        ...product,
        image: null,
      });
      await expect(svc.generateIngredientsVideo("p1", TENANT)).rejects.toThrow(
        /dish photo/i,
      );
    });

    it("requires the last frame first", async () => {
      svc = make({ FAL_KEY: "k" });
      (prisma.product.findFirst as any).mockResolvedValue({
        ...product,
        ingredientsImageUrl: null,
      });
      await expect(svc.generateIngredientsVideo("p1", TENANT)).rejects.toThrow(
        /last frame/i,
      );
    });

    it("submits a VIDEO queue job to the cheap MiniMax model by default", async () => {
      svc = make({ FAL_KEY: "k" });
      (prisma.product.findFirst as any).mockResolvedValue(product);
      (axios.post as any).mockResolvedValue({ data: { request_id: "req-3" } });
      const out = await svc.generateIngredientsVideo("p1", TENANT, {
        prompt: "yavaş geçiş",
      });
      expect(axios.post).toHaveBeenCalledWith(
        "https://queue.fal.run/minimax/h3-max-turbo/image-to-video",
        {
          prompt: "yavaş geçiş",
          image_url: "https://api.test/uploads/products/dish.jpg",
          end_image_url: "https://api.test/uploads/media/frame.png",
          duration: 5,
          resolution: "768P",
        },
        expect.anything(),
      );
      expect(out.kind).toBe("VIDEO");
    });

    it("keeps Kling O1 field names when FAL_VIDEO_MODEL points back to it", async () => {
      svc = make({
        FAL_KEY: "k",
        FAL_VIDEO_MODEL: "fal-ai/kling-video/o1/standard/image-to-video",
      });
      (prisma.product.findFirst as any).mockResolvedValue(product);
      (axios.post as any).mockResolvedValue({ data: { request_id: "req-3" } });
      const out = await svc.generateIngredientsVideo("p1", TENANT, {
        prompt: "yavaş geçiş",
      });
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining("kling-video/o1"),
        expect.objectContaining({
          start_image_url: "https://api.test/uploads/products/dish.jpg",
          end_image_url: "https://api.test/uploads/media/frame.png",
          prompt: "yavaş geçiş",
        }),
        expect.anything(),
      );
      expect(out.kind).toBe("VIDEO");
    });
  });

  describe("setPrimaryImage", () => {
    it("sets product.image + reorders the link to 0", async () => {
      svc = make({ FAL_KEY: "k" });
      (prisma.product.findFirst as any).mockResolvedValue({ id: "p1" });
      (prisma.productImage.findFirst as any).mockResolvedValue({
        id: "img5",
        url: "https://api.test/uploads/media/pick.png",
      });
      (prisma.productToImage.findFirst as any).mockResolvedValue({ id: "l1" });
      (prisma.productToImage.findMany as any).mockResolvedValue([]);
      (prisma.productToImage.updateMany as any).mockResolvedValue({});
      const out = await svc.setPrimaryImage("p1", TENANT, "img5");
      expect(prisma.product.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { image: "https://api.test/uploads/media/pick.png" },
        }),
      );
      expect(out.imageUrl).toContain("pick.png");
    });
  });

  describe("pollPendingJobs", () => {
    it("no-op without a key", async () => {
      svc = make({ FAL_SIMULATOR: "true" });
      await svc.pollPendingJobs();
      expect(prisma.productMediaJob.findMany).not.toHaveBeenCalled();
    });

    it("skips polling when the advisory lock is held by another replica", async () => {
      svc = make({ FAL_KEY: "k" });
      (prisma.$queryRawUnsafe as any).mockResolvedValue([{ locked: false }]);
      await svc.pollPendingJobs();
      expect(prisma.productMediaJob.findMany).not.toHaveBeenCalled();
    });

    it("COMPLETED image job → downloads candidates + finalizes", async () => {
      svc = make({ FAL_KEY: "k" });
      (prisma.productMediaJob.findMany as any).mockResolvedValue([
        {
          id: "job1",
          productId: "p1",
          tenantId: "t1",
          kind: "PHOTO",
          status: "IN_PROGRESS",
          falRequestId: "req-1",
          attempts: 0,
        },
      ]);
      (axios.get as any).mockImplementation(async (url: string, opts: any) => {
        if (opts?.responseType === "arraybuffer")
          return { data: Buffer.from("img") };
        if (url.includes("/status"))
          return {
            data: { status: "COMPLETED", logs: [{ message: "20/28" }] },
          };
        return { data: { images: [{ url: "https://fal/a.png" }] } };
      });
      await svc.pollPendingJobs();
      expect(prisma.productImage.create).toHaveBeenCalled();
      expect(prisma.productMediaJob.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: "COMPLETED" }),
        }),
      );
    });

    it("IN_PROGRESS → records parsed percent", async () => {
      svc = make({ FAL_KEY: "k" });
      (prisma.productMediaJob.findMany as any).mockResolvedValue([
        {
          id: "job2",
          productId: "p1",
          tenantId: "t1",
          kind: "PHOTO",
          status: "IN_QUEUE",
          falRequestId: "req-9",
          attempts: 0,
        },
      ]);
      (axios.get as any).mockResolvedValue({
        data: { status: "IN_PROGRESS", logs: [{ message: "step 14/28" }] },
      });
      await svc.pollPendingJobs();
      expect(prisma.productMediaJob.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: "IN_PROGRESS", percent: 50 }),
        }),
      );
    });

    it("claim guard: skips finalize when already claimed (count 0)", async () => {
      svc = make({ FAL_KEY: "k" });
      (prisma.productMediaJob.findMany as any).mockResolvedValue([
        {
          id: "job1",
          productId: "p1",
          tenantId: "t1",
          kind: "PHOTO",
          status: "IN_PROGRESS",
          falRequestId: "req-1",
          attempts: 0,
        },
      ]);
      (prisma.productMediaJob.updateMany as any).mockResolvedValue({
        count: 0,
      });
      (axios.get as any).mockResolvedValue({
        data: { status: "COMPLETED", logs: [] },
      });
      await svc.pollPendingJobs();
      expect(prisma.productImage.create).not.toHaveBeenCalled();
    });

    it("COMPLETED but download fails → increments attempts, not finalized", async () => {
      svc = make({ FAL_KEY: "k" });
      (prisma.productMediaJob.findMany as any).mockResolvedValue([
        {
          id: "job1",
          productId: "p1",
          tenantId: "t1",
          kind: "PHOTO",
          status: "IN_PROGRESS",
          falRequestId: "req-1",
          attempts: 0,
        },
      ]);
      (axios.get as any).mockImplementation(async (url: string) => {
        if (url.includes("/status"))
          return { data: { status: "COMPLETED", logs: [] } };
        throw new Error("fal 403"); // result fetch fails persistently
      });
      await svc.pollPendingJobs();
      expect(prisma.productImage.create).not.toHaveBeenCalled();
      expect(prisma.productMediaJob.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: "IN_PROGRESS", attempts: 1 }),
        }),
      );
    });
  });

  describe("getStatus", () => {
    it("returns committed media + jobs", async () => {
      svc = make({ FAL_KEY: "k" });
      (prisma.product.findFirst as any).mockResolvedValue({
        id: "p1",
        image: "https://api.test/img.png",
        videoUrl: null,
        videoStatus: null,
        videoError: null,
        ingredientsImageUrl: null,
      });
      (prisma.productMediaJob.findMany as any).mockResolvedValue([
        { id: "j1", kind: "PHOTO", status: "COMPLETED", resultUrls: ["u"] },
      ]);
      const out = await svc.getStatus("p1", TENANT);
      expect(out.imageUrl).toBe("https://api.test/img.png");
      expect(out.jobs).toHaveLength(1);
      expect(out.jobs[0].kind).toBe("PHOTO");
    });
  });
});
