export type Segment = 'mass' | 'premium';

export type PartCategory =
  | 'optics'
  | 'electronics'
  | 'sensors'
  | 'mirrors'
  | 'body'
  | 'suspension'
  | 'cooling'
  | 'consumables';

export type PartCondition = 'oem_new' | 'aftermarket' | 'used';

export type DataQuality = 'demo_seed' | 'manual_verified' | 'api_live';

export type LogisticsMode = 'cargo_auto' | 'cargo_avia' | 'white';

export type SalesChannel = 'avito_b2c' | 'sto_b2b';

export type StoDemand = 'low' | 'medium' | 'high';

export interface VehicleDto {
  id: number;
  brand: string;
  model: string;
  cnName: string;
  segment: Segment;
  fleetSizeRf: number;
  avgAgeYears: number;
}

export interface PartDto {
  id: number;
  vehicleId: number;
  oemNumber: string;
  nameRu: string;
  nameCn: string;
  category: PartCategory;
  weightKg: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  isFragile: boolean;
  b2bStoDemand: StoDemand;
  crossNumbers: string[];
  notes: string;
}

export interface RuSnapshotDto {
  id: number;
  partId: number;
  source: string;
  condition: PartCondition;
  capturedAt: string;
  medianPriceRub: number;
  minPriceRub: number;
  listingsInStock: number;
  listingsOnOrder: number;
  avgViewsPerDay: number;
  avgDaysToSell: number;
  wordstatMonthly: number;
  demandVerified?: boolean;
  trackedListingCount?: number;
  dataQuality: DataQuality;
}

export interface CnQuoteDto {
  id: number;
  partId: number;
  source: string;
  condition: PartCondition;
  capturedAt: string;
  unitPriceCny: number;
  domesticShippingCny: number;
  moq: number;
  sellerRating: number;
  isCompleteAssembly: boolean;
  url: string;
  dataQuality: DataQuality;
}

export interface EconomicsConfigDto {
  cnyRubRate: number;
  usdRubRate: number;
  logisticsMode: LogisticsMode;
  cargoRateUsdPerKg: number;
  aviaRateUsdPerKg: number;
  volumetricFactorKgPerM3: number;
  buyerFeePct: number;
  insurancePct: number;
  cratingFeeUsdFragile: number;
  moscowPickupRub: number;
  whiteFreightUsdPerKg: number;
  whiteDutyPct: number;
  whiteVatPct: number;
  whiteBrokerRubPerUnit: number;
  salesChannel: SalesChannel;
  avitoAdPct: number;
  stoAdPct: number;
  stoDiscountPct: number;
  taxPct: number;
  defectBufferPct: number;
  totalBudgetRub: number;
}

export const DEFAULT_ECONOMICS_CONFIG: EconomicsConfigDto = {
  cnyRubRate: 13.8,
  usdRubRate: 98.0,
  logisticsMode: 'cargo_auto',
  cargoRateUsdPerKg: 4.6,
  aviaRateUsdPerKg: 11.5,
  volumetricFactorKgPerM3: 180.0,
  buyerFeePct: 5.0,
  insurancePct: 2.0,
  cratingFeeUsdFragile: 14.0,
  moscowPickupRub: 350.0,
  whiteFreightUsdPerKg: 3.2,
  whiteDutyPct: 5.0,
  whiteVatPct: 20.0,
  whiteBrokerRubPerUnit: 1800.0,
  salesChannel: 'avito_b2c',
  avitoAdPct: 6.0,
  stoAdPct: 1.5,
  stoDiscountPct: 12.0,
  taxPct: 6.0,
  defectBufferPct: 5.0,
  totalBudgetRub: 300_000,
};

export interface UnitEconomicsResultDto {
  goodsCostRub: number;
  domesticShippingRub: number;
  buyerFeeRub: number;
  actualWeightKg: number;
  volumetricWeightKg: number;
  chargeableWeightKg: number;
  internationalFreightRub: number;
  insuranceRub: number;
  cratingRub: number;
  customsAndVatRub: number;
  moscowPickupRub: number;
  landedCostRub: number;
  expectedSellPriceRub: number;
  channelMarketingRub: number;
  taxRub: number;
  defectBufferRub: number;
  netProfitRub: number;
  roiPct: number;
  marginPct: number;
  profitPerKgRub: number;
}

