import { Module } from "@nestjs/common";

import { CoreModule } from "../core/core.module.js";
import { DossierModule } from "../dossiers/dossier.module.js";
import { ClientController } from "./client.controller.js";
import { ClientService } from "./client.service.js";

@Module({
  imports: [CoreModule, DossierModule],
  controllers: [ClientController],
  providers: [ClientService],
})
export class ClientModule {}
