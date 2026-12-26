import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomUUID } from "crypto";
import * as fs from "fs/promises";
import * as path from "path";
import sharp from "sharp";
import { constants, gunzipSync } from "zlib";
import { PrismaService } from "../../../prisma/prisma.service";
import { BranchScope, branchScope } from "../../../common/scoping/branch-scope";
import { ScanSpotDto, UpdateVenueScanDto } from "../dto/venue-scan.dto";
import { ReservationAvailabilityService } from "./reservation-availability.service";
import { ReservationSettingsService } from "./reservation-settings.service";

/** The web server in front takes 25 MB a request, form around it included. */
export const MAX_SCAN_BYTES = 24 * 1024 * 1024;
/** More than this and a phone cannot draw it. */
export const MAX_SPLATS = 3_000_000;

const SPZ_MAGIC = 0x5053474e;
const PHOTO_FORMATS = new Set(["jpeg", "png", "webp"]);

/** Number of splats in an .spz file; throws when it is something else. */
export function readSpz(file: Buffer): number {
  let head: Buffer;
  try {
    // Only the header: the start of the file is enough, however it unpacks.
    head = gunzipSync(file.subarray(0, 1024), {
      finishFlush: constants.Z_SYNC_FLUSH,
    });
  } catch {
    throw new BadRequestException("Invalid 3D scan file");
  }
  if (head.length < 16 || head.readUInt32LE(0) !== SPZ_MAGIC)
    throw new BadRequestException("Invalid 3D scan file");
  const splats = head.readUInt32LE(8);
  if (splats < 1 || splats > MAX_SPLATS)
    throw new BadRequestException("3D scan is empty or too detailed");
  return splats;
}

/**
 * What a guest sees of a restaurant while picking a table: the floor plan it
 * already has, a 3D scan of the real place and photos of the view from its
 * tables. The restaurant's side is branch-scoped; the public side gives out
 * nothing about bookings, orders or money.
 */
