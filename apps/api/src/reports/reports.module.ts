import { Module } from "@nestjs/common";

import { CoreModule } from "../core/core.module.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { ReportsController } from "./reports.controller.js";
import { ReportsService } from "./reports.service.js";

@Module({
  imports: [CoreModule],
  controllers: [ReportsController],
  providers: [ReportsService, DossierAccessResolver],
})
export class ReportsModule {}
