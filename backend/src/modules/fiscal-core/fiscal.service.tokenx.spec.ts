import { FiscalService } from "./fiscal.service";
import {
  mockPrismaClient,
  MockPrismaClient,
} from "../../common/test/prisma-mock.service";

describe("FiscalService TokenX paths", () => {
  let prisma: MockPrismaClient;
  let registry: any;
  let outbox: { append: jest.Mock };
  let svc: FiscalService;

  beforeEach(() => {
    prisma = mockPrismaClient();
    outbox = { append: jest.fn().mockResolvedValue("o") };
    registry = {
      get: jest.fn().mockReturnValue({
        id: "fiscal_tokenx",
        capabilities: ["receipt", "cancel"],
      }),
    };
    svc = new FiscalService(prisma as any, registry, outbox as any);
  });

  it("registers a Token device from its QR text, keeping the terminal id as serial", async () => {
    let captured: any;
    (prisma.fiscalDeviceRecord.create as any).mockImplementation(
      async ({ data }: any) => {
        captured = data;
        return { id: "fd-1", ...data };
      },
    );
    await svc.registerDevice({ tenantId: "t1", branchId: "b1" } as any, {
      providerId: "fiscal_tokenx",
      serial: " M123_B45_T678 ",
    });
    expect(captured.serial).toBe("T678");
    expect(captured.config).toMatchObject({
      tokenxMerchantId: "M123",
      tokenxBranchId: "B45",
    });
  });

  describe("completeExternal", () => {
    const row = {
      id: "fr-1",
      tenantId: "t1",
      fiscalDeviceId: "fd-1",
      fiscalNo: null,
      fiscalZNo: null,
      issuedAt: null,
      fiscalDevice: { serial: "T678" },
    };

    it("moves a queued receipt to issued and emits printed", async () => {
      (prisma.fiscalReceipt.findFirst as any).mockResolvedValue(row);
      (prisma.fiscalReceipt.updateMany as any).mockResolvedValue({ count: 1 });
      (prisma.fiscalReceipt.findUnique as any).mockResolvedValue({
        id: "fr-1",
      });
      await svc.completeExternal({
        providerId: "fiscal_tokenx",
        fiscalReceiptId: "fr-1",
        terminalSerial: "T678",
        outcome: "issued",
        fiscalNo: "17",
      });
      const upd = (prisma.fiscalReceipt.updateMany as any).mock.calls[0][0];
      expect(upd.where.status).toEqual({ in: ["queued", "failed"] });
      expect(upd.data).toMatchObject({
        status: "issued",
        fiscalNo: "17",
        lastError: null,
      });
      expect(outbox.append).toHaveBeenCalledWith(
        expect.objectContaining({ type: "fiscal.receipt.printed.v1" }),
      );
    });

    it("ignores a callback from another terminal", async () => {
      (prisma.fiscalReceipt.findFirst as any).mockResolvedValue(row);
      const out = await svc.completeExternal({
        providerId: "fiscal_tokenx",
        fiscalReceiptId: "fr-1",
        terminalSerial: "OTHER",
        outcome: "issued",
      });
      expect(out).toBeNull();
      expect(prisma.fiscalReceipt.updateMany).not.toHaveBeenCalled();
    });

    it("does nothing twice: a repeated callback emits no second event", async () => {
      (prisma.fiscalReceipt.findFirst as any).mockResolvedValue(row);
      (prisma.fiscalReceipt.updateMany as any).mockResolvedValue({ count: 0 });
      const out = await svc.completeExternal({
        providerId: "fiscal_tokenx",
        fiscalReceiptId: "fr-1",
        outcome: "issued",
      });
      expect(out).toBeNull();
      expect(outbox.append).not.toHaveBeenCalled();
    });
  });
});
