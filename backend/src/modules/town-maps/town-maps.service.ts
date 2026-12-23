import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { TownMap } from "@prisma/client";
import * as Sentry from "@sentry/node";
import { promisify } from "util";
import { gzip } from "zlib";
import { withAdvisoryLock } from "../../common/scheduling/advisory-lock";
import { PrismaService } from "../../prisma/prisma.service";
import { compose, type TownFile } from "./compose";
import { heightsAround, mapAround, type Place } from "./open-map";

const zip = promisify(gzip);

/** Count this up when `compose` got better: every map made before is made again. */
const MAKER = 1;
/** Metres from the venue to the rim of its neighbourhood. The map is read a little further, so that nothing is missing at the rim. */
const RADIUS = 600;
/** Fewer houses than that look like a mistake. */
const LEAST_HOUSES = 20;
/** Streets and houses change: so long a map is good. */
const GOOD_FOR_MS = 180 * 24 * 3600_000;
/** What nobody has a venue at any more is kept that long. */
const KEPT_FOR_MS = 30 * 24 * 3600_000;
/** Reading the open map must be done by then. */
const DEADLINE_MS = 40_000;
/** Minutes until the next attempt, longer after each failure in a row. */
const PAUSES = [1, 5, 30, 6 * 60, 24 * 60];
/** So many places may wait at a time, and so many are made in one hour ahead of time. */
const [MOST_WAITING, MOST_PER_HOUR] = [20, 40];

/** What there is for a place; the file is gzipped JSON. */
export type TownMapAnswer =
  | { state: "ready"; file: Uint8Array; tag: string }
  | { state: "making" }
  | { state: "none" };

type Located = { latitude: number | null; longitude: number | null };
type Made = Pick<TownMap, "madeBy" | "madeAt" | "nextTry">;

const placeOf = ({ latitude, longitude }: Located): string | null =>
  latitude === null || longitude === null
    ? null
    : `${latitude.toFixed(5)},${longitude.toFixed(5)}`;

/** Does this place need a map, or a newer one, and may one be made now? */
function isDue(map: Made | null | undefined, now = Date.now()): boolean {
  if (!map) return true;
  if (map.nextTry && map.nextTry.getTime() > now) return false;
  return (
    map.madeBy < MAKER ||
    !map.madeAt ||
    now - map.madeAt.getTime() > GOOD_FOR_MS
  );
}

/**
 * The neighbourhoods the web app flies through on its way to a venue. A map is
 * made once per place, within a second or two, and then kept in the database.
 */
@Injectable()
export class TownMapsService {
  private readonly logger = new Logger(TownMapsService.name);
  /** Places whose map is being made, or waits for that: one after the other. */
  private readonly orders = new Map<string, Promise<void>>();
  private last: Promise<void> = Promise.resolve();

  constructor(private readonly prisma: PrismaService) {}

  /** The map around a venue of the tenant. Where there is none yet, asking for it gets it made. */
  async around(tenantId: string, at: Place): Promise<TownMapAnswer> {
    const place = placeOf({ latitude: at.lat, longitude: at.lng })!;
    if (!(await this.venuesOf(tenantId)).includes(place))
      throw new NotFoundException("No venue there");
    const map = await this.prisma.townMap.findUnique({ where: { place } });
    if (isDue(map)) void this.order(place);
    // An old one will do until the new one is ready.
    if (map?.file)
      return {
        state: "ready",
        file: map.file,
        tag: `${map.madeBy}-${map.madeAt?.getTime().toString(36)}`,
      };
    return { state: this.orders.has(place) ? "making" : "none" };
  }

  /** Makes the maps nobody has asked for yet, so that the first flight need not wait. */
  @Cron("23 * * * *", { name: "town-maps-prepare" })
  async prepare(): Promise<void> {
    await withAdvisoryLock(
      this.prisma,
      "town-maps.prepare",
      async () => {
        try {
          await this.prepareAll();
        } catch (e) {
          this.logger.warn(`prepare failed: ${(e as Error).message}`);
        }
      },
      this.logger,
    );
  }

