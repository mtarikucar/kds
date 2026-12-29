import {
  Controller,
  Get,
  Header,
  Logger,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { Request, Response } from "express";
import { Public } from "../auth/decorators/public.decorator";
import { SkipBranchScope } from "../auth/decorators/skip-branch-scope.decorator";
import { AssistantClientsService } from "./assistant-clients.service";
import { AssistantConnectionsService } from "./assistant-connections.service";
import {
  authorizationServerMetadata,
  consentUrl,
  protectedResourceMetadata,
} from "./mcp.constants";
import { OAuthError } from "./oauth-error";

/**
 * An assistant's servers connect all of their users from a handful of
 * addresses, so these are per-address limits for a crowd, not for a person.
 */
const CROWD = {
  short: { limit: 30, ttl: 1000 },
  medium: { limit: 150, ttl: 10_000 },
  long: { limit: 600, ttl: 60_000 },
  default: { limit: 600, ttl: 60_000 },
};

/** The OAuth 2.1 server assistants use to get access. See mcp.constants.ts. */
@ApiExcludeController()
@Controller("oauth")
export class OAuthController {
  private readonly logger = new Logger(OAuthController.name);

  constructor(
    private readonly clients: AssistantClientsService,
    private readonly connections: AssistantConnectionsService,
  ) {}

  @Get("authorization-server")
  @Public()
  @SkipBranchScope()
  @Header("Access-Control-Allow-Origin", "*")
  authorizationServer() {
    return authorizationServerMetadata();
  }

  @Get("protected-resource")
  @Public()
  @SkipBranchScope()
  @Header("Access-Control-Allow-Origin", "*")
  protectedResource() {
    return protectedResourceMetadata();
  }

  @Post("register")
  @Public()
  @SkipBranchScope()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  register(@Req() req: Request, @Res() res: Response) {
    return this.answer(res, 201, () => this.clients.register(req.body));
  }

  /** Opened in the user's browser; hands over to the consent page. */
  @Get("authorize")
  @Public()
  @SkipBranchScope()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async authorize(@Req() req: Request, @Res() res: Response) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    try {
      const next = await this.connections.begin(req.query);
      res.redirect(
        "redirect" in next
          ? next.redirect
          : consentUrl({ request: next.requestId }),
      );
    } catch (e) {
      if (!(e instanceof OAuthError)) throw e;
      this.logger.warn(`authorize refused: ${e.code} ${e.message}`);
      res.redirect(consentUrl({ error: e.code }));
    }
  }

  @Post("token")
  @Public()
  @SkipBranchScope()
  @Throttle(CROWD)
  token(@Req() req: Request, @Res() res: Response) {
    const body = req.body ?? {};
    return this.answer(res, 200, () => {
      if (body.grant_type === "authorization_code") {
        return this.connections.exchangeCode(body);
      }
      if (body.grant_type === "refresh_token") {
        return this.connections.refresh(body);
      }
      throw new OAuthError("unsupported_grant_type", "Unknown grant_type");
    });
  }

  @Post("revoke")
  @Public()
  @SkipBranchScope()
  @Throttle(CROWD)
  revoke(@Req() req: Request, @Res() res: Response) {
    return this.answer(res, 200, async () => {
      await this.connections.revokeToken(req.body?.token);
      return {};
    });
  }

  /** OAuth's own error body; our usual one means nothing to these clients. */
  private async answer(
    res: Response,
    status: number,
    run: () => Promise<object>,
  ) {
    res.setHeader("Cache-Control", "no-store");
    try {
      res.status(status).json(await run());
    } catch (e) {
      if (!(e instanceof OAuthError)) throw e;
      res.status(e.status).json(e.toJSON());
    }
  }
}
