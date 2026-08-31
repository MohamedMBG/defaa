import { Module } from "@nestjs/common";

import { CoreModule } from "../core/core.module.js";
import { DossierModule } from "../dossiers/dossier.module.js";
import { TaskController } from "./task.controller.js";
import { TaskService } from "./task.service.js";

@Module({
  imports: [CoreModule, DossierModule],
  controllers: [TaskController],
  providers: [TaskService],
})
export class TaskModule {}
