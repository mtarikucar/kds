import { Module } from "@nestjs/common";
import { PrismaModule } from "../../prisma/prisma.module";
import { AuthModule } from "../auth/auth.module";
import { AssistantClientsService } from "./assistant-clients.service";
import { AssistantConnectionsService } from "./assistant-connections.service";
import { AssistantsController } from "./assistants.controller";
import { McpServerFactory } from "./mcp-server.factory";
import { McpController } from "./mcp.controller";
import { OAuthController } from "./oauth.controller";
import { OwnApiService } from "./own-api.service";

/** A restaurant's own AI assistant, connected over MCP. */
@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [McpController, OAuthController, AssistantsController],
  providers: [
    AssistantClientsService,
    AssistantConnectionsService,
    McpServerFactory,
    OwnApiService,
  ],
})
export class McpModule {}
