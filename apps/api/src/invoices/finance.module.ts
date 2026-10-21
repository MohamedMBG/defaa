import { Module } from "@nestjs/common";

import { CoreModule } from "../core/core.module.js";
import { DossierModule } from "../dossiers/dossier.module.js";
import { InvoiceController } from "./invoice.controller.js";
import { InvoiceService } from "./invoice.service.js";
import { PaymentService } from "./payment.service.js";

@Module({
  imports: [CoreModule, DossierModule],
  controllers: [InvoiceController],
  providers: [InvoiceService, PaymentService],
})
export class FinanceModule {}
