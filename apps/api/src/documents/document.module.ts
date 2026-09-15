import { buildMalwareScanConfig, validateRuntimeEnv, type StorageConfig } from "@defaa/config";
import { Module } from "@nestjs/common";

import { CoreModule } from "../core/core.module.js";
import { DossierModule } from "../dossiers/dossier.module.js";
import { DocumentController } from "./document.controller.js";
import { DocumentService } from "./document.service.js";
import { ClamAvScanner } from "./malware-scanner.js";
import { provideStorageConfig, StorageService, STORAGE_CONFIG } from "./storage.service.js";

@Module({
  imports: [CoreModule, DossierModule],
  controllers: [DocumentController],
  providers: [
    { provide: STORAGE_CONFIG, useFactory: provideStorageConfig },
    {
      provide: StorageService,
      inject: [STORAGE_CONFIG],
      useFactory: (config: StorageConfig) => new StorageService(config),
    },
    {
      provide: ClamAvScanner,
      inject: [],
      useFactory: () => new ClamAvScanner(buildMalwareScanConfig(validateRuntimeEnv())),
    },
    DocumentService,
  ],
  exports: [StorageService],
})
export class DocumentModule {}
