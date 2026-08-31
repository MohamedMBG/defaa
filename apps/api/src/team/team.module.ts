import { Module } from "@nestjs/common";

import { CoreModule } from "../core/core.module.js";
import { SecurityModule } from "../security/security.module.js";
import { InvitationService } from "./invitation.service.js";
import { CustomRoleService } from "./custom-role.service.js";
import { TeamController } from "./team.controller.js";
import { TeamService } from "./team.service.js";

@Module({
  imports: [CoreModule, SecurityModule],
  controllers: [TeamController],
  providers: [InvitationService, CustomRoleService, TeamService],
  exports: [InvitationService],
})
export class TeamModule {}
