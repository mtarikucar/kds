import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { IsIn } from "class-validator";
import { UserRole } from "../../common/constants/roles.enum";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { Roles } from "../auth/decorators/roles.decorator";
import { SkipBranchScope } from "../auth/decorators/skip-branch-scope.decorator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { AssistantConnectionsService } from "./assistant-connections.service";
import { AssistantAccess, mcpUrl } from "./mcp.constants";

export class ApproveAssistantDto {
  @IsIn(["read", "write"])
  access: AssistantAccess;
}

type Me = { id: string; role: string; tenantId: string; demo?: boolean };

/** The panel's side: the consent page and the list of connected assistants. */
@ApiTags("Assistants")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN, UserRole.MANAGER)
@SkipBranchScope()
@Controller("v1/assistants")
export class AssistantsController {
  constructor(private readonly connections: AssistantConnectionsService) {}

  @Get()
  @ApiOperation({ summary: "Connection address and connected assistants" })
  async list(@CurrentUser() user: Me) {
    return { url: mcpUrl(), connections: await this.connections.list(user) };
  }

  @Delete(":id")
  @ApiOperation({ summary: "Disconnect an assistant" })
  revoke(@CurrentUser() user: Me, @Param("id") id: string) {
    return this.connections.revoke(user, id);
  }

  @Get("requests/:id")
  @ApiOperation({ summary: "What an assistant is asking for" })
  request(@Param("id") id: string) {
    return this.connections.describeRequest(id);
  }

  @Post("requests/:id/approve")
  @ApiOperation({ summary: "Allow the assistant" })
  approve(
    @CurrentUser() user: Me,
    @Param("id") id: string,
    @Body() dto: ApproveAssistantDto,
  ) {
    return this.connections.approve(id, user, dto.access);
  }

  @Post("requests/:id/deny")
  @ApiOperation({ summary: "Refuse the assistant" })
  deny(@Param("id") id: string) {
    return this.connections.deny(id);
  }
}
