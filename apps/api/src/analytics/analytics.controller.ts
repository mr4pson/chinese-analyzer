import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query } from '@nestjs/common';
import {
  AnalyzeResponseDto,
  DbStatsDto,
  ParsedListingSignalsDto,
} from '@chinese-analyzer/shared';
import { OemTextParserService } from '../collectors/oem-text-parser.service';
import { AnalyticsService } from './analytics.service';
import { AnalyzeQueryDto } from './dto/analyze-query.dto';
import { CreateQuoteDto } from './dto/create-quote.dto';
import { ParseTitleDto } from './dto/parse-title.dto';

@Controller('api')
export class AnalyticsController {
  constructor(
    private readonly analyticsService: AnalyticsService,
    private readonly oemTextParser: OemTextParserService,
  ) {}

  @Get('health')
  async health(): Promise<{ status: string; stats: DbStatsDto }> {
    const stats = await this.analyticsService.getStats();
    return { status: 'ok', stats };
  }

  @Get('analyze')
  async analyze(@Query() query: AnalyzeQueryDto): Promise<AnalyzeResponseDto> {
    return this.analyticsService.analyze(query);
  }

  @Post('quotes')
  @HttpCode(HttpStatus.CREATED)
  async createQuote(
    @Body() dto: CreateQuoteDto,
  ): Promise<{ status: string; partId: number }> {
    const { partId } = await this.analyticsService.createManualQuote(dto);
    return { status: 'created', partId };
  }

  @Post('parse-title')
  parseTitle(@Body() dto: ParseTitleDto): ParsedListingSignalsDto {
    return this.oemTextParser.parse(dto.title, dto.description ?? '');
  }
}
