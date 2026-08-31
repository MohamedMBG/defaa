import { Module } from "@nestjs/common";

import { CoreModule } from "../core/core.module.js";
import { DossierModule } from "../dossiers/dossier.module.js";
import { DeadlineController } from "./deadline.controller.js";
import { DeadlineService } from "./deadline.service.js";

@Module({
  imports: [CoreModule, DossierModule],
  controllers: [DeadlineController],
  providers: [DeadlineService],
})
export class DeadlineModule {}
