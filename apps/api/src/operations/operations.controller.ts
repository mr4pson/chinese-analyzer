import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  InventoryItemDto,
  OperationsOverviewDto,
  PurchaseBatchDto,
  SaleRecordDto,
} from '@chinese-analyzer/shared';
import type { Response } from 'express';
import {
  CreateBatchDto,
  CreateBatchItemDto,
  RecordSaleDto,
  UpdateBatchDto,
  UpdateInventoryItemDto,
} from './dto/operations.dto';
import { OperationsService } from './operations.service';

@Controller('api/operations')
export class OperationsController {
  constructor(private readonly operationsService: OperationsService) {}

  @Get('overview')
  async overview(): Promise<OperationsOverviewDto> {
    return this.operationsService.getOverview();
  }

  @Post('batches')
  async createBatch(@Body() dto: CreateBatchDto): Promise<PurchaseBatchDto> {
    return this.operationsService.createBatch(dto);
  }

  @Patch('batches/:id')
  async updateBatch(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateBatchDto,
  ): Promise<PurchaseBatchDto> {
    return this.operationsService.updateBatch(id, dto);
  }

  @Delete('batches/:id')
  async deleteBatch(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<{ deleted: boolean }> {
    return this.operationsService.deleteBatch(id);
  }

  @Post('batches/:id/items')
  async addItem(
    @Param('id', ParseIntPipe) batchId: number,
    @Body() dto: CreateBatchItemDto,
  ): Promise<InventoryItemDto> {
    return this.operationsService.addItemToBatch(batchId, dto);
  }

  @Patch('items/:id')
  async updateItem(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateInventoryItemDto,
  ): Promise<InventoryItemDto> {
    return this.operationsService.updateInventoryItem(id, dto);
  }

  @Delete('items/:id')
  async deleteItem(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<{ deleted: boolean }> {
    return this.operationsService.deleteInventoryItem(id);
  }

  @Post('sales')
  async recordSale(@Body() dto: RecordSaleDto): Promise<SaleRecordDto> {
    return this.operationsService.recordSale(dto);
  }

  @Delete('sales/:id')
  async deleteSale(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<{ deleted: boolean }> {
    return this.operationsService.deleteSale(id);
  }

  @Get('export/buyer-order')
  async exportBuyerOrder(
    @Res() res: Response,
    @Query('batchId') batchIdRaw?: string,
    @Query('budget') budgetRaw?: string,
    @Query('cnyRate') cnyRateRaw?: string,
  ): Promise<void> {
    const batchId = batchIdRaw ? Number(batchIdRaw) : undefined;
    const budget = budgetRaw ? Number(budgetRaw) : undefined;
    const cnyRate = cnyRateRaw ? Number(cnyRateRaw) : undefined;

    const { filename, csv } = await this.operationsService.generateBuyerOrderCsv({
      batchId: batchId && Number.isFinite(batchId) ? batchId : undefined,
      budget: budget && Number.isFinite(budget) ? budget : undefined,
      cnyRate: cnyRate && Number.isFinite(cnyRate) ? cnyRate : undefined,
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  }

  @Get('export/sto-pricelist')
  async exportStoPricelist(
    @Res() res: Response,
    @Query('includeInTransit') includeInTransitRaw?: string,
  ): Promise<void> {
    const includeInTransit = includeInTransitRaw !== '0';
    const { csv } =
      await this.operationsService.generateStoPriceList(includeInTransit);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="sto-pricelist-moscow.csv"',
    );
    res.send(csv);
  }

  @Get('export/sto-telegram')
  async exportStoTelegram(
    @Query('includeInTransit') includeInTransitRaw?: string,
  ): Promise<{ text: string; count: number }> {
    const includeInTransit = includeInTransitRaw !== '0';
    const { telegramText, count } =
      await this.operationsService.generateStoPriceList(includeInTransit);
    return { text: telegramText, count };
  }
}
