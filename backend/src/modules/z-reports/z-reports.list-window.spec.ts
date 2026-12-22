import { mockPrismaClient } from "../../common/test/prisma-mock.service";
import { ZReportsService } from "./z-reports.service";

/**
 * Automatic reports are stamped 21:00 UTC of the previous day in Istanbul, so
 * a filter starting at 00:00 UTC used to hide the first day's own report.
 */
describe("ZReportsService.findAll date filter", () => {
  it("covers whole restaurant-local days", async () => {
    const prisma = mockPrismaClient();
    prisma.tenant.findUnique.mockResolvedValue({
      timezone: "Europe/Istanbul",
    } as any);
    (prisma.zReport.findMany as any).mockResolvedValue([]);
    (prisma.zReport.count as any).mockResolvedValue(0);
    const svc = new ZReportsService(
      prisma as any,
      {} as any,
      {} as any,
      {} as any,
    );
    await svc.findAll({ tenantId: "t1", branchId: "b1" } as any, {
      startDate: "2026-12-22",
      endDate: "2026-12-22",
    });
    expect(
      (prisma.zReport.findMany as any).mock.calls[0][0].where.reportDate,
    ).toEqual({
      gte: new Date("2026-12-21T21:00:00.000Z"),
      lte: new Date("2026-12-22T20:59:59.999Z"),
    });
  });
});