export interface LiquidityResultDto {
  viewsScore: number;
  deficitScore: number;
  turnoverScore: number;
  demandScore: number;
  deficitRatio: number;
  liquidityScore: number;
}

export interface PartOpportunityDto {
  part: PartDto;
  vehicle: VehicleDto;
  ruSnapshot: RuSnapshotDto;
  cnQuote: CnQuoteDto;
  economics: UnitEconomicsResultDto;
  liquidity: LiquidityResultDto;
  capitalFitScore: number;
  logisticsSafetyScore: number;
  opportunityScore: number;
  warnings: string[];
}

export interface PortfolioItemDto {
  oemNumber: string;
  vehicleLabel: string;
  partNameRu: string;
  category: PartCategory;
  condition: PartCondition;
  qty: number;
  unitLandedCostRub: number;
  totalLandedCostRub: number;
  expectedRevenueRub: number;
  expectedNetProfitRub: number;
  roiPct: number;
  liquidityScore: number;
  opportunityScore: number;
  avgDaysToSell: number;
  totalWeightKg: number;
  dataQuality: DataQuality;
}

export interface PortfolioPlanDto {
  totalBudgetRub: number;
  purchasingCapRub: number;
  marketingReserveRub: number;
  safetyReserveRub: number;
  allocatedRub: number;
  unallocatedPurchasingRub: number;
  expectedRevenueRub: number;
  expectedNetProfitRub: number;
  blendedRoiPct: number;
  totalUnits: number;
  totalWeightKg: number;
  items: PortfolioItemDto[];
}

export interface DbStatsDto {
  vehicles: number;
  parts: number;
  ruSnapshots: number;
  cnQuotes: number;
  verifiedRu: number;
  verifiedCn: number;
}

export interface AnalyzeResponseDto {
  stats: DbStatsDto;
  config: EconomicsConfigDto;
  vehicles: Array<{ brand: string; model: string; cnName: string }>;
  opportunities: PartOpportunityDto[];
  portfolio: PortfolioPlanDto;
}

export interface CreateQuotePayloadDto {
  brand: string;
  model: string;
  cnName?: string;
  segment?: Segment;
  fleetSizeRf?: number;
  avgAgeYears?: number;
  oemNumber: string;
  nameRu: string;
  nameCn?: string;
  category?: PartCategory;
  condition?: PartCondition;
  weightKg?: number;
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
  isFragile?: boolean;
  b2bStoDemand?: StoDemand;
  notes?: string;
  ruSource?: string;
  ruMedianPriceRub: number;
  ruMinPriceRub?: number;
  listingsInStock?: number;
  listingsOnOrder?: number;
  avgViewsPerDay?: number;
  avgDaysToSell?: number;
  wordstatMonthly?: number;
  cnSource?: string;
  cnUnitPriceCny: number;
  cnDomesticShippingCny?: number;
  moq?: number;
  sellerRating?: number;
  cnUrl?: string;
}

export interface ParsedListingSignalsDto {
  extractedOems: string[];
  detectedCondition: PartCondition;
  isCompleteAssembly: boolean;
  trapReason: string | null;
}

export interface CsvImportResultDto {
  rowsProcessed: number;
  ruAdded: number;
  cnAdded: number;
  skippedTraps: number;
  errors: string[];
}

export interface CollectorStatusDto {
  id: string;
  name: string;
  market: 'cn' | 'ru';
  configured: boolean;
  mode: 'live' | 'unconfigured' | 'ready';
  envVar?: string;
  description: string;
}

export interface SyncRunResultDto {
  provider: string;
  configured: boolean;
  partsScanned: number;
  quotesSaved: number;
  trapsFiltered: number;
  errors: string[];
  startedAt: string;
  finishedAt: string;
}

