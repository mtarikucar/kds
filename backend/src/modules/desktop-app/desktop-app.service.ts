import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { CreateReleaseDto } from "./dto/create-release.dto";
import { UpdateReleaseDto } from "./dto/update-release.dto";
import { UpdateManifestDto, PlatformManifest } from "./dto/update-manifest.dto";

@Injectable()
export class DesktopAppService {
  private readonly logger = new Logger(DesktopAppService.name);

  constructor(private prisma: PrismaService) {}

  /**
   * Create a new desktop release
   */
  async create(createReleaseDto: CreateReleaseDto) {
    // Check if version already exists
    const existing = await this.prisma.desktopRelease.findUnique({
      where: { version: createReleaseDto.version },
    });

    if (existing) {
      throw new BadRequestException(
        `Release version ${createReleaseDto.version} already exists`,
      );
    }

    const release = await this.prisma.desktopRelease.create({
      data: {
        ...createReleaseDto,
        updatedAt: new Date(),
      },
    });

    this.logger.log(`Created desktop release: ${release.version}`);
    return release;
  }

  /**
   * Get all releases (admin)
   */
  async findAll() {
    return this.prisma.desktopRelease.findMany({
      orderBy: { pubDate: "desc" },
    });
  }

  /**
   * Get published releases only (public)
   */
  async findPublished() {
    return this.prisma.desktopRelease.findMany({
      where: { published: true },
      orderBy: { pubDate: "desc" },
    });
  }

  /**
   * Get latest published release.
   *
   * CI publishes Windows and Linux even when no macOS build could be made, so
   * the macOS links then come from the newest release that has them.
   */
  async findLatest() {
    const release = await this.prisma.desktopRelease.findFirst({
      where: { published: true },
      orderBy: { pubDate: "desc" },
    });

    if (!release) {
      throw new NotFoundException("No published releases found");
    }

    if (release.macArmUrl) {
      return release;
    }
    const mac = await this.prisma.desktopRelease.findFirst({
      where: { published: true, macArmUrl: { not: null } },
      orderBy: { pubDate: "desc" },
    });
    if (!mac) {
      return release;
    }
    return {
      ...release,
      macArmUrl: mac.macArmUrl,
      macArmSignature: mac.macArmSignature,
      macIntelUrl: mac.macIntelUrl,
      macIntelSignature: mac.macIntelSignature,
    };
  }

  /**
   * Get release by ID
   */
  async findOne(id: string) {
    const release = await this.prisma.desktopRelease.findUnique({
      where: { id },
    });

    if (!release) {
      throw new NotFoundException(`Release with ID ${id} not found`);
    }

    return release;
  }

  /**
   * Get release by version
   */
  async findByVersion(version: string) {
    const release = await this.prisma.desktopRelease.findUnique({
      where: { version },
    });

    if (!release) {
      throw new NotFoundException(`Release version ${version} not found`);
    }

    return release;
  }

  /**
   * Update a release
   */
  async update(id: string, updateReleaseDto: UpdateReleaseDto) {
    await this.findOne(id); // Check if exists

    const updated = await this.prisma.desktopRelease.update({
      where: { id },
      data: {
        ...updateReleaseDto,
        updatedAt: new Date(),
      },
    });

    this.logger.log(`Updated desktop release: ${updated.version}`);
    return updated;
  }

  /**
   * Publish a release
   */
  async publish(id: string) {
    const release = await this.findOne(id);

    if (release.published) {
      throw new BadRequestException("Release is already published");
    }

    const updated = await this.prisma.desktopRelease.update({
      where: { id },
      data: {
        published: true,
        pubDate: new Date(),
        updatedAt: new Date(),
      },
    });

    this.logger.log(`Published desktop release: ${updated.version}`);
    return updated;
  }

  /**
   * Unpublish a release
   */
  async unpublish(id: string) {
    const release = await this.findOne(id);

    if (!release.published) {
      throw new BadRequestException("Release is not published");
    }

    const updated = await this.prisma.desktopRelease.update({
      where: { id },
      data: {
        published: false,
        updatedAt: new Date(),
      },
    });

    this.logger.log(`Unpublished desktop release: ${updated.version}`);
    return updated;
  }

  /**
   * Delete a release
   */
  async remove(id: string) {
    await this.findOne(id); // Check if exists

    await this.prisma.desktopRelease.delete({
      where: { id },
    });

    this.logger.log(`Deleted desktop release: ${id}`);
    return { message: "Release deleted successfully" };
  }