@Injectable()
export class VenueViewService {
  private readonly logger = new Logger(VenueViewService.name);
  private readonly uploads = path.resolve(process.cwd(), "uploads");

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: ReservationSettingsService,
    private readonly availability: ReservationAvailabilityService,
  ) {}

  async get(scope: BranchScope) {
    const [scan, tables] = await Promise.all([
      this.prisma.venueScan.findFirst({ where: { ...branchScope(scope) } }),
      this.prisma.table.findMany({
        where: { ...branchScope(scope) },
        orderBy: { number: "asc" },
        select: {
          id: true,
          number: true,
          capacity: true,
          viewPhotoUrl: true,
          zone: { select: { name: true } },
        },
      }),
    ]);
    return {
      scan: scan && this.shape(scan, new Set(tables.map((t) => t.id))),
      tables: tables.map(({ zone, ...t }) => ({
        ...t,
        zoneName: zone?.name ?? null,
      })),
    };
  }

  async uploadScan(scope: BranchScope, file: Buffer) {
    const splats = readSpz(file);
    const old = await this.prisma.venueScan.findFirst({
      where: { ...branchScope(scope) },
    });
    const fileUrl = await this.store("venue-scans", scope, "spz", file);
    // Another scan is another space: places marked in the old one mean nothing.
    const fresh = {
      fileUrl,
      sizeBytes: file.length,
      splats,
      flipped: false,
      start: Prisma.DbNull,
      spots: [],
      isPublished: false,
    };
    try {
      await this.prisma.venueScan.upsert({
        where: { branchId: scope.branchId },
        create: {
          ...fresh,
          tenantId: scope.tenantId,
          branchId: scope.branchId,
        },
        update: fresh,
      });
    } catch (e) {
      await this.remove(fileUrl);
      throw e;
    }
    await this.remove(old?.fileUrl);
    return this.get(scope);
  }

  async updateScan(scope: BranchScope, dto: UpdateVenueScanDto) {
    if (dto.spots) {
      const ids = [...new Set(dto.spots.map((s) => s.tableId))];
      const known = await this.prisma.table.count({
        where: { id: { in: ids }, ...branchScope(scope) },
      });
      if (known !== dto.spots.length)
        throw new BadRequestException("Unknown or repeated table");
    }
    const { count } = await this.prisma.venueScan.updateMany({
      where: { ...branchScope(scope) },
      data: {
        ...(dto.flipped !== undefined && { flipped: dto.flipped }),
        ...(dto.isPublished !== undefined && { isPublished: dto.isPublished }),
        ...(dto.start !== undefined && {
          start: dto.start
            ? ({ ...dto.start } as Prisma.InputJsonObject)
            : Prisma.DbNull,
        }),
        ...(dto.spots && {
          spots: dto.spots.map(({ tableId, at, view }) => ({
            tableId,
            at,
            ...(view && { view: { eye: view.eye, aim: view.aim } }),
          })),
        }),
      },
    });
    if (!count) throw new NotFoundException("No 3D scan in this branch");
    return this.get(scope);
  }

  async deleteScan(scope: BranchScope) {
    const old = await this.prisma.venueScan.findFirst({
      where: { ...branchScope(scope) },
    });
    await this.prisma.venueScan.deleteMany({
      where: { ...branchScope(scope) },
    });
    await this.remove(old?.fileUrl);
    return this.get(scope);
  }

  async uploadPhoto(scope: BranchScope, tableId: string, file: Buffer) {
    const table = await this.table(scope, tableId);
    let photo: Buffer;
    try {
      const picture = sharp(file, { failOn: "error" });
      const { format } = await picture.metadata();
      if (!format || !PHOTO_FORMATS.has(format)) throw new Error("format");
      // A panorama is wide and low, a 360 photo twice as wide as high.
      photo = await picture
        .rotate()
        .resize(4096, 2048, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer();
    } catch {
      throw new BadRequestException(
        "Invalid file type. Only JPEG, PNG, and WebP are allowed",
      );
    }
    const viewPhotoUrl = await this.store("table-views", scope, "webp", photo);
    await this.prisma.table.updateMany({
      where: { id: tableId, ...branchScope(scope) },
      data: { viewPhotoUrl },
    });
    await this.remove(table.viewPhotoUrl);
    return this.get(scope);
  }

  async deletePhoto(scope: BranchScope, tableId: string) {
    const table = await this.table(scope, tableId);
    await this.prisma.table.updateMany({
      where: { id: tableId, ...branchScope(scope) },
      data: { viewPhotoUrl: null },
    });
    await this.remove(table.viewPhotoUrl);
    return this.get(scope);
  }

  /** The anonymous side. Which tables are free is asked separately, per time. */
  async publicVenue(tenantId: string, branchId?: string) {
    const settings = await this.settings.getPublicSettings(tenantId);
    if (!settings.isEnabled || !settings.tablePicker3d)
      return { zones: [], scan: null, photos: {} };
    const branch = await this.availability.resolvePublicBranchId(
      tenantId,
      branchId,
    );
    const where = { tenantId, branchId: branch };
    const [zones, tables, scan] = await Promise.all([
      this.prisma.floorZone.findMany({
        where,
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          name: true,
          sortOrder: true,
          kind: true,
          canvasWidth: true,
          canvasHeight: true,
          gridSize: true,
          unitsPerMeter: true,
          level: true,
          wallHeight: true,
          originX: true,
          originY: true,
          theme: true,
          elements: {
            orderBy: { zIndex: "asc" },
            select: {
              id: true,
              type: true,
              x: true,
              y: true,
              width: true,
              height: true,
              rotation: true,
              points: true,
              style: true,
              label: true,
              zIndex: true,
              zoneId: true,
            },
          },
        },
      }),
      this.prisma.table.findMany({
        where,
        orderBy: { number: "asc" },
        select: {
          id: true,
          number: true,
          capacity: true,
          zoneId: true,
          posX: true,
          posY: true,
          width: true,
          height: true,
          rotation: true,
          shape: true,
          viewPhotoUrl: true,
        },
      }),
      this.prisma.venueScan.findFirst({
        where: { ...where, isPublished: true },
      }),
    ]);
    const shown = scan && this.shape(scan, new Set(tables.map((t) => t.id)));
    return {
      zones: zones
        .map((z) => ({
          ...z,
          tables: tables
            .filter((t) => t.zoneId === z.id)
            .map(({ shape, viewPhotoUrl: _photo, ...t }) => ({
              ...t,
              tableShape: shape,
            })),
        }))
        // An area without a table (a store room, an office) is nobody's business.
        .filter((z) => z.tables.length > 0),
      scan: shown && {
        fileUrl: shown.fileUrl,
        sizeBytes: shown.sizeBytes,
        flipped: shown.flipped,
        start: shown.start,
        spots: shown.spots,
      },
      photos: Object.fromEntries(
        tables
          .filter((t) => t.viewPhotoUrl)
          .map((t) => [t.id, t.viewPhotoUrl as string]),
      ),
    };
  }

  /** Marks of tables that were deleted since do not go out. */
  private shape(
    scan: Prisma.VenueScanGetPayload<object>,
    tables: ReadonlySet<string>,
  ) {
    const { fileUrl, sizeBytes, splats, flipped, start, isPublished } = scan;
    const spots = scan.spots as unknown as ScanSpotDto[];
    return {
      fileUrl,
      sizeBytes,
      splats,
      flipped,
      start,
      isPublished,
      spots: spots.filter((s) => tables.has(s.tableId)),
    };
  }

  private async table(scope: BranchScope, id: string) {
    const table = await this.prisma.table.findFirst({
      where: { id, ...branchScope(scope) },
      select: { viewPhotoUrl: true },
    });
    if (!table) throw new NotFoundException("Table not found");
    return table;
  }

  /** Every upload gets a name of its own, so browsers never show an old one. */
  private async store(
    folder: "venue-scans" | "table-views",
    scope: BranchScope,
    ending: string,
    file: Buffer,
  ): Promise<string> {
    const name = `${scope.tenantId}-${randomUUID()}.${ending}`;
    await fs.mkdir(path.join(this.uploads, folder), { recursive: true });
    await fs.writeFile(path.join(this.uploads, folder, name), file);
    return `uploads/${folder}/${name}`;
  }

  private async remove(url: string | null | undefined) {
    if (!url) return;
    const [, folder, name] = url.split("/");
    try {
      await fs.unlink(path.join(this.uploads, folder, path.basename(name)));
    } catch (e: any) {
      this.logger.warn(`Could not delete ${url}: ${e?.message ?? e}`);
    }
  }
}