  private async prepareAll() {
    const located = { latitude: { not: null }, longitude: { not: null } };
    const select = { latitude: true, longitude: true };
    const [branches, tenants, maps] = await Promise.all([
      this.prisma.branch.findMany({
        where: { status: "active", tenant: { status: "ACTIVE" }, ...located },
        select,
      }),
      this.prisma.tenant.findMany({
        where: { status: "ACTIVE", ...located },
        select,
      }),
      this.prisma.townMap.findMany({
        select: {
          place: true,
          madeBy: true,
          madeAt: true,
          nextTry: true,
          createdAt: true,
        },
      }),
    ]);
    const venues = new Set([...branches, ...tenants].map(placeOf));
    venues.delete(null);
    const known = new Map(maps.map((m) => [m.place, m]));
    const due = [...venues].filter((p) => isDue(known.get(p!)));
    for (const place of due.slice(0, MOST_PER_HOUR)) await this.order(place!);

    const old = Date.now() - KEPT_FOR_MS;
    const left = maps
      .filter((m) => !venues.has(m.place) && m.createdAt.getTime() < old)
      .map((m) => m.place);
    if (left.length)
      await this.prisma.townMap.deleteMany({ where: { place: { in: left } } });
  }

  /** Every place the tenant has a venue at. */
  private async venuesOf(tenantId: string): Promise<(string | null)[]> {
    const select = { latitude: true, longitude: true };
    const [branches, tenant] = await Promise.all([
      this.prisma.branch.findMany({ where: { tenantId }, select }),
      this.prisma.tenant.findUnique({ where: { id: tenantId }, select }),
    ]);
    return [...branches, ...(tenant ? [tenant] : [])].map(placeOf);
  }

  /** Gets a map made, unless too many wait already. Never fails: what goes wrong is written down. */
  private order(place: string): Promise<void> {
    const running = this.orders.get(place);
    if (running) return running;
    if (this.orders.size >= MOST_WAITING) return Promise.resolve();
    const done = this.last
      .then(() => this.make(place))
      .catch((e) => this.putOff(place, e as Error))
      .catch((e) => this.logger.error(`${place}: ${(e as Error).message}`))
      .finally(() => this.orders.delete(place));
    this.orders.set(place, done);
    this.last = done;
    return done;
  }

  private async make(place: string) {
    const [lat, lng] = place.split(",").map(Number);
    const signal = AbortSignal.timeout(DEADLINE_MS);
    const [{ release, layers }, heights] = await Promise.all([
      mapAround({ lat, lng }, RADIUS + 150, signal),
      heightsAround({ lat, lng }, RADIUS + 40, signal),
    ]);
    const town = await inTurns(compose(layers, heights, RADIUS));
    const houses = town.houses.length;
    const file =
      houses < LEAST_HOUSES
        ? null
        : new Uint8Array(await zip(JSON.stringify(town)));
    const made = {
      file,
      houses,
      release,
      madeBy: MAKER,
      madeAt: new Date(),
      tries: 0,
      nextTry: null,
    };
    await this.prisma.townMap.upsert({
      where: { place },
      create: { place, ...made },
      update: made,
    });
    this.logger.log(
      `map around ${place}: ${houses} houses, ${file?.length ?? 0} bytes`,
    );
  }

  private async putOff(place: string, { message }: Error) {
    const map = await this.prisma.townMap.findUnique({
      where: { place },
      select: { tries: true },
    });
    const tries = map?.tries ?? 0;
    const minutes = PAUSES[Math.min(tries, PAUSES.length - 1)];
    const later = {
      tries: tries + 1,
      nextTry: new Date(Date.now() + minutes * 60_000),
    };
    await this.prisma.townMap.upsert({
      where: { place },
      create: { place, ...later },
      update: later,
    });
    this.logger.warn(
      `no map around ${place}, next attempt in ${minutes} min: ${message}`,
    );
    // Once is bad luck. After that somebody should look: without a map nobody flies, and nobody complains.
    if (tries === 1)
      Sentry.captureMessage("TOWN_MAP_NOT_MADE", {
        level: "warning",
        tags: { event: "TOWN_MAP_NOT_MADE" },
        extra: { reason: message },
      });
  }
}

/** Does work that comes in steps, and lets requests be answered between them. */
async function inTurns(work: Generator<void, TownFile>): Promise<TownFile> {
  for (;;) {
    const { done, value } = work.next();
    if (done) return value;
    await new Promise((next) => setImmediate(next));
  }
}