  /**
   * Track download for analytics
   */
  async trackDownload(version: string, platform: string) {
    try {
      await this.prisma.desktopRelease.update({
        where: { version },
        data: {
          downloadCount: {
            increment: 1,
          },
        },
      });

      this.logger.log(`Tracked download: ${version} - ${platform}`);
    } catch (error) {
      // Don't throw error for tracking - just log
      this.logger.warn(`Failed to track download: ${error.message}`);
    }
  }

  /**
   * Check for updates (Tauri updater endpoint)
   * Returns update manifest if newer version available
   */
  async checkForUpdates(
    platform: string,
    currentVersion: string,
  ): Promise<UpdateManifestDto | null> {
    // Latest published release. A Mac asks for the latest one that has a
    // macOS build: a release can go out without it (see findLatest).
    const platformKey = this.normalizePlatform(platform);
    const macFilter =
      platformKey === "darwin-aarch64"
        ? { macArmUrl: { not: null } }
        : platformKey === "darwin-x86_64"
          ? { macIntelUrl: { not: null } }
          : {};
    const latestRelease = await this.prisma.desktopRelease.findFirst({
      where: { published: true, ...macFilter },
      orderBy: { pubDate: "desc" },
    });

    if (!latestRelease) {
      return null;
    }

    // Compare versions (simple string comparison for now)
    // In production, use semver library for proper comparison
    if (this.compareVersions(latestRelease.version, currentVersion) <= 0) {
      // No update available (current version is same or newer)
      return null;
    }

    // Build platform manifests.
    //
    // SECURITY: the Tauri auto-updater only installs a binary whose
    // minisign signature verifies against the pinned pubkey. A platform
    // that has a download URL but NO signature is therefore not
    // installable — and silently emitting such a half-populated entry
    // would, at best, hand the client an unverifiable binary. Each
    // platform is evaluated explicitly: a URL without a (non-empty)
    // signature is treated as not-updatable and logged, never dropped
    // silently.
    const platforms: UpdateManifestDto["platforms"] = {};

    const candidates: Array<{
      key: keyof UpdateManifestDto["platforms"];
      url: string | null;
      signature: string | null;
    }> = [
      {
        key: "windows-x86_64",
        url: latestRelease.windowsUrl,
        signature: latestRelease.windowsSignature,
      },
      {
        key: "darwin-aarch64",
        url: latestRelease.macArmUrl,
        signature: latestRelease.macArmSignature,
      },
      {
        key: "darwin-x86_64",
        url: latestRelease.macIntelUrl,
        signature: latestRelease.macIntelSignature,
      },
      {
        key: "linux-x86_64",
        url: latestRelease.linuxUrl,
        signature: latestRelease.linuxSignature,
      },
    ];

    for (const { key, url, signature } of candidates) {
      if (!url) {
        // Platform simply not built for this release — nothing to serve.
        continue;
      }

      const hasSignature =
        typeof signature === "string" && signature.trim().length > 0;
      if (!hasSignature) {
        // A binary URL exists but is unsigned: explicitly not-updatable.
        this.logger.warn(
          `Release ${latestRelease.version} has a binary URL for ${key} ` +
            `but no signature — treating ${key} as not-updatable ` +
            `(unsigned binaries are never served to the auto-updater).`,
        );
        continue;
      }

      platforms[key] = { url, signature };
    }

    // Check if requested platform is available
    if (!platforms[platformKey]) {
      this.logger.warn(
        `Platform ${platform} not available for version ${latestRelease.version}`,
      );
      return null;
    }

    const manifest: UpdateManifestDto = {
      version: latestRelease.version,
      notes: latestRelease.releaseNotes,
      pub_date: latestRelease.pubDate.toISOString(),
      platforms,
    };

    return manifest;
  }

  /**
   * Numeric-only semver comparison.
   * Handles "major.minor.patch" correctly but does NOT support pre-release
   * tags (e.g. "1.0.0-beta.1"). Sufficient for admin-controlled release versions.
   */
  private compareVersions(v1: string, v2: string): number {
    const toParts = (v: string) =>
      v
        .replace(/^v/, "")
        .split(".")
        .map((part) => {
          const n = parseInt(part, 10);
          return Number.isNaN(n) ? 0 : n;
        });
    const parts1 = toParts(v1);
    const parts2 = toParts(v2);

    for (let i = 0; i < Math.max(parts1.length, parts2.length); i++) {
      const p1 = parts1[i] ?? 0;
      const p2 = parts2[i] ?? 0;
      if (p1 > p2) return 1;
      if (p1 < p2) return -1;
    }
    return 0;
  }

  /**
   * Normalize platform name for Tauri
   */
  private normalizePlatform(platform: string): string {
    // Tauri sends platform like: windows-x86_64, darwin-aarch64, linux-x86_64
    return platform.toLowerCase();
  }
}
