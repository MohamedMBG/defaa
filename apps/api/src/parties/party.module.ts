import { Module } from "@nestjs/common";

import { CoreModule } from "../core/core.module.js";
import { DossierModule } from "../dossiers/dossier.module.js";
import { PartyController } from "./party.controller.js";
import { PartyService } from "./party.service.js";

@Module({
  imports: [CoreModule, DossierModule],
  controllers: [PartyController],
  providers: [PartyService],
})
export class PartyModule {}
