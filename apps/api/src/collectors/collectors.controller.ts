import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  BrowserCaptureResultDto,
  ClearDemoResultDto,
  CollectorStatusDto,
  CsvImportResultDto,
  DiscoverAvitoResultDto,
  Item1688DetailDto,
  PartCondition,
  PartLookupDto,
  RecentCaptureItemDto,
  StoDemand,
  SyncRunResultDto,
  UpdateLiquidityResultDto,
} from '@chinese-analyzer/shared';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { BrowserCaptureService } from './browser-capture.service';
import { CsvImporterService } from './csv-importer.service';
import { DiscoveryService } from './discovery.service';
import { BrowserCaptureInputDto } from './dto/browser-capture.dto';
import { DiscoverAvitoInputDto } from './dto/discover-avito.dto';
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

class Select1688SkuDto {
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  unitPriceCny: number;

  @IsIn(['oem_new', 'aftermarket', 'used'])
  condition: PartCondition;

  @IsString()
  url: string;

  @IsOptional()
  @IsString()
  specText?: string;
}

class UpdateLiquidityDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(500)
  avgViewsPerDay?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(180)
  avgDaysToSell?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1_000_000)
  wordstatMonthly?: number;

  @IsOptional()
  @IsIn(['low', 'medium', 'high'])
  b2bStoDemand?: StoDemand;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(100)
  @Max(5_000_000)
  fleetSizeRf?: number;

  @IsOptional()
  @IsIn(['oem_new', 'aftermarket', 'used'])
  condition?: PartCondition;
}

class RecordViewsSignalDto {
  @IsString()
  @IsNotEmpty()
  oemNumber: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(500)
  viewsToday: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  totalViews?: number;

  @IsOptional()
  @IsIn(['oem_new', 'aftermarket', 'used'])
  condition?: PartCondition;
}

@Controller('api/collectors')
export class CollectorsController {
  constructor(
    private readonly csvImporter: CsvImporterService,
    private readonly tmapi1688: Tmapi1688CollectorService,
    private readonly browserCapture: BrowserCaptureService,
    private readonly discoveryService: DiscoveryService,
  ) {}

  @Get('status')
  getStatus(): { collectors: CollectorStatusDto[] } {
    const tmapiReady = this.tmapi1688.isConfigured();
    return {
      collectors: [
        {
          id: 'browser_clipper',
          name: '1-клик Chrome-расширение и Букмарклет (Авито / ZZAP / 1688 / Taobao)',
          market: 'ru',
          configured: true,
          mode: 'ready',
          description:
            'Снимает цены, наличие/под заказ и просмотры прямо с открытой вкладки браузера без капч и прокси, отправляя в PostgreSQL.',
        },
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

  @Get('lookup')
  async lookupPart(@Query('oem') oem = ''): Promise<PartLookupDto> {
    return this.browserCapture.lookupByOem(oem);
  }

  @Get('recent-captures')
  async recentCaptures(): Promise<{ items: RecentCaptureItemDto[] }> {
    const items = await this.browserCapture.getRecentCaptures(25);
    return { items };
  }

  @Delete('captures/:market/:id')
  async deleteCapture(
    @Param('market') market: string,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<{ deleted: boolean }> {
    if (market !== 'ru' && market !== 'cn') {
      throw new BadRequestException('market must be ru or cn');
    }
    return this.browserCapture.deleteCapture(market, id);
  }

  @Post('browser-capture')
  async captureFromBrowser(
    @Body() dto: BrowserCaptureInputDto,
  ): Promise<BrowserCaptureResultDto> {
    return this.browserCapture.ingestCapture(dto);
  }

  @Post('import-csv')
  async importCsv(@Body() dto: ImportCsvDto): Promise<CsvImportResultDto> {
    return this.csvImporter.importFromText(dto.csvText);
  }

  @Post('sync/1688')
  async sync1688(@Body() dto: Sync1688Dto): Promise<SyncRunResultDto> {
    return this.tmapi1688.syncCatalog(dto.limit ?? 30);
  }

  @Post('sync/1688/:partId')
  async syncSingle1688(
    @Param('partId', ParseIntPipe) partId: number,
  ): Promise<SyncRunResultDto> {
    return this.tmapi1688.syncSinglePart(partId);
  }

  @Post('discover-avito')
  async discoverAvito(
    @Body() dto: DiscoverAvitoInputDto,
  ): Promise<DiscoverAvitoResultDto> {
    return this.discoveryService.discoverFromAvito(dto);
  }

  @Delete('demo-seed')
  async clearDemoSeed(): Promise<ClearDemoResultDto> {
    return this.discoveryService.clearDemoSeed();
  }

  @Get('1688/item-detail')
  async get1688ItemDetail(
    @Query('url') url = '',
  ): Promise<Item1688DetailDto> {
    return this.tmapi1688.fetchItemDetail(url);
  }

  @Post('parts/:partId/select-1688-sku')
  async select1688Sku(
    @Param('partId', ParseIntPipe) partId: number,
    @Body() dto: Select1688SkuDto,
  ): Promise<{ saved: boolean; quoteId: number }> {
    return this.tmapi1688.saveSelectedSkuQuote(partId, dto);
  }

  @Patch('parts/:partId/liquidity')
  async updatePartLiquidity(
    @Param('partId', ParseIntPipe) partId: number,
    @Body() dto: UpdateLiquidityDto,
  ): Promise<UpdateLiquidityResultDto> {
    return this.browserCapture.updatePartLiquidity(partId, dto);
  }

  @Post('liquidity-signal')
  async recordViewsSignal(
    @Body() dto: RecordViewsSignalDto,
  ): Promise<UpdateLiquidityResultDto> {
    return this.browserCapture.recordViewsSignal(dto);
  }

  @Delete('parts/:partId')
  async deletePart(
    @Param('partId', ParseIntPipe) partId: number,
  ): Promise<{ deleted: boolean }> {
    return this.browserCapture.deletePart(partId);
  }
}
