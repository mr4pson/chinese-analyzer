import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  AnalyzeResponseDto,
  BatchStatus,
  BrowserCapturePayloadDto,
  BrowserCaptureResultDto,
  CollectorStatusDto,
  CreateBatchItemInputDto,
  CreateQuotePayloadDto,
  CsvImportResultDto,
  InventoryItemDto,
  Item1688DetailDto,
  Item1688SkuDto,
  OperationsOverviewDto,
  ParsedListingSignalsDto,
  PartCategory,
  PartCondition,
  PartOpportunityDto,
  PurchaseBatchDto,
  RecentCaptureItemDto,
  SalesChannel,
  StoDemand,
  SyncRunResultDto,
} from '@chinese-analyzer/shared';
import {
  AnalyzeFilters,
  AnalyzerApiService,
} from './services/analyzer-api.service';
import { ACCESS_KEY_STORAGE_KEY } from './interceptors/access-key.interceptor';

type ActiveTab = 'ranking' | 'portfolio' | 'addQuote' | 'roadmap' | 'operations';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
})
export class AppComponent implements OnInit {
  private readonly api = inject(AnalyzerApiService);

  readonly activeTab = signal<ActiveTab>('ranking');
  readonly loading = signal<boolean>(false);
  readonly error = signal<string | null>(null);
  readonly authRequired = signal<boolean>(false);
  accessKeyInput = localStorage.getItem(ACCESS_KEY_STORAGE_KEY) ?? '';
  readonly data = signal<AnalyzeResponseDto | null>(null);
  readonly selectedOpportunity = signal<PartOpportunityDto | null>(null);
  readonly item1688Detail = signal<Item1688DetailDto | null>(null);
  readonly loading1688Detail = signal<boolean>(false);
  readonly copiedToast = signal<string | null>(null);
  readonly savingLiquidity = signal(false);

  liquidityForm: {
    avgViewsPerDay: number;
    avgDaysToSell: number;
    wordstatMonthly: number;
    b2bStoDemand: StoDemand;
    fleetSizeRf: number;
  } = {
    avgViewsPerDay: 15,
    avgDaysToSell: 14,
    wordstatMonthly: 350,
    b2bStoDemand: 'high',
    fleetSizeRf: 25_000,
  };

  // Operations / Mini-ERP state
  readonly opsData = signal<OperationsOverviewDto | null>(null);
  readonly saleModalItem = signal<InventoryItemDto | null>(null);
  readonly stoTelegramPreview = signal<string | null>(null);
  newBatchBuyer = 'Байер Гуанчжоу';
  newBatchNotes = 'Первая тестовая партия (Авто-Карго)';

  saleForm = {
    channel: 'avito_b2c' as SalesChannel,
    qty: 1,
    unitSellPriceRub: 0,
    channelFeeRub: 500,
    taxRub: 0,
    customerName: '',
    invoiceNumber: '',
  };

  readonly batchStatusOptions: Array<{ value: BatchStatus; label: string }> = [
    { value: 'draft', label: 'Черновик' },
    { value: 'ordered_cn', label: 'Заказано в КНР' },
    { value: 'qc_china', label: 'QC на складе в КНР' },
    { value: 'in_transit', label: 'В пути (Карго)' },
    { value: 'arrived_moscow', label: 'Прибыло в Москву' },
    { value: 'completed', label: 'Завершена (продано)' },
  ];

  // Title trap tester state
  titleSample = '吉利星越L 前大灯灯罩 8891807780 原厂';
  readonly parsedResult = signal<ParsedListingSignalsDto | null>(null);

  // Collectors, Browser Capture & CSV import state
  readonly collectors = signal<CollectorStatusDto[]>([]);
  readonly syncResult = signal<SyncRunResultDto | null>(null);
  readonly syncing1688 = signal<boolean>(false);
  readonly syncingPartId = signal<number | null>(null);
  readonly csvResult = signal<CsvImportResultDto | null>(null);
  csvText = '';
  captureJsonText = '';
  readonly captureResult = signal<BrowserCaptureResultDto | null>(null);
  readonly captureError = signal<string | null>(null);
  readonly recentCaptures = signal<RecentCaptureItemDto[]>([]);

