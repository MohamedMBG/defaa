import { Module } from "@nestjs/common";

import { CoreModule } from "../core/core.module.js";
import { ASSISTANT_CONFIG, provideAssistantConfig } from "./assistant.config.js";
import { AssistantController } from "./assistant.controller.js";
import { AssistantService } from "./assistant.service.js";

@Module({
  imports: [CoreModule],
  controllers: [AssistantController],
  providers: [{ provide: ASSISTANT_CONFIG, useFactory: provideAssistantConfig }, AssistantService],
  exports: [AssistantService],
})
export class AssistantModule {}
