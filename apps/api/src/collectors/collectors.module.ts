import { Module } from '@nestjs/common';
import { BrowserCaptureService } from './browser-capture.service';
import { CollectorsController } from './collectors.controller';
import { CsvImporterService } from './csv-importer.service';
import { DiscoveryService } from './discovery.service';
import { OemTextParserService } from './oem-text-parser.service';
import { Tmapi1688CollectorService } from './tmapi-1688-collector.service';

@Module({
  controllers: [CollectorsController],
  providers: [
    OemTextParserService,
    CsvImporterService,
    Tmapi1688CollectorService,
    BrowserCaptureService,
    DiscoveryService,
  ],
  exports: [
    OemTextParserService,
    CsvImporterService,
    Tmapi1688CollectorService,
    BrowserCaptureService,
    DiscoveryService,
  ],
})
export class CollectorsModule {}