  readonly discoveryPresets: Array<{ label: string; query: string }> = [
    { label: 'Geely Monjaro — фары', query: 'Geely Monjaro фара оригинал' },
    { label: 'Geely Monjaro — камеры / радары', query: 'Geely Monjaro камера 360 оригинал' },
    { label: 'Geely Monjaro — зеркала', query: 'Geely Monjaro зеркало оригинал' },
    { label: 'Lixiang L7/L9 — радары / камеры', query: 'Lixiang L9 радар камера оригинал' },
    { label: 'Lixiang L7/L9 — фары', query: 'Lixiang L9 фара оригинал' },
    { label: 'Lixiang L7/L9 — пневма', query: 'Lixiang L9 пневмостойка оригинал' },
    { label: 'Zeekr 001 — ручки / замки', query: 'Zeekr 001 ручка двери оригинал' },
    { label: 'Zeekr 001 — фары / оптика', query: 'Zeekr 001 фара оригинал' },
    { label: 'Haval Jolion — фары / камеры', query: 'Haval Jolion фара оригинал' },
    { label: 'Haval Jolion — датчики TPMS', query: 'Haval Jolion датчик давления шин оригинал' },
    { label: 'Chery Tiggo 7 Pro Max — фары / блоки', query: 'Chery Tiggo 7 Pro Max фара оригинал' },
    { label: 'Changan UNI-K — ручки / фары', query: 'Changan UNI-K ручка двери оригинал' },
    { label: 'Tank 300 — фары / зеркала', query: 'Tank 300 фара оригинал' },
    { label: 'Voyah Free — пневма / фары', query: 'Voyah Free пневмостойка оригинал' },
    { label: 'Omoda C5 — фары / камеры', query: 'Omoda C5 фара оригинал' },
    { label: 'Jetour T2 — фары / зеркала', query: 'Jetour T2 фара оригинал' },
  ];

  readonly bookmarkletCode =
    `javascript:(()=>{const h=location.hostname.toLowerCase(),s=h.includes('avito.ru')?'avito':h.includes('zzap.ru')?'zzap':h.includes('1688.com')?'1688':(h.includes('goofish.com')||h.includes('2.taobao.com'))?'xianyu':(h.includes('taobao.com')||h.includes('tmall.com'))?'taobao':null;if(!s){alert('Откройте Авито, ZZAP, 1688, Taobao или Xianyu');return;}const cur=(s==='avito'||s==='zzap')?'RUB':'CNY',pn=t=>parseFloat(String(t||'').replace(/\\u00A0/g,' ').replace(/[^\\d.,]/g,'').replace(/,(?=\\d{1,2}$)/,'.').replace(/,/g,''))||0,sp=new URLSearchParams(location.search),hp=new URLSearchParams(location.hash.replace(/^#/,'')),q=sp.get('q')||sp.get('keywords')||hp.get('rawdata')||document.title,items=[];if(s==='avito'){document.querySelectorAll('[data-marker="item"]').forEach(c=>{const t=(c.querySelector('[itemprop="name"],h3')?.textContent||'').trim(),pm=c.querySelector('meta[itemprop="price"]'),p=pm?pn(pm.content):pn(c.querySelector('[data-marker="item-price"]')?.textContent),ft=(c.textContent||'').toLowerCase(),ord=ft.includes('под заказ')||ft.includes('из китая');if(t&&p>=50)items.push({title:t,price:p,currency:'RUB',inStock:!ord,url:c.querySelector('a')?.href||location.href});});}else if(s==='zzap'){document.querySelectorAll('table tr').forEach(r=>{const tx=(r.textContent||'').replace(/\\s+/g,' ').trim(),m=tx.match(/(\\d[\\d\\s]{2,8})\\s*(?:₽|р\\.|руб)/i);if(!m)return;const p=pn(m[1]),low=tx.toLowerCase();if(p>=50)items.push({title:q+' '+tx.slice(0,100),price:p,currency:'RUB',inStock:low.includes('в наличии'),url:location.href});});}else{document.querySelectorAll('a[href*="detail.1688.com"],a[href*="item.taobao.com"],[class*="offer-card"],[class*="doubleCardWrapper"]').forEach(n=>{const b=n.tagName==='A'?(n.closest('div,li')||n):n,tx=(b.textContent||'').replace(/\\s+/g,' ').trim(),m=tx.match(/[¥￥]\\s*(\\d+(?:\\.\\d{1,2})?)/);if(!m)return;const p=pn(m[1]);if(p>1)items.push({title:tx.slice(0,120),price:p,currency:'CNY',inStock:true,url:b.querySelector('a')?.href||location.href});});}const payload={source:s,pageUrl:location.href,query:q,items:items.slice(0,60)};fetch('http://127.0.0.1:3000/api/collectors/browser-capture',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}).then(r=>r.json()).then(d=>alert(d.message||'Готово')).catch(()=>{navigator.clipboard?.writeText(JSON.stringify(payload));alert('CSP сайта заблокировал прямой запрос. JSON скопирован в буфер ('+items.length+' шт.) — вставьте его на вкладке 3 в localhost:4200 (или используйте Chrome-расширение extensions/market-clipper).');});})();`;

