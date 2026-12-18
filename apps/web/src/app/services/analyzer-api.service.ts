import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import {
  AnalyzeResponseDto,
  BrowserCapturePayloadDto,
  BrowserCaptureResultDto,
  ClearDemoResultDto,
  CollectorStatusDto,
  CreateBatchItemInputDto,
  CreateBatchPayloadDto,
  CreateQuotePayloadDto,
  CsvImportResultDto,
  InventoryItemDto,
  Item1688DetailDto,
  LogisticsMode,
  OperationsOverviewDto,
  ParsedListingSignalsDto,
  PurchaseBatchDto,
  RecentCaptureItemDto,
  RecordSalePayloadDto,
  SaleRecordDto,
  SalesChannel,
  Select1688SkuPayloadDto,
  SyncRunResultDto,
  UpdateBatchPayloadDto,
  UpdateLiquidityPayloadDto,
  UpdateLiquidityResultDto,
} from '@chinese-analyzer/shared';

export interface AnalyzeFilters {
  budget: number;
  cnyRate: number;
  cargoRate: number;
  logisticsMode: LogisticsMode;
  salesChannel: SalesChannel;
  taxPct: number;
  brand: string;
  category: string;
  verifiedOnly: boolean;
}

@Injectable({ providedIn: 'root' })
export class AnalyzerApiService {
  private readonly http = inject(HttpClient);

  analyze(filters: AnalyzeFilters): Observable<AnalyzeResponseDto> {
    let params = new HttpParams()
      .set('budget', String(filters.budget))
      .set('cnyRate', String(filters.cnyRate))
      .set('cargoRate', String(filters.cargoRate))
      .set('logisticsMode', filters.logisticsMode)
      .set('salesChannel', filters.salesChannel)
      .set('taxPct', String(filters.taxPct))
      .set('verifiedOnly', filters.verifiedOnly ? '1' : '0');

    if (filters.brand) {
      params = params.set('brand', filters.brand);
    }
    if (filters.category) {
      params = params.set('category', filters.category);
    }

    return this.http.get<AnalyzeResponseDto>('/api/analyze', { params });
  }

  createQuote(
    payload: CreateQuotePayloadDto,
  ): Observable<{ status: string; partId: number }> {
    return this.http.post<{ status: string; partId: number }>(
      '/api/quotes',
      payload,
    );
  }

  parseTitle(
    title: string,
    description = '',
  ): Observable<ParsedListingSignalsDto> {
    return this.http.post<ParsedListingSignalsDto>('/api/parse-title', {
      title,
      description,
    });
  }

  getCollectorStatus(): Observable<{ collectors: CollectorStatusDto[] }> {
    return this.http.get<{ collectors: CollectorStatusDto[] }>(
      '/api/collectors/status',
    );
  }

  importCsv(csvText: string): Observable<CsvImportResultDto> {
    return this.http.post<CsvImportResultDto>('/api/collectors/import-csv', {
      csvText,
    });
  }

  sync1688(limit = 30): Observable<SyncRunResultDto> {
    return this.http.post<SyncRunResultDto>('/api/collectors/sync/1688', {
      limit,
    });
  }

  syncSingle1688(partId: number): Observable<SyncRunResultDto> {
    return this.http.post<SyncRunResultDto>(
      `/api/collectors/sync/1688/${partId}`,
      {},
    );
  }

  clearDemoSeed(): Observable<ClearDemoResultDto> {
    return this.http.delete<ClearDemoResultDto>('/api/collectors/demo-seed');
  }

  get1688ItemDetail(url: string): Observable<Item1688DetailDto> {
    return this.http.get<Item1688DetailDto>('/api/collectors/1688/item-detail', {
      params: new HttpParams().set('url', url),
    });
  }

  select1688Sku(
    partId: number,
    payload: Select1688SkuPayloadDto,
  ): Observable<{ saved: boolean; quoteId: number }> {
    return this.http.post<{ saved: boolean; quoteId: number }>(
      `/api/collectors/parts/${partId}/select-1688-sku`,
      payload,
    );
  }

  deletePart(partId: number): Observable<{ deleted: boolean }> {
    return this.http.delete<{ deleted: boolean }>(
      `/api/collectors/parts/${partId}`,
    );
  }

  updatePartLiquidity(
    partId: number,
    payload: UpdateLiquidityPayloadDto,
  ): Observable<UpdateLiquidityResultDto> {
    return this.http.patch<UpdateLiquidityResultDto>(
      `/api/collectors/parts/${partId}/liquidity`,
      payload,
    );
  }

  submitBrowserCapture(
    payload: BrowserCapturePayloadDto,
  ): Observable<BrowserCaptureResultDto> {
    return this.http.post<BrowserCaptureResultDto>(
      '/api/collectors/browser-capture',
      payload,
    );
  }

  getRecentCaptures(): Observable<{ items: RecentCaptureItemDto[] }> {
    return this.http.get<{ items: RecentCaptureItemDto[] }>(
      '/api/collectors/recent-captures',
    );
  }

  deleteCapture(
    market: 'ru' | 'cn',
    id: number,
  ): Observable<{ deleted: boolean }> {
    return this.http.delete<{ deleted: boolean }>(
      `/api/collectors/captures/${market}/${id}`,
    );
  }

  // --- Operations / Mini-ERP ---

  getOperationsOverview(): Observable<OperationsOverviewDto> {
    return this.http.get<OperationsOverviewDto>('/api/operations/overview');
  }

  createBatch(payload: CreateBatchPayloadDto): Observable<PurchaseBatchDto> {
    return this.http.post<PurchaseBatchDto>('/api/operations/batches', payload);
  }

  updateBatch(
    id: number,
    payload: UpdateBatchPayloadDto,
  ): Observable<PurchaseBatchDto> {
    return this.http.patch<PurchaseBatchDto>(
      `/api/operations/batches/${id}`,
      payload,
    );
  }

  deleteBatch(id: number): Observable<{ deleted: boolean }> {
    return this.http.delete<{ deleted: boolean }>(
      `/api/operations/batches/${id}`,
    );
  }

  addBatchItem(
    batchId: number,
    payload: CreateBatchItemInputDto,
  ): Observable<InventoryItemDto> {
    return this.http.post<InventoryItemDto>(
      `/api/operations/batches/${batchId}/items`,
      payload,
    );
  }

  updateInventoryItem(
    id: number,
    payload: {
      qcPassed?: boolean;
      unitLandedCostRub?: number;
      targetSellPriceRub?: number;
      stoPriceRub?: number;
    },
  ): Observable<InventoryItemDto> {
    return this.http.patch<InventoryItemDto>(
      `/api/operations/items/${id}`,
      payload,
    );
  }

  deleteInventoryItem(id: number): Observable<{ deleted: boolean }> {
    return this.http.delete<{ deleted: boolean }>(`/api/operations/items/${id}`);
  }

  recordSale(payload: RecordSalePayloadDto): Observable<SaleRecordDto> {
    return this.http.post<SaleRecordDto>('/api/operations/sales', payload);
  }

  deleteSale(saleId: number): Observable<{ deleted: boolean }> {
    return this.http.delete<{ deleted: boolean }>(
      `/api/operations/sales/${saleId}`,
    );
  }

  getStoTelegramText(
    includeInTransit = true,
  ): Observable<{ text: string; count: number }> {
    return this.http.get<{ text: string; count: number }>(
      '/api/operations/export/sto-telegram',
      {
        params: new HttpParams().set(
          'includeInTransit',
          includeInTransit ? '1' : '0',
        ),
      },
    );
  }
}
