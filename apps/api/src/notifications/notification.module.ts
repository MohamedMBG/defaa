import { Module } from "@nestjs/common";

import { CoreModule } from "../core/core.module.js";
import { NotificationController } from "./notification.controller.js";
import { NotificationService } from "./notification.service.js";

@Module({
  imports: [CoreModule],
  controllers: [NotificationController],
  providers: [NotificationService],
})
export class NotificationModule {}