  // Live query filters
  filters: AnalyzeFilters = {
    budget: 300_000,
    cnyRate: 13.8,
    cargoRate: 4.6,
    logisticsMode: 'cargo_auto',
    salesChannel: 'avito_b2c',
    taxPct: 6,
    brand: '',
    category: '',
    verifiedOnly: false,
  };

  // Manual verified quote form model
  quoteForm = {
    brand: '',
    model: '',
    cnName: '',
    oemNumber: '',
    nameRu: '',
    nameCn: '',
    category: 'sensors' as PartCategory,
    condition: 'oem_new' as PartCondition,
    ruMedianPriceRub: 17500,
    cnUnitPriceCny: 390,
    weightKg: 0.5,
    dims: '20x15x10',
    listingsInStock: 3,
    listingsOnOrder: 8,
    avgViewsPerDay: 18,
    isFragile: false,
    notes: '',
  };
  readonly formMessage = signal<{ text: string; isError: boolean } | null>(null);

  // Local search filter for ranking table
  readonly searchQuery = signal<string>('');

  readonly filteredOpportunities = computed(() => {
    const list = this.data()?.opportunities ?? [];
    const q = this.searchQuery().trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (o) =>
        o.part.oemNumber.toLowerCase().includes(q) ||
        o.part.nameRu.toLowerCase().includes(q) ||
        o.vehicle.brand.toLowerCase().includes(q) ||
        o.vehicle.model.toLowerCase().includes(q),
    );
  });

  readonly brands = computed(() => {
    const vehicles = this.data()?.vehicles ?? [];
    return Array.from(new Set(vehicles.map((v) => v.brand))).sort();
  });

  readonly topOpportunityScore = computed(() => {
    const list = this.data()?.opportunities ?? [];
    return list.length > 0 ? list[0].opportunityScore : 0;
  });

  ngOnInit(): void {
    this.loadAnalysis();
    this.loadCollectorStatus();
    this.loadRecentCaptures();
    this.loadOperations();
  }

  loadOperations(): void {
    this.api.getOperationsOverview().subscribe({
      next: (res) => this.opsData.set(res),
      error: () => this.opsData.set(null),
    });
  }

  buyerOrderPortfolioUrl(): string {
    return this.withAccessKey(
      `/api/operations/export/buyer-order?budget=${encodeURIComponent(String(this.filters.budget))}&cnyRate=${encodeURIComponent(String(this.filters.cnyRate))}`,
    );
  }

  buyerOrderBatchUrl(batchId: number): string {
    return this.withAccessKey(
      `/api/operations/export/buyer-order?batchId=${batchId}`,
    );
  }

  stoPricelistCsvUrl(includeInTransit = true): string {
    return this.withAccessKey(
      `/api/operations/export/sto-pricelist?includeInTransit=${includeInTransit ? '1' : '0'}`,
    );
  }

  copyStoTelegramPriceList(includeInTransit = true): void {
    this.api.getStoTelegramText(includeInTransit).subscribe({
      next: (res) => {
        this.stoTelegramPreview.set(res.text);
        navigator.clipboard?.writeText(res.text);
        this.copiedToast.set(
          `Прайс-лист для СТО скопирован в буфер (${res.count} поз.) — можно сразу вставлять в Telegram/WhatsApp!`,
        );
        setTimeout(() => this.copiedToast.set(null), 4000);
      },
    });
  }

  createBatchFromPortfolio(): void {
    const d = this.data();
    if (!d) return;

    const oppMap = new Map(
      d.opportunities.map((o) => [
        `${o.part.oemNumber}::${o.ruSnapshot.condition}`,
        o,
      ]),
    );

    const items: CreateBatchItemInputDto[] = [];
    const sourceItems =
      d.portfolio.items.length > 0
        ? d.portfolio.items.map((pi) => ({
            qty: pi.qty,
            opp: oppMap.get(`${pi.oemNumber}::${pi.condition}`),
          }))
        : d.opportunities
            .filter((o) => o.economics.netProfitRub > 0)
            .slice(0, 8)
            .map((opp) => ({ qty: 1, opp }));

    for (const entry of sourceItems) {
      const o = entry.opp;
      if (!o) continue;
      items.push({
        partId: o.part.id,
        oemNumber: o.part.oemNumber,
        vehicleLabel: `${o.vehicle.brand} ${o.vehicle.model}`,
        partNameRu: o.part.nameRu,
        nameCn: o.part.nameCn,
        condition: o.ruSnapshot.condition,
        cnUrl: o.cnQuote.url,
        qtyOrdered: entry.qty,
        unitCostCny: o.cnQuote.unitPriceCny,
        unitLandedCostRub: o.economics.landedCostRub,
        targetSellPriceRub: o.economics.expectedSellPriceRub,
        stoPriceRub: Math.round(o.economics.expectedSellPriceRub * 0.9),
      });
    }

    if (items.length === 0) {
      this.copiedToast.set('Нет прибыльных позиций для создания партии.');
      setTimeout(() => this.copiedToast.set(null), 3000);
      return;
    }

    this.api
      .createBatch({
        buyerName: this.newBatchBuyer,
        logisticsMode: this.filters.logisticsMode,
        cnyRubRate: this.filters.cnyRate,
        notes: `Сформировано из портфеля ${this.fmtRub(this.filters.budget)}`,
        items,
      })
      .subscribe({
        next: (batch) => {
          this.copiedToast.set(
            `Создана партия ${batch.code} (${batch.totalUnits} шт. на ${this.fmtRub(batch.totalCostRub)})!`,
          );
          setTimeout(() => this.copiedToast.set(null), 4000);
          this.loadOperations();
          this.setTab('operations');
        },
      });
  }

  createEmptyBatch(): void {
    this.api
      .createBatch({
        buyerName: this.newBatchBuyer,
        logisticsMode: this.filters.logisticsMode,
        cnyRubRate: this.filters.cnyRate,
        notes: this.newBatchNotes,
        items: [],
      })
      .subscribe({
        next: () => this.loadOperations(),
      });
  }

  addOpportunityToBatch(opp: PartOpportunityDto): void {
    const batches = this.opsData()?.batches ?? [];
    const targetBatch =
      batches.find((b) => b.status === 'draft' || b.status === 'ordered_cn') ??
      batches[0];

    const payload: CreateBatchItemInputDto = {
      partId: opp.part.id,
      oemNumber: opp.part.oemNumber,
      vehicleLabel: `${opp.vehicle.brand} ${opp.vehicle.model}`,
      partNameRu: opp.part.nameRu,
      nameCn: opp.part.nameCn,
      condition: opp.ruSnapshot.condition,
      cnUrl: opp.cnQuote.url,
      qtyOrdered: 1,
      unitCostCny: opp.cnQuote.unitPriceCny,
      unitLandedCostRub: opp.economics.landedCostRub,
      targetSellPriceRub: opp.economics.expectedSellPriceRub,
      stoPriceRub: Math.round(opp.economics.expectedSellPriceRub * 0.9),
    };

    if (!targetBatch) {
      this.api
        .createBatch({
          buyerName: this.newBatchBuyer,
          logisticsMode: this.filters.logisticsMode,
          cnyRubRate: this.filters.cnyRate,
          items: [payload],
        })
        .subscribe({
          next: (batch) => {
            this.copiedToast.set(`Создана партия ${batch.code} и добавлен ${opp.part.oemNumber}!`);
            setTimeout(() => this.copiedToast.set(null), 3500);
            this.loadOperations();
          },
        });
      return;
    }

    this.api.addBatchItem(targetBatch.id, payload).subscribe({
      next: () => {
        this.copiedToast.set(`Добавлено ${opp.part.oemNumber} в партию ${targetBatch.code}!`);
        setTimeout(() => this.copiedToast.set(null), 3500);
        this.loadOperations();
      },
    });
  }

  updateBatchMeta(batch: PurchaseBatchDto): void {
    this.api
      .updateBatch(batch.id, {
        status: batch.status,
        buyerName: batch.buyerName,
        trackingCode: batch.trackingCode,
        notes: batch.notes,
      })
      .subscribe({ next: () => this.loadOperations() });
  }

  toggleItemQc(item: InventoryItemDto): void {
    this.api
      .updateInventoryItem(item.id, { qcPassed: !item.qcPassed })
      .subscribe({ next: () => this.loadOperations() });
  }

  removeBatch(batch: PurchaseBatchDto): void {
    if (!window.confirm(`Удалить партию ${batch.code} и все её позиции?`)) return;
    this.api.deleteBatch(batch.id).subscribe({ next: () => this.loadOperations() });
  }

  removeInventoryItem(item: InventoryItemDto): void {
    this.api.deleteInventoryItem(item.id).subscribe({ next: () => this.loadOperations() });
  }

  openSaleModal(item: InventoryItemDto): void {
    this.saleModalItem.set(item);
    this.saleForm = {
      channel: 'avito_b2c',
      qty: 1,
      unitSellPriceRub: Math.round(item.targetSellPriceRub),
      channelFeeRub: Math.round(item.targetSellPriceRub * 0.05),
      taxRub: 0,
      customerName: '',
      invoiceNumber: '',
    };
  }

  onSaleChannelChange(): void {
    const item = this.saleModalItem();
    if (!item) return;
    if (this.saleForm.channel === 'sto_b2b') {
      const price = Math.round(item.stoPriceRub || item.targetSellPriceRub * 0.9);
      this.saleForm.unitSellPriceRub = price;
      this.saleForm.channelFeeRub = 500;
      this.saleForm.taxRub = Math.round(price * this.saleForm.qty * 0.06);
    } else {
      const price = Math.round(item.targetSellPriceRub);
      this.saleForm.unitSellPriceRub = price;
      this.saleForm.channelFeeRub = Math.round(price * this.saleForm.qty * 0.05);
      this.saleForm.taxRub = 0;
    }
  }

  closeSaleModal(): void {
    this.saleModalItem.set(null);
  }

  submitSale(): void {
    const item = this.saleModalItem();
    if (!item) return;
    this.api
      .recordSale({
        inventoryItemId: item.id,
        channel: this.saleForm.channel,
        qty: Number(this.saleForm.qty),
        unitSellPriceRub: Number(this.saleForm.unitSellPriceRub),
        channelFeeRub: Number(this.saleForm.channelFeeRub || 0),
        taxRub: Number(this.saleForm.taxRub || 0),
        customerName: this.saleForm.customerName,
        invoiceNumber: this.saleForm.invoiceNumber,
      })
      .subscribe({
        next: () => {
          this.closeSaleModal();
          this.copiedToast.set('Продажа зафиксирована! P&L обновлён.');
          setTimeout(() => this.copiedToast.set(null), 3500);
          this.loadOperations();
        },
        error: (err) => {
          this.copiedToast.set(err?.error?.message ?? 'Ошибка записи продажи');
          setTimeout(() => this.copiedToast.set(null), 3500);
        },
      });
  }

  removeSale(saleId: number): void {
    this.api.deleteSale(saleId).subscribe({ next: () => this.loadOperations() });
  }

  loadRecentCaptures(): void {
    this.api.getRecentCaptures().subscribe({
      next: (res) => this.recentCaptures.set(res.items),
      error: () => this.recentCaptures.set([]),
    });
  }

  copyBookmarklet(): void {
    navigator.clipboard?.writeText(this.bookmarkletCode);
    this.copiedToast.set(
      'Код букмарклета скопирован! Создайте закладку в Chrome и вставьте его в поле URL.',
    );
    setTimeout(() => this.copiedToast.set(null), 3500);
  }

  submitCaptureJson(): void {
    this.captureError.set(null);
    this.captureResult.set(null);
    if (!this.captureJsonText.trim()) return;

    let parsed: BrowserCapturePayloadDto;
    try {
      parsed = JSON.parse(this.captureJsonText) as BrowserCapturePayloadDto;
    } catch {
      this.captureError.set('Некорректный JSON. Скопируйте JSON из расширения или букмарклета.');
      return;
    }

    this.api.submitBrowserCapture(parsed).subscribe({
      next: (res) => {
        this.captureResult.set(res);
        if (res.saved) {
          this.captureJsonText = '';
          this.loadAnalysis();
          this.loadRecentCaptures();
        }
      },
      error: (err) => {
        this.captureError.set(
          err?.error?.message ?? 'Ошибка обработки снимка браузера',
        );
      },
    });
  }

  loadCollectorStatus(): void {
    this.api.getCollectorStatus().subscribe({
      next: (res) => this.collectors.set(res.collectors),
      error: () => this.collectors.set([]),
    });
  }

  triggerSync1688(): void {
    this.syncing1688.set(true);
    this.api.sync1688(30).subscribe({
      next: (res) => {
        this.syncResult.set(res);
        this.syncing1688.set(false);
        if (res.quotesSaved > 0) {
          this.loadAnalysis();
          this.loadRecentCaptures();
        }
      },
      error: () => this.syncing1688.set(false),
    });
  }

  refreshSingle1688(partId: number): void {
    this.syncingPartId.set(partId);
    this.api.syncSingle1688(partId).subscribe({
      next: (res) => {
        this.syncingPartId.set(null);
        this.copiedToast.set(
          res.quotesSaved > 0
            ? `1688 обновлён: сохранено ${res.quotesSaved} цен(ы)!`
            : res.errors[0] || 'На 1688 не найдено новых валидных карточек.',
        );
        setTimeout(() => this.copiedToast.set(null), 3500);
        this.loadAnalysis();
        this.loadRecentCaptures();
      },
      error: () => this.syncingPartId.set(null),
    });
  }

  clearDemoData(): void {
    if (
      !window.confirm(
        'Удалить все учебные DEMO-позиции из базы? Ваши реальные проверенные замеры (РФ ✓ / КНР ✓) останутся нетронутыми.',
      )
    ) {
      return;
    }
    this.api.clearDemoSeed().subscribe({
      next: (res) => {
        this.copiedToast.set(
          `DEMO очищено: удалено ${res.orphanPartsDeleted} демо-позиций, ${res.ruDeleted} РФ и ${res.cnDeleted} КНР демо-замеров.`,
        );
        setTimeout(() => this.copiedToast.set(null), 4000);
        this.loadAnalysis();
        this.loadRecentCaptures();
      },
    });
  }

  onCsvFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    file.text().then((content) => {
      this.csvText = content;
    });
  }

  runCsvImport(): void {
    if (!this.csvText.trim()) return;
    this.api.importCsv(this.csvText).subscribe({
      next: (res) => {
        this.csvResult.set(res);
        if (res.rowsProcessed > 0) {
          this.loadAnalysis();
          this.loadRecentCaptures();
        }
      },
      error: (err) => {
        this.csvResult.set({
          rowsProcessed: 0,
          ruAdded: 0,
          cnAdded: 0,
          skippedTraps: 0,
          errors: [err?.error?.message ?? 'Ошибка импорта CSV'],
        });
      },
    });
  }

  avitoSearchUrl(oem: string): string {
    return `https://www.avito.ru/all/zapchasti_i_aksessuary?q=${encodeURIComponent(oem)}`;
  }

  zzapSearchUrl(oem: string): string {
    return `https://www.zzap.ru/public/search.aspx#rawdata=${encodeURIComponent(oem)}`;
  }

  search1688Url(oem: string): string {
    return `https://s.1688.com/selloffer/offer_search.htm?keywords=${encodeURIComponent(oem)}`;
  }

  taobaoSearchUrl(query: string): string {
    return `https://s.taobao.com/search?q=${encodeURIComponent(query)}`;
  }

  alibabaSearchUrl(oem: string): string {
    return `https://www.alibaba.com/trade/search?SearchText=${encodeURIComponent(oem)}`;
  }

  deleteCaptureRow(item: RecentCaptureItemDto): void {
    this.api.deleteCapture(item.market, item.id).subscribe({
      next: () => {
        this.loadRecentCaptures();
        this.loadAnalysis();
      },
    });
  }

  isRuVerified(opp: PartOpportunityDto): boolean {
    return opp.ruSnapshot.dataQuality !== 'demo_seed';
  }

  isCnVerified(opp: PartOpportunityDto): boolean {
    return opp.cnQuote.dataQuality !== 'demo_seed';
  }

  setTab(tab: ActiveTab): void {
    this.activeTab.set(tab);
  }

  loadAnalysis(): void {
    this.loading.set(true);
    this.error.set(null);

    this.api.analyze(this.filters).subscribe({
      next: (res) => {
        this.authRequired.set(false);
        this.data.set(res);
        this.loading.set(false);
      },
      error: (err) => {
        if (err?.status === 401) {
          this.authRequired.set(true);
          this.error.set(null);
        } else {
          this.error.set(
            'Не удалось подключиться к NestJS API (/api/analyze). Убедитесь, что PostgreSQL и сервер API запущены.',
          );
        }
        this.loading.set(false);
      },
    });
  }

  saveAccessKey(): void {
    const key = this.accessKeyInput.trim();
    if (key) {
      localStorage.setItem(ACCESS_KEY_STORAGE_KEY, key);
    } else {
      localStorage.removeItem(ACCESS_KEY_STORAGE_KEY);
    }
    this.authRequired.set(false);
    this.loadAnalysis();
    this.loadCollectorStatus();
    this.loadRecentCaptures();
    this.loadOperations();
  }

  private withAccessKey(url: string): string {
    const key = localStorage.getItem(ACCESS_KEY_STORAGE_KEY)?.trim();
    if (!key) return url;
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}accessKey=${encodeURIComponent(key)}`;
  }

  submitQuote(): void {
    const dims = (this.quoteForm.dims || '20x15x10')
      .split(/[xх*]/i)
      .map((n) => Number(n.trim()));

    const payload: CreateQuotePayloadDto = {
      brand: this.quoteForm.brand,
      model: this.quoteForm.model,
      cnName: this.quoteForm.cnName,
      oemNumber: this.quoteForm.oemNumber,
      nameRu: this.quoteForm.nameRu,
      nameCn: this.quoteForm.nameCn,
      category: this.quoteForm.category,
      condition: this.quoteForm.condition,
      ruMedianPriceRub: Number(this.quoteForm.ruMedianPriceRub),
      cnUnitPriceCny: Number(this.quoteForm.cnUnitPriceCny),
      weightKg: Number(this.quoteForm.weightKg),
      lengthCm: dims[0] || 20,
      widthCm: dims[1] || 15,
      heightCm: dims[2] || 10,
      listingsInStock: Number(this.quoteForm.listingsInStock),
      listingsOnOrder: Number(this.quoteForm.listingsOnOrder),
      avgViewsPerDay: Number(this.quoteForm.avgViewsPerDay),
      isFragile: Boolean(this.quoteForm.isFragile),
      notes: this.quoteForm.notes,
    };

    this.api.createQuote(payload).subscribe({
      next: () => {
        this.formMessage.set({
          text: 'Проверенный замер сохранён в PostgreSQL! Рейтинг пересчитан.',
          isError: false,
        });
        this.quoteForm.oemNumber = '';
        this.quoteForm.nameRu = '';
        this.quoteForm.nameCn = '';
        this.loadAnalysis();
        this.loadRecentCaptures();
      },
      error: (err) => {
        this.formMessage.set({
          text: `Ошибка сохранения: ${err?.error?.message ?? err?.message ?? 'проверьте поля'}`,
          isError: true,
        });
      },
    });
  }

  testTitleParser(): void {
    if (!this.titleSample.trim()) return;
    this.api.parseTitle(this.titleSample).subscribe({
      next: (res) => this.parsedResult.set(res),
      error: () => this.parsedResult.set(null),
    });
  }

  copyCnQuery(text: string): void {
    if (!text) return;
    navigator.clipboard?.writeText(text);
    this.copiedToast.set(`Скопировано для поиска в КНР: ${text}`);
    setTimeout(() => this.copiedToast.set(null), 2400);
  }

  openDetail(opp: PartOpportunityDto): void {
    this.item1688Detail.set(null);
    this.loading1688Detail.set(false);
    this.liquidityForm = {
      avgViewsPerDay: opp.ruSnapshot.avgViewsPerDay,
      avgDaysToSell: opp.ruSnapshot.avgDaysToSell,
      wordstatMonthly: opp.ruSnapshot.wordstatMonthly,
      b2bStoDemand: opp.part.b2bStoDemand,
      fleetSizeRf: opp.vehicle.fleetSizeRf,
    };
    this.selectedOpportunity.set(opp);
  }

  saveLiquidity(opp: PartOpportunityDto): void {
    this.savingLiquidity.set(true);
    this.api
      .updatePartLiquidity(opp.part.id, {
        avgViewsPerDay: Number(this.liquidityForm.avgViewsPerDay),
        avgDaysToSell: Number(this.liquidityForm.avgDaysToSell),
        wordstatMonthly: Number(this.liquidityForm.wordstatMonthly),
        b2bStoDemand: this.liquidityForm.b2bStoDemand,
        fleetSizeRf: Number(this.liquidityForm.fleetSizeRf),
        condition: opp.ruSnapshot.condition,
      })
      .subscribe({
        next: () => {
          this.savingLiquidity.set(false);
          this.copiedToast.set(
            `Живой спрос для ${opp.part.oemNumber} сохранён — Score пересчитан!`,
          );
          setTimeout(() => this.copiedToast.set(null), 3500);
          this.closeDetail();
          this.loadAnalysis();
        },
        error: () => {
          this.savingLiquidity.set(false);
          this.copiedToast.set('Не удалось сохранить параметры спроса.');
          setTimeout(() => this.copiedToast.set(null), 3000);
        },
      });
  }

  wordstatSearchUrl(query: string): string {
    return `https://wordstat.yandex.ru/?words=${encodeURIComponent(query)}`;
  }

  closeDetail(): void {
    this.item1688Detail.set(null);
    this.selectedOpportunity.set(null);
  }

  load1688Skus(url: string): void {
    if (!url) return;
    this.loading1688Detail.set(true);
    this.item1688Detail.set(null);
    this.api.get1688ItemDetail(url).subscribe({
      next: (res) => {
        this.item1688Detail.set(res);
        this.loading1688Detail.set(false);
      },
      error: () => {
        this.loading1688Detail.set(false);
        this.item1688Detail.set({
          itemId: '',
          title: '',
          shopName: '',
          productUrl: url,
          mainImage: '',
          minPriceCny: 0,
          maxPriceCny: 0,
          skus: [],
          error: 'Не удалось загрузить SKU карточки 1688.',
        });
      },
    });
  }

  apply1688Sku(opp: PartOpportunityDto, sku: Item1688SkuDto): void {
    this.api
      .select1688Sku(opp.part.id, {
        unitPriceCny: sku.priceCny,
        condition: opp.ruSnapshot.condition,
        url: opp.cnQuote.url,
        specText: sku.specText,
      })
      .subscribe({
        next: () => {
          this.copiedToast.set(
            `Выбрана цена SKU ¥${sku.priceCny} для ${opp.part.oemNumber} (ROI пересчитан)!`,
          );
          setTimeout(() => this.copiedToast.set(null), 3500);
          this.closeDetail();
          this.loadAnalysis();
          this.loadRecentCaptures();
        },
      });
  }

  deleteWholePart(opp: PartOpportunityDto): void {
    if (
      !window.confirm(
        `Удалить позицию ${opp.vehicle.brand} ${opp.vehicle.model} (${opp.part.oemNumber}) и все её замеры из PostgreSQL?`,
      )
    ) {
      return;
    }
    this.api.deletePart(opp.part.id).subscribe({
      next: () => {
        this.closeDetail();
        this.loadAnalysis();
        this.loadRecentCaptures();
      },
    });
  }

  isVerified(opp: PartOpportunityDto): boolean {
    return (
      opp.ruSnapshot.dataQuality !== 'demo_seed' &&
      opp.cnQuote.dataQuality !== 'demo_seed'
    );
  }

  visibleWarnings(opp: PartOpportunityDto): string[] {
    return opp.warnings.filter((w) => !w.startsWith('DEMO_DATA')).slice(0, 2);
  }

  fmtRub(val: number): string {
    return (
      new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(val) +
      ' ₽'
    );
  }
}
