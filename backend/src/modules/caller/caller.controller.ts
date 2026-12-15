import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Query,
  RawBodyRequest,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { Request } from "express";
import { randomUUID } from "node:crypto";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { Roles } from "../auth/decorators/roles.decorator";
import { UserRole } from "../../common/constants/roles.enum";
import { RequiresIntegration } from "../subscriptions/decorators/requires-integration.decorator";
import { Public } from "../auth/decorators/public.decorator";
import { CallerService } from "./caller.service";
import { MockCallerProvider } from "./adapters/mock-caller.provider";
import { CallerProviderRegistry } from "./caller-provider.registry";
import { CallerSettingsService } from "./caller-settings.service";
import { parseLooseCallerPayload } from "./caller-hook.parser";
import { PrismaService } from "../../prisma/prisma.service";
import { LocalCallDto, LinkCallOrderDto } from "./dto/caller.dto";

@ApiTags("Caller")
@Controller("v1/caller")
export class CallerController {
  constructor(
    private readonly caller: CallerService,
    private readonly mockProvider: MockCallerProvider,
    private readonly registry: CallerProviderRegistry,
    private readonly settings: CallerSettingsService,
    private readonly prisma: PrismaService,
  ) {}

  // ── URL-token webhook (cloud PBX "call this URL when the phone rings") ──
  //
  // Most Turkish cloud PBXs can hit a URL on each ring but don't sign the
  // request, so the per-tenant secret travels in the path. GET or POST,
  // query/JSON/form all accepted; the parser reads the common field names.
  // Same tight throttle as the signed webhook.
  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get("hook/:tenantId/:token")
  hookGet(
    @Param("tenantId") tenantId: string,
    @Param("token") token: string,
    @Req() req: Request,
  ) {
    return this.handleHook(tenantId, token, req.query, undefined);
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post("hook/:tenantId/:token")
  @HttpCode(200)
  hookPost(
    @Param("tenantId") tenantId: string,
    @Param("token") token: string,
    @Req() req: Request,
  ) {
    return this.handleHook(tenantId, token, req.query, req.body);
  }

  private async handleHook(
    tenantId: string,
    token: string,
    query: Record<string, unknown>,
    body: unknown,
  ) {
    if (!(await this.settings.verify(tenantId, token))) {
      // Same answer for unknown tenant and wrong token: no enumeration.
      throw new NotFoundException();
    }
    const ev = parseLooseCallerPayload("pbx", query, body);
    if (!ev) return { ingested: 0 };
    await this.caller.ingest(tenantId, ev);
    return { ingested: 1 };
  }

  // ── Settings (ADMIN) ──
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @RequiresIntegration("caller")
  @ApiBearerAuth()
  @Get("settings")
  @ApiOperation({ summary: "Whether the caller webhook URL is set up" })
  getSettings(@Req() req: any) {
    return this.settings.getStatus(req.user.tenantId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @RequiresIntegration("caller")
  @ApiBearerAuth()
  @Post("settings/rotate")
  @ApiOperation({
    summary: "Create (or replace) the caller webhook URL token. Shown once.",
  })
  rotate(@Req() req: any) {
    return this.settings.rotate(req.user.tenantId);
  }

  // ── Calls reported by a device on the restaurant's own computer ──
  // (a USB caller-ID box read by the desktop app) and the admin "test call"
  // button. Authenticated per tenant, so it is safe in production, unlike
  // the mock webhook.
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER)
  @RequiresIntegration("caller")
  @ApiBearerAuth()
  @Post("local-call")
  @ApiOperation({ summary: "Report a call seen by a local caller-ID device" })
  async localCall(@Req() req: any, @Body() dto: LocalCallDto) {
    const ev = parseLooseCallerPayload(
      dto.test ? "test" : "desktop",
      undefined,
      {
        caller: dto.phone,
        event: dto.kind,
        // A test call gets its own id so two tests a minute apart both pop.
        uniqueid: dto.callId ?? (dto.test ? randomUUID() : undefined),
      },
    );
    if (!ev) throw new BadRequestException("A valid phone number is needed");
    const row = await this.caller.ingest(req.user.tenantId, ev);
    return { ingested: row ? 1 : 0 };
  }

  // ── Back-link: the order taken on this call ──
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER)
  @RequiresIntegration("caller")
  @ApiBearerAuth()
  @Post("events/:id/order")
  @ApiOperation({ summary: "Link the order taken on this call" })
  async linkOrder(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: LinkCallOrderDto,
  ) {
    const tenantId = req.user.tenantId;
    const order = await this.prisma.order.findFirst({
      where: { id: dto.orderId, tenantId },
      select: { id: true },
    });
    if (!order) throw new NotFoundException("Order not found");
    const res = await this.prisma.callerEvent.updateMany({
      where: { id, tenantId },
      data: { orderId: order.id, agentUserId: req.user.id ?? null },
    });
    if (res.count === 0) throw new NotFoundException("Call not found");
    return { linked: true };
  }

  // v2.8.88: ADMIN/MANAGER only. The caller feed exposes inbound phone
  // numbers + matched customer profiles — PII that should not be open
  // to WAITER/KITCHEN. v2.8.90 adds @RequiresIntegration('caller') so
  // tenants who never bought the caller_id_integration add-on don't
  // see a sidebar entry advertising a feature they can't use, and the
  // backend mirrors the gate (defence in depth). The provider webhook
  // below stays @Public (it's HMAC-signed by the adapter).
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @RequiresIntegration("caller")
  @ApiBearerAuth()
  @Get("recent")
  @ApiOperation({
    summary: "Last N caller events for the tenant — drives the calls feed UI",
  })
  recent(@Req() req: any, @Query("limit") limit?: string) {
    return this.caller.listRecent(
      req.user.tenantId,
      limit ? parseInt(limit, 10) : 50,
    );
  }

  // Webhook receiver. Path includes the provider so we route to the right
  // adapter; tenant resolution happens via the URL param (the provider hands
  // out one webhook URL per tenant).
  //
  // The `mock` provider exists for CI + the dashboard "send test call"
  // button on dev/staging. Its parseWebhook ignores the x-signature
  // header — leaving the route reachable in prod lets any public caller
  // inject fabricated caller events into any tenant's feed just by
  // guessing tenant ids.
  //
  // v2.8.93 — the ALLOW_MOCK_CALLER_IN_PROD escape hatch is removed.
  // An accidentally-flipped env var should not be the difference
  // between "mock disabled" and "anyone can spoof any caller". If the
  // QA team needs synthetic calls in a prod-like env they should run
  // them against staging (NODE_ENV != production) or build a
  // SuperAdmin-authenticated test-event endpoint that bypasses the
  // public webhook surface entirely.
  // v2.8.94 — tight throttle. Pre-fix this was @Public with no rate
  // limit, so even though real providers HMAC-sign their callbacks an
  // attacker could spam the endpoint with random (providerId, tenantId)
  // pairs to enumerate live tenants by response-timing or to burn
  // adapter CPU on signature verification. 30/min is comfortably above
  // the busiest real-call rate while killing any practical brute-force.
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post("webhooks/:providerId/:tenantId")
  @ApiOperation({
    summary: "Provider-side webhook ingest. Signature verified by the adapter.",
  })
  async webhook(
    @Param("providerId") providerId: string,
    @Param("tenantId") tenantId: string,
    @Headers("x-signature") signature: string,
    @Headers("x-timestamp") timestamp: string,
    @Req() req: RawBodyRequest<Request>,
  ) {
    const raw = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
    let events: any[] = [];
    if (providerId === "mock") {
      if (process.env.NODE_ENV === "production") {
        throw new ForbiddenException(
          "Mock caller webhook is disabled in production.",
        );
      }
      events = await this.mockProvider.parseWebhook(signature, raw);
    } else {
      // Generic HMAC path: the registry selects a configured signature-
      // verifying adapter by providerId and binds it to this tenant +
      // timestamp. Unknown providers resolve to null → events=[] no-op
      // (forward-compatible, same as the previous stub). The adapter
      // verifies the signature + timestamp freshness before any ingest.
      const provider = this.registry.resolve(providerId, {
        tenantId,
        timestamp,
      });
      events = provider ? await provider.parseWebhook(signature, raw) : [];
    }
    for (const ev of events) {
      await this.caller.ingest(tenantId, ev);
    }
    return { ingested: events.length };
  }
}
