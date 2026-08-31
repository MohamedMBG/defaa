import { Module } from "@nestjs/common";

import { CoreModule } from "../core/core.module.js";
import { DossierModule } from "../dossiers/dossier.module.js";
import { ActivityController } from "./activity.controller.js";
import { ActivityService } from "./activity.service.js";

@Module({
  imports: [CoreModule, DossierModule],
  controllers: [ActivityController],
  providers: [ActivityService],
})
export class ActivityModule {}
