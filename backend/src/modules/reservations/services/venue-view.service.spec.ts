import { BadRequestException, NotFoundException } from "@nestjs/common";
import * as fs from "fs/promises";
import sharp from "sharp";
import { gzipSync } from "zlib";
import { MAX_SPLATS, readSpz, VenueViewService } from "./venue-view.service";

jest.mock("fs/promises", () => ({
  mkdir: jest.fn(),
  writeFile: jest.fn(),
  unlink: jest.fn(),
}));

const spz = (splats: number, magic = 0x5053474e) => {
  const file = Buffer.alloc(64);
  file.writeUInt32LE(magic, 0);
  file.writeUInt32LE(3, 4);
  file.writeUInt32LE(splats, 8);
  return gzipSync(file);
};
const scope = { tenantId: "t1", branchId: "b1" } as any;
const scan = {
  fileUrl: "uploads/venue-scans/t1-old.spz",
  sizeBytes: 9,
  splats: 5,
  flipped: true,
  start: null,
  spots: [
    { tableId: "a", at: [1, 2, 3] },
    { tableId: "gone", at: [0, 0, 0] },
  ],
  isPublished: true,
  tenantId: "t1",
  branchId: "b1",
};

describe("readSpz", () => {
  it("counts the splats of a scan and refuses anything else", () => {
    expect(readSpz(spz(1200))).toBe(1200);
    for (const bad of [
      Buffer.from("not a scan"),
      spz(5, 1),
      spz(0),
      spz(MAX_SPLATS + 1),
    ])
      expect(() => readSpz(bad)).toThrow(BadRequestException);
  });
});

describe("VenueViewService", () => {
  let prisma: any;
  let settings: any;
  let service: VenueViewService;

  beforeEach(() => {
    jest.clearAllMocks();
    prisma = {
      venueScan: {
        findFirst: jest.fn().mockResolvedValue(scan),
        upsert: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        deleteMany: jest.fn(),
      },
      table: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: "a",
            number: "1",
            capacity: 2,
            zoneId: "z1",
            shape: "ROUND",
            viewPhotoUrl: "uploads/table-views/t1-a.webp",
          },
        ]),
        findFirst: jest.fn().mockResolvedValue({
          viewPhotoUrl: "uploads/table-views/t1-a.webp",
        }),
        count: jest.fn().mockResolvedValue(1),
        updateMany: jest.fn(),
      },
      floorZone: {
        findMany: jest.fn().mockResolvedValue([
          { id: "z1", name: "Salon", elements: [] },
          { id: "z2", name: "Depo", elements: [] },
        ]),
      },
    };
    settings = {
      getPublicSettings: jest
        .fn()
        .mockResolvedValue({ isEnabled: true, tablePicker3d: true }),
    };
    service = new VenueViewService(prisma, settings, {
      resolvePublicBranchId: jest.fn().mockResolvedValue("b1"),
    } as any);
  });

  it("shows guests areas with tables, the published scan and the photos, no more", async () => {
    const venue = await service.publicVenue("t1", "b1");
    expect(venue.zones.map((z) => z.name)).toEqual(["Salon"]);
    expect(venue.zones[0].tables[0]).toEqual({
      id: "a",
      number: "1",
      capacity: 2,
      zoneId: "z1",
      tableShape: "ROUND",
    });
    expect(venue.scan?.spots).toEqual([{ tableId: "a", at: [1, 2, 3] }]);
    expect(venue.photos).toEqual({ a: "uploads/table-views/t1-a.webp" });
    expect(prisma.venueScan.findFirst).toHaveBeenCalledWith({
      where: { tenantId: "t1", branchId: "b1", isPublished: true },
    });
  });

  it.each([
    { isEnabled: false, tablePicker3d: true },
    { isEnabled: true, tablePicker3d: false },
  ])("shows nothing when switched off: %o", async (off) => {
    settings.getPublicSettings.mockResolvedValue(off);
    expect(await service.publicVenue("t1")).toEqual({
      zones: [],
      scan: null,
      photos: {},
    });
    expect(prisma.floorZone.findMany).not.toHaveBeenCalled();
  });

  it("starts over with a new scan: hidden, unmarked, old file gone", async () => {
    await service.uploadScan(scope, spz(7));
    const { update } = prisma.venueScan.upsert.mock.calls[0][0];
    expect(update).toMatchObject({ splats: 7, spots: [], isPublished: false });
    expect(update.fileUrl).toMatch(/^uploads\/venue-scans\/t1-.+\.spz$/);
    expect(fs.unlink).toHaveBeenCalledWith(
      expect.stringContaining("t1-old.spz"),
    );
  });

  it("keeps the old scan when the new one cannot be saved", async () => {
    prisma.venueScan.upsert.mockRejectedValue(new Error("db"));
    await expect(service.uploadScan(scope, spz(7))).rejects.toThrow("db");
    expect(fs.unlink).toHaveBeenCalledTimes(1);
    expect(fs.unlink).not.toHaveBeenCalledWith(
      expect.stringContaining("t1-old.spz"),
    );
  });

  it("marks only tables of this branch, each once", async () => {
    const spot = { tableId: "a", at: [1, 2, 3] };
    await service.updateScan(scope, { spots: [spot] });
    expect(prisma.table.count).toHaveBeenCalledWith({
      where: { id: { in: ["a"] }, tenantId: "t1", branchId: "b1" },
    });
    await expect(
      service.updateScan(scope, { spots: [spot, spot] }),
    ).rejects.toThrow(BadRequestException);
    prisma.table.count.mockResolvedValue(0);
    await expect(service.updateScan(scope, { spots: [spot] })).rejects.toThrow(
      BadRequestException,
    );
    prisma.venueScan.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.updateScan(scope, { isPublished: true }),
    ).rejects.toThrow(NotFoundException);
  });

  it("takes a photo of the view, not any file, and only for its own table", async () => {
    const png = await sharp({
      create: { width: 8, height: 4, channels: 3, background: "#fff" },
    })
      .png()
      .toBuffer();
    await service.uploadPhoto(scope, "a", png);
    expect(prisma.table.updateMany.mock.calls[0][0].data.viewPhotoUrl).toMatch(
      /^uploads\/table-views\/t1-.+\.webp$/,
    );
    await expect(
      service.uploadPhoto(scope, "a", Buffer.from("<svg/>")),
    ).rejects.toThrow(BadRequestException);
    prisma.table.findFirst.mockResolvedValue(null);
    await expect(service.uploadPhoto(scope, "x", png)).rejects.toThrow(
      NotFoundException,
    );
  });
});
