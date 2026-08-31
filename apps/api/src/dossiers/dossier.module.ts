import { Module } from "@nestjs/common";

import { CoreModule } from "../core/core.module.js";
import { CasePartyService } from "../parties/case-party.service.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { DossierAccessRuleController } from "./access-rule.controller.js";
import { DossierAccessRuleService } from "./access-rule.service.js";
import { DossierAssignmentService } from "./assignment.service.js";
import { DossierController } from "./dossier.controller.js";
import { DossierService } from "./dossier.service.js";

/** Dossier ownership, access rules, assignments, and access resolution. */
@Module({
  imports: [CoreModule],
  controllers: [DossierController, DossierAccessRuleController],
  providers: [
    DossierService,
    DossierAssignmentService,
    DossierAccessRuleService,
    DossierAccessResolver,
    CasePartyService,
  ],
  exports: [DossierAccessResolver, CasePartyService],
})
export class DossierModule {}