export type CaptureSource = 'avito' | 'zzap' | '1688' | 'taobao' | 'xianyu';

export interface CapturedListingItemDto {
  title: string;
  price: number;
  currency: 'RUB' | 'CNY';
  condition?: PartCondition;
  inStock?: boolean;
  deliveryDays?: number;
  viewsToday?: number;
  externalId?: string;
  url?: string;
}

export interface BrowserCapturePayloadDto {
  source: CaptureSource;
  pageUrl: string;
  query: string;
  oemNumber?: string;
  brand?: string;
  model?: string;
  nameRu?: string;
  nameCn?: string;
  category?: PartCategory;
  condition?: PartCondition;
  weightKg?: number;
  items: CapturedListingItemDto[];
}

export interface BrowserCaptureResultDto {
  saved: boolean;
  matchedExistingPart: boolean;
  partId: number | null;
  vehicleLabel: string | null;
  oemNumber: string | null;
  source: CaptureSource;
  condition: PartCondition;
  currency: 'RUB' | 'CNY';
  itemsReceived: number;
  itemsUsed: number;
  trapsFiltered: number;
  outliersFiltered: number;
  medianPrice: number;
  minPrice: number;
  listingsInStock: number;
  listingsOnOrder: number;
  avgViewsPerDay: number | null;
  disappearedListings?: number;
  trackedDays?: number;
  estimatedDaysToSell?: number;
  message: string;
}

export interface PartLookupDto {
  found: boolean;
  partId?: number;
  oemNumber?: string;
  vehicleLabel?: string;
  brand?: string;
  model?: string;
  nameRu?: string;
  nameCn?: string;
  latestRuMedianRub?: number | null;
  latestCnPriceCny?: number | null;
}

export interface RecentCaptureItemDto {
  id: number;
  market: 'ru' | 'cn';
  source: string;
  oemNumber: string;
  vehicleLabel: string;
  partNameRu: string;
  condition: PartCondition;
  price: number;
  currency: 'RUB' | 'CNY';
  meta: string;
  dataQuality: DataQuality;
  capturedAt: string;
}

export interface DiscoverAvitoItemDto {
  title: string;
  snippet?: string;
  price: number;
  condition?: PartCondition;
  inStock?: boolean;
  externalId?: string;
  url?: string;
}

export interface DiscoverAvitoPayloadDto {
  brand: string;
  model: string;
  category?: PartCategory;
  autoSync1688?: boolean;
  pageUrl: string;
  query: string;
  items: DiscoverAvitoItemDto[];
}

export interface DiscoveredPartSummaryDto {
  oemNumber: string;
  nameRu: string;
  ruMedianPriceRub: number;
  listingsCount: number;
  cnPriceCny: number | null;
  cnQuotesSaved: number;
  cnUrl: string;
}

export interface DiscoverAvitoResultDto {
  itemsReceived: number;
  spamFiltered: number;
  trapsFiltered: number;
  noOemSkipped: number;
  uniqueOemsFound: number;
  partsSaved: number;
  cnQuotesSaved: number;
  syncErrors: string[];
  parts: DiscoveredPartSummaryDto[];
  message: string;
}

export interface ClearDemoResultDto {
  ruDeleted: number;
  cnDeleted: number;
  orphanPartsDeleted: number;
}

export interface Item1688SkuDto {
  skuId: string;
  specText: string;
  priceCny: number;
  stock: number | null;
  imageUrl: string;
  detectedCondition: PartCondition;
  isLikelyTrap: boolean;
  trapReason: string | null;
}

export interface Item1688DetailDto {
  itemId: string;
  title: string;
  shopName: string;
  productUrl: string;
  mainImage: string;
  minPriceCny: number;
  maxPriceCny: number;
  skus: Item1688SkuDto[];
  error?: string;
}

export interface Select1688SkuPayloadDto {
  unitPriceCny: number;
  condition: PartCondition;
  url: string;
  specText?: string;
}

