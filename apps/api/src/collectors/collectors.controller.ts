import { Body, Controller, Get, Post } from '@nestjs/common';
import {
  CollectorStatusDto,
  CsvImportResultDto,
  SyncRunResultDto,
} from '@chinese-analyzer/shared';
import { IsInt, IsNotEmpty, IsOptional, IsString, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { CsvImporterService } from './csv-importer.service';
import { Tmapi1688CollectorService } from './tmapi-1688-collector.service';

class ImportCsvDto {
  @IsString()
  @IsNotEmpty()
  csvText: string;
}

class Sync1688Dto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

@Controller('api/collectors')
export class CollectorsController {
  constructor(
    private readonly csvImporter: CsvImporterService,
    private readonly tmapi1688: Tmapi1688CollectorService,
  ) {}

  @Get('status')
  getStatus(): { collectors: CollectorStatusDto[] } {
    const tmapiReady = this.tmapi1688.isConfigured();
    return {
      collectors: [
        {
          id: 'csv_importer',
          name: 'Массовый CSV-импорт (Авито / ZZAP / 1688 / Excel)',
          market: 'ru',
          configured: true,
          mode: 'ready',
          description:
            'Принимает CSV с запятыми или точкой с запятой из Excel, автоматически фильтрует ловушки и сохраняет как manual_verified.',
        },
        {
          id: 'tmapi_1688',
          name: '1688.com Live API (TMAPI Gateway)',
          market: 'cn',
          configured: tmapiReady,
          mode: tmapiReady ? 'live' : 'unconfigured',
          envVar: 'TMAPI_API_TOKEN',
          description:
            'Автоматический поиск оптовых цен на 1688 по OEM-артикулам с отсечением заглушек и фейковых цен.',
        },
      ],
    };
  }

  @Post('import-csv')
  async importCsv(@Body() dto: ImportCsvDto): Promise<CsvImportResultDto> {
    return this.csvImporter.importFromText(dto.csvText);
  }

  @Post('sync/1688')
  async sync1688(@Body() dto: Sync1688Dto): Promise<SyncRunResultDto> {
    return this.tmapi1688.syncCatalog(dto.limit ?? 10);
  }
}
