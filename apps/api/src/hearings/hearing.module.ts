import { Module } from "@nestjs/common";

import { CoreModule } from "../core/core.module.js";
import { DossierModule } from "../dossiers/dossier.module.js";
import { HearingController } from "./hearing.controller.js";
import { HearingService } from "./hearing.service.js";

@Module({
  imports: [CoreModule, DossierModule],
  controllers: [HearingController],
  providers: [HearingService],
})
export class HearingModule {}