export interface UpdateLiquidityPayloadDto {
  avgViewsPerDay?: number;
  avgDaysToSell?: number;
  wordstatMonthly?: number;
  b2bStoDemand?: StoDemand;
  fleetSizeRf?: number;
  condition?: PartCondition;
}

export interface UpdateLiquidityResultDto {
  updated: boolean;
  partId: number;
  snapshotId: number;
  demandVerified: boolean;
  avgViewsPerDay: number;
  avgDaysToSell: number;
  wordstatMonthly: number;
  b2bStoDemand: StoDemand;
  fleetSizeRf: number;
}

export interface RecordViewsSignalPayloadDto {
  oemNumber: string;
  viewsToday: number;
  totalViews?: number;
  condition?: PartCondition;
}

// --- Operations / Mini-ERP (Batches, Moscow Inventory, Sales & Realized P&L) ---

export type BatchStatus =
  | 'draft'
  | 'ordered_cn'
  | 'qc_china'
  | 'in_transit'
  | 'arrived_moscow'
  | 'completed';

export interface SaleRecordDto {
  id: number;
  inventoryItemId: number;
  channel: SalesChannel;
  qty: number;
  unitSellPriceRub: number;
  channelFeeRub: number;
  taxRub: number;
  customerName: string;
  invoiceNumber: string;
  soldAt: string;
  netProfitRub: number;
}

export interface InventoryItemDto {
  id: number;
  batchId: number;
  partId: number | null;
  oemNumber: string;
  vehicleLabel: string;
  partNameRu: string;
  nameCn: string;
  condition: PartCondition;
  cnUrl: string;
  qtyOrdered: number;
  qtySold: number;
  qtyAvailable: number;
  unitCostCny: number;
  unitLandedCostRub: number;
  targetSellPriceRub: number;
  stoPriceRub: number;
  qcPassed: boolean;
  sales: SaleRecordDto[];
}

export interface PurchaseBatchDto {
  id: number;
  code: string;
  buyerName: string;
  logisticsMode: LogisticsMode;
  trackingCode: string;
  cnyRubRate: number;
  status: BatchStatus;
  totalFreightRub: number;
  notes: string;
  createdAt: string;
  totalCostRub: number;
  totalUnits: number;
  soldUnits: number;
  items: InventoryItemDto[];
}

export interface PnlSummaryDto {
  totalInvestedRub: number;
  inTransitCostRub: number;
  inMoscowStockCostRub: number;
  totalRevenueRub: number;
  avitoRevenueRub: number;
  stoRevenueRub: number;
  totalCogsRub: number;
  totalFeesAndTaxRub: number;
  realizedNetProfitRub: number;
  realizedRoiPct: number;
  totalUnitsOrdered: number;
  totalUnitsInMoscow: number;
  totalUnitsSold: number;
}

export interface OperationsOverviewDto {
  pnl: PnlSummaryDto;
  batches: PurchaseBatchDto[];
}

export interface CreateBatchItemInputDto {
  partId?: number | null;
  oemNumber: string;
  vehicleLabel: string;
  partNameRu: string;
  nameCn?: string;
  condition?: PartCondition;
  cnUrl?: string;
  qtyOrdered: number;
  unitCostCny: number;
  unitLandedCostRub: number;
  targetSellPriceRub: number;
  stoPriceRub?: number;
}

export interface CreateBatchPayloadDto {
  code?: string;
  buyerName?: string;
  logisticsMode?: LogisticsMode;
  trackingCode?: string;
  cnyRubRate?: number;
  notes?: string;
  items?: CreateBatchItemInputDto[];
}

export interface UpdateBatchPayloadDto {
  buyerName?: string;
  trackingCode?: string;
  status?: BatchStatus;
  cnyRubRate?: number;
  totalFreightRub?: number;
  notes?: string;
}

export interface RecordSalePayloadDto {
  inventoryItemId: number;
  channel: SalesChannel;
  qty: number;
  unitSellPriceRub: number;
  channelFeeRub?: number;
  taxRub?: number;
  customerName?: string;
  invoiceNumber?: string;
}
