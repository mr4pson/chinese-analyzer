import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  AnalyzeResponseDto,
  CollectorStatusDto,
  CreateQuotePayloadDto,
  CsvImportResultDto,
  ParsedListingSignalsDto,
  PartCategory,
  PartCondition,
  PartOpportunityDto,
  SyncRunResultDto,
} from '@chinese-analyzer/shared';
import {
  AnalyzeFilters,
  AnalyzerApiService,
} from './services/analyzer-api.service';

type ActiveTab = 'ranking' | 'portfolio' | 'addQuote' | 'roadmap';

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
  readonly data = signal<AnalyzeResponseDto | null>(null);
  readonly selectedOpportunity = signal<PartOpportunityDto | null>(null);
  readonly copiedToast = signal<string | null>(null);

  // Title trap tester state
  titleSample = '吉利星越L 前大灯灯罩 8891807780 原厂';
  readonly parsedResult = signal<ParsedListingSignalsDto | null>(null);

  // Collectors & CSV import state
  readonly collectors = signal<CollectorStatusDto[]>([]);
  readonly syncResult = signal<SyncRunResultDto | null>(null);
  readonly syncing1688 = signal<boolean>(false);
  readonly csvResult = signal<CsvImportResultDto | null>(null);
  csvText = '';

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
  }

  loadCollectorStatus(): void {
    this.api.getCollectorStatus().subscribe({
      next: (res) => this.collectors.set(res.collectors),
      error: () => this.collectors.set([]),
    });
  }

  triggerSync1688(): void {
    this.syncing1688.set(true);
    this.api.sync1688(10).subscribe({
      next: (res) => {
        this.syncResult.set(res);
        this.syncing1688.set(false);
        if (res.quotesSaved > 0) {
          this.loadAnalysis();
        }
      },
      error: () => this.syncing1688.set(false),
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
    return `https://www.avito.ru/moskva/zapchasti_i_aksessuary?q=${encodeURIComponent(oem)}`;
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

  setTab(tab: ActiveTab): void {
    this.activeTab.set(tab);
  }

  loadAnalysis(): void {
    this.loading.set(true);
    this.error.set(null);

    this.api.analyze(this.filters).subscribe({
      next: (res) => {
        this.data.set(res);
        this.loading.set(false);
      },
      error: () => {
        this.error.set(
          'Не удалось подключиться к NestJS API (/api/analyze). Убедитесь, что PostgreSQL и сервер API запущены (`npm run db:up` и `npm run dev:api`).',
        );
        this.loading.set(false);
      },
    });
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
    this.selectedOpportunity.set(opp);
  }

  closeDetail(): void {
    this.selectedOpportunity.set(null);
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
