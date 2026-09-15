import { Module } from "@nestjs/common";

import { CoreModule } from "../core/core.module.js";
import { DocumentModule } from "../documents/document.module.js";
import { DossierModule } from "../dossiers/dossier.module.js";
import { LegalKnowledgeModule } from "../legal-knowledge/legal-knowledge.module.js";
import { ProceduralDocumentController } from "./procedural-document.controller.js";
import { ProceduralDocumentService } from "./procedural-document.service.js";

@Module({
  imports: [CoreModule, DossierModule, DocumentModule, LegalKnowledgeModule],
  controllers: [ProceduralDocumentController],
  providers: [ProceduralDocumentService],
  exports: [ProceduralDocumentService],
})
export class ProceduralDocumentModule {}
