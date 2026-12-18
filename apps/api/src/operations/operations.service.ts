import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  BatchStatus,
  InventoryItemDto,
  LogisticsMode,
  OperationsOverviewDto,
  PnlSummaryDto,
  PurchaseBatchDto,
  SaleRecordDto,
} from '@chinese-analyzer/shared';
import { AnalyticsService } from '../analytics/analytics.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateBatchDto,
  CreateBatchItemDto,
  RecordSaleDto,
  UpdateBatchDto,
  UpdateInventoryItemDto,
} from './dto/operations.dto';

export interface BuyerOrderCsvRow {
  vehicleLabel: string;
  oemNumber: string;
  partNameRu: string;
  nameCn: string;
  condition: string;
  qty: number;
  currentPriceCny: number;
  maxTargetPriceCny: number;
  cnUrl: string;
  estWeightKg: number;
  notes: string;
}

export interface StoPriceListRow {
  vehicleLabel: string;
  oemNumber: string;
  partNameRu: string;
  condition: string;
  qtyAvailable: number;
  stoPriceRub: number;
  avitoPriceRub: number;
  statusLabel: string;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function csvCell(val: string | number): string {
  const s = String(val ?? '').replace(/\r?\n/g, ' ');
  if (s.includes(';') || s.includes('"') || s.includes(',')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Pure P&L aggregator across all purchase batches, inventory, and realized sales.
 */
export function calculatePnlSummary(batches: PurchaseBatchDto[]): PnlSummaryDto {
  let totalInvestedRub = 0;
  let inTransitCostRub = 0;
  let inMoscowStockCostRub = 0;
  let totalRevenueRub = 0;
  let avitoRevenueRub = 0;
  let stoRevenueRub = 0;
  let totalCogsRub = 0;
  let totalFeesAndTaxRub = 0;
  let totalUnitsOrdered = 0;
  let totalUnitsInMoscow = 0;
  let totalUnitsSold = 0;

  for (const batch of batches) {
    const isTransit = ['ordered_cn', 'qc_china', 'in_transit'].includes(
      batch.status,
    );
    const isMoscow = ['arrived_moscow', 'completed'].includes(batch.status);

    for (const item of batch.items) {
      const itemTotalInvested = item.qtyOrdered * item.unitLandedCostRub;
      totalInvestedRub += itemTotalInvested;
      totalUnitsOrdered += item.qtyOrdered;
      totalUnitsSold += item.qtySold;

      const remainingCost = item.qtyAvailable * item.unitLandedCostRub;
      if (isTransit) {
        inTransitCostRub += remainingCost;
      } else if (isMoscow) {
        inMoscowStockCostRub += remainingCost;
        totalUnitsInMoscow += item.qtyAvailable;
      }

      for (const sale of item.sales) {
        const rev = sale.qty * sale.unitSellPriceRub;
        totalRevenueRub += rev;
        if (sale.channel === 'avito_b2c') {
          avitoRevenueRub += rev;
        } else {
          stoRevenueRub += rev;
        }
        totalCogsRub += sale.qty * item.unitLandedCostRub;
        totalFeesAndTaxRub += sale.channelFeeRub + sale.taxRub;
      }
    }
  }

  const realizedNetProfitRub =
    totalRevenueRub - totalCogsRub - totalFeesAndTaxRub;
  const realizedRoiPct =
    totalCogsRub > 0 ? (realizedNetProfitRub / totalCogsRub) * 100 : 0;

  return {
    totalInvestedRub: round2(totalInvestedRub),
    inTransitCostRub: round2(inTransitCostRub),
    inMoscowStockCostRub: round2(inMoscowStockCostRub),
    totalRevenueRub: round2(totalRevenueRub),
    avitoRevenueRub: round2(avitoRevenueRub),
    stoRevenueRub: round2(stoRevenueRub),
    totalCogsRub: round2(totalCogsRub),
    totalFeesAndTaxRub: round2(totalFeesAndTaxRub),
    realizedNetProfitRub: round2(realizedNetProfitRub),
    realizedRoiPct: round1(realizedRoiPct),
    totalUnitsOrdered,
    totalUnitsInMoscow,
    totalUnitsSold,
  };
}

/**
 * Reverse unit-economics helper: given expected RU sell price & target ROI%,
 * estimates maximum CNY purchase price you should pay the buyer in China.
 */
export function calculateMaxTargetPriceCny(
  expectedSellRub: number,
  nonGoodsLandedRub: number,
  cnyRubRate: number,
  targetRoiPct = 60,
): number {
  if (expectedSellRub <= 0 || cnyRubRate <= 0) return 0;
  // Net sale proceeds after ~12% (Avito 6% + tax 6%)
  const netProceeds = expectedSellRub * 0.88;
  // netProceeds = landed * (1 + targetRoi + 0.05 defect)
  const maxLandedRub = netProceeds / (1 + targetRoiPct / 100 + 0.05);
  // maxLandedRub = goodsRub * 1.07 (buyer 5% + ins 2%) + nonGoodsLandedRub
  const maxGoodsRub = (maxLandedRub - nonGoodsLandedRub) / 1.07;
  if (maxGoodsRub <= 0) return 0;
  return Math.max(0, Math.floor(maxGoodsRub / cnyRubRate));
}

/**
 * UTF-8 BOM semicolon-delimited CSV for Russian Excel -> ready to send to Guangzhou buyer.
 */
export function buildBuyerOrderCsv(rows: BuyerOrderCsvRow[]): string {
  const header = [
    'Авто',
    'OEM-артикул',
    'Название (RU)',
    'Поиск / Название (CN)',
    'Состояние',
    'Кол-во (шт)',
    'Ориентир 1688 (¥)',
    'Макс. цена выкупа для ROI 60% (¥)',
    'Ссылка 1688',
    'Факт цена байера (¥)',
    'Оригинал / Аналог (заполнить байеру)',
    'Факт вес с коробкой (кг)',
    'Заметка',
  ];

  const lines = [
    header.map(csvCell).join(';'),
    ...rows.map((r) =>
      [
        r.vehicleLabel,
        r.oemNumber,
        r.partNameRu,
        r.nameCn,
        r.condition,
        r.qty,
        r.currentPriceCny,
        r.maxTargetPriceCny,
        r.cnUrl,
        '', // buyer fills actual quote
        '', // buyer confirms OEM vs Aftermarket
        r.estWeightKg,
        r.notes,
      ]
        .map(csvCell)
        .join(';'),
    ),
  ];

  return '\uFEFF' + lines.join('\r\n');
}

export function buildStoPriceListCsv(rows: StoPriceListRow[]): string {
  const header = [
    'Автомобиль',
    'OEM-артикул',
    'Наименование запчасти',
    'Состояние',
    'Остаток (шт)',
    'Цена для СТО (₽, безнал ИП / УПД)',
    'Розница Авито (₽)',
    'Статус',
  ];

  const lines = [
    header.map(csvCell).join(';'),
    ...rows.map((r) =>
      [
        r.vehicleLabel,
        r.oemNumber,
        r.partNameRu,
        r.condition === 'used' ? 'Б/У оригинал' : 'Новый оригинал',
        r.qtyAvailable,
        Math.round(r.stoPriceRub),
        Math.round(r.avitoPriceRub),
        r.statusLabel,
      ]
        .map(csvCell)
        .join(';'),
    ),
  ];

  return '\uFEFF' + lines.join('\r\n');
}

export function buildStoTelegramText(rows: StoPriceListRow[]): string {
  if (rows.length === 0) {
    return 'Пока нет позиций на складе в Москве (добавьте партию со статусом "Прибыло в Москву" или отметьте позиции в пути).';
  }

  const fmt = (n: number) =>
    new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(n);

  const lines: string[] = [
    '🚗 АВТОЗАПЧАСТИ НА КИТАЙСКИЕ АВТО — В НАЛИЧИИ В МОСКВЕ',
    '✅ Быстрая доставка курьером по Москве день-в-день / СДЭК по РФ',
    '📄 Работаем с СТО по безналу на ИП (счёт + УПД без НДС)',
    '',
  ];

  for (const r of rows) {
    const condLabel = r.condition === 'used' ? 'б/у ориг.' : 'новая';
    lines.push(
      `• ${r.vehicleLabel} | ${r.oemNumber} — ${r.partNameRu} (${condLabel}, ${r.qtyAvailable} шт.) — ${fmt(r.stoPriceRub)} ₽ [${r.statusLabel}]`,
    );
  }

  lines.push('');
  lines.push('📩 По наличию, резерву и заказу редких OEM из Китая — пишите в личку!');
  return lines.join('\n');
}

@Injectable()
export class OperationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly analyticsService: AnalyticsService,
  ) {}

  private mapBatch(
    row: {
      id: number;
      code: string;
      buyerName: string;
      logisticsMode: string;
      trackingCode: string;
      cnyRubRate: number;
      status: BatchStatus;
      totalFreightRub: number;
      notes: string;
      createdAt: Date;
      items: Array<{
        id: number;
        batchId: number;
        partId: number | null;
        oemNumber: string;
        vehicleLabel: string;
        partNameRu: string;
        nameCn: string;
        condition: 'oem_new' | 'aftermarket' | 'used';
        cnUrl: string;
        qtyOrdered: number;
        qtySold: number;
        unitCostCny: number;
        unitLandedCostRub: number;
        targetSellPriceRub: number;
        stoPriceRub: number;
        qcPassed: boolean;
        sales: Array<{
          id: number;
          inventoryItemId: number;
          channel: 'avito_b2c' | 'sto_b2b';
          qty: number;
          unitSellPriceRub: number;
          channelFeeRub: number;
          taxRub: number;
          customerName: string;
          invoiceNumber: string;
          soldAt: Date;
        }>;
      }>;
    },
  ): PurchaseBatchDto {
    const items: InventoryItemDto[] = row.items.map((item) => {
      const sales: SaleRecordDto[] = item.sales.map((s) => ({
        id: s.id,
        inventoryItemId: s.inventoryItemId,
        channel: s.channel,
        qty: s.qty,
        unitSellPriceRub: s.unitSellPriceRub,
        channelFeeRub: s.channelFeeRub,
        taxRub: s.taxRub,
        customerName: s.customerName,
        invoiceNumber: s.invoiceNumber,
        soldAt: s.soldAt.toISOString(),
        netProfitRub: round2(
          s.qty * s.unitSellPriceRub -
            s.qty * item.unitLandedCostRub -
            s.channelFeeRub -
            s.taxRub,
        ),
      }));

      return {
        id: item.id,
        batchId: item.batchId,
        partId: item.partId,
        oemNumber: item.oemNumber,
        vehicleLabel: item.vehicleLabel,
        partNameRu: item.partNameRu,
        nameCn: item.nameCn,
        condition: item.condition,
        cnUrl: item.cnUrl,
        qtyOrdered: item.qtyOrdered,
        qtySold: item.qtySold,
        qtyAvailable: Math.max(0, item.qtyOrdered - item.qtySold),
        unitCostCny: item.unitCostCny,
        unitLandedCostRub: item.unitLandedCostRub,
        targetSellPriceRub: item.targetSellPriceRub,
        stoPriceRub: item.stoPriceRub,
        qcPassed: item.qcPassed,
        sales,
      };
    });

    const totalCostRub = round2(
      items.reduce((acc, i) => acc + i.qtyOrdered * i.unitLandedCostRub, 0),
    );
    const totalUnits = items.reduce((acc, i) => acc + i.qtyOrdered, 0);
    const soldUnits = items.reduce((acc, i) => acc + i.qtySold, 0);

    return {
      id: row.id,
      code: row.code,
      buyerName: row.buyerName,
      logisticsMode: row.logisticsMode as LogisticsMode,
      trackingCode: row.trackingCode,
      cnyRubRate: row.cnyRubRate,
      status: row.status,
      totalFreightRub: row.totalFreightRub,
      notes: row.notes,
      createdAt: row.createdAt.toISOString(),
      totalCostRub,
      totalUnits,
      soldUnits,
      items,
    };
  }

  async getOverview(): Promise<OperationsOverviewDto> {
    const rows = await this.prisma.purchaseBatch.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: {
        items: {
          orderBy: { id: 'asc' },
          include: {
            sales: { orderBy: [{ soldAt: 'desc' }, { id: 'desc' }] },
          },
        },
      },
    });

    const batches = rows.map((r) => this.mapBatch(r));
    const pnl = calculatePnlSummary(batches);
    return { pnl, batches };
  }

  async createBatch(dto: CreateBatchDto): Promise<PurchaseBatchDto> {
    const now = new Date();
    const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
    const prefix = `BATCH-${ym}-`;
    let code = dto.code?.trim();
    if (!code) {
      const existing = await this.prisma.purchaseBatch.findMany({
        where: { code: { startsWith: prefix } },
        select: { code: true },
      });
      let maxSeq = 0;
      for (const row of existing) {
        const m = row.code.match(/-(\d+)$/);
        if (m) {
          maxSeq = Math.max(maxSeq, parseInt(m[1], 10));
        }
      }
      code = `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
    }

    const created = await this.prisma.purchaseBatch.create({
      data: {
        code,
        buyerName: dto.buyerName?.trim() || 'Байер Гуанчжоу',
        logisticsMode: dto.logisticsMode ?? 'cargo_auto',
        trackingCode: dto.trackingCode?.trim() ?? '',
        cnyRubRate: dto.cnyRubRate ?? 13.8,
        status: 'draft',
        notes: dto.notes?.trim() ?? '',
        items: dto.items?.length
          ? {
              create: dto.items.map((i) => ({
                partId: i.partId ?? null,
                oemNumber: i.oemNumber.trim().toUpperCase(),
                vehicleLabel: i.vehicleLabel.trim(),
                partNameRu: i.partNameRu.trim(),
                nameCn: i.nameCn?.trim() ?? '',
                condition: i.condition ?? 'oem_new',
                cnUrl: i.cnUrl?.trim() ?? '',
                qtyOrdered: i.qtyOrdered,
                unitCostCny: i.unitCostCny,
                unitLandedCostRub: i.unitLandedCostRub,
                targetSellPriceRub: i.targetSellPriceRub,
                stoPriceRub:
                  i.stoPriceRub && i.stoPriceRub > 0
                    ? i.stoPriceRub
                    : Math.round(i.targetSellPriceRub * 0.9),
              })),
            }
          : undefined,
      },
      include: {
        items: { include: { sales: true } },
      },
    });

    return this.mapBatch(created);
  }

  async updateBatch(
    id: number,
    dto: UpdateBatchDto,
  ): Promise<PurchaseBatchDto> {
    const updated = await this.prisma.purchaseBatch.update({
      where: { id },
      data: {
        ...(dto.buyerName !== undefined ? { buyerName: dto.buyerName.trim() } : {}),
        ...(dto.trackingCode !== undefined
          ? { trackingCode: dto.trackingCode.trim() }
          : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.cnyRubRate !== undefined ? { cnyRubRate: dto.cnyRubRate } : {}),
        ...(dto.totalFreightRub !== undefined
          ? { totalFreightRub: dto.totalFreightRub }
          : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes.trim() } : {}),
      },
      include: {
        items: { include: { sales: true } },
      },
    });
    return this.mapBatch(updated);
  }

  async deleteBatch(id: number): Promise<{ deleted: boolean }> {
    const res = await this.prisma.purchaseBatch.deleteMany({ where: { id } });
    return { deleted: res.count > 0 };
  }

  async addItemToBatch(
    batchId: number,
    dto: CreateBatchItemDto,
  ): Promise<InventoryItemDto> {
    const batch = await this.prisma.purchaseBatch.findUnique({
      where: { id: batchId },
    });
    if (!batch) {
      throw new NotFoundException(`Партия #${batchId} не найдена`);
    }

    const item = await this.prisma.inventoryItem.create({
      data: {
        batchId,
        partId: dto.partId ?? null,
        oemNumber: dto.oemNumber.trim().toUpperCase(),
        vehicleLabel: dto.vehicleLabel.trim(),
        partNameRu: dto.partNameRu.trim(),
        nameCn: dto.nameCn?.trim() ?? '',
        condition: dto.condition ?? 'oem_new',
        cnUrl: dto.cnUrl?.trim() ?? '',
        qtyOrdered: dto.qtyOrdered,
        unitCostCny: dto.unitCostCny,
        unitLandedCostRub: dto.unitLandedCostRub,
        targetSellPriceRub: dto.targetSellPriceRub,
        stoPriceRub:
          dto.stoPriceRub && dto.stoPriceRub > 0
            ? dto.stoPriceRub
            : Math.round(dto.targetSellPriceRub * 0.9),
      },
      include: { sales: true },
    });

    return {
      ...item,
      qtyAvailable: item.qtyOrdered - item.qtySold,
      sales: [],
    };
  }

  async updateInventoryItem(
    id: number,
    dto: UpdateInventoryItemDto,
  ): Promise<InventoryItemDto> {
    const updated = await this.prisma.inventoryItem.update({
      where: { id },
      data: {
        ...(dto.qcPassed !== undefined ? { qcPassed: dto.qcPassed } : {}),
        ...(dto.qtyOrdered !== undefined ? { qtyOrdered: dto.qtyOrdered } : {}),
        ...(dto.unitCostCny !== undefined ? { unitCostCny: dto.unitCostCny } : {}),
        ...(dto.unitLandedCostRub !== undefined
          ? { unitLandedCostRub: dto.unitLandedCostRub }
          : {}),
        ...(dto.targetSellPriceRub !== undefined
          ? { targetSellPriceRub: dto.targetSellPriceRub }
          : {}),
        ...(dto.stoPriceRub !== undefined ? { stoPriceRub: dto.stoPriceRub } : {}),
      },
      include: { sales: true },
    });

    return {
      ...updated,
      qtyAvailable: Math.max(0, updated.qtyOrdered - updated.qtySold),
      sales: updated.sales.map((s) => ({
        ...s,
        soldAt: s.soldAt.toISOString(),
        netProfitRub: round2(
          s.qty * s.unitSellPriceRub -
            s.qty * updated.unitLandedCostRub -
            s.channelFeeRub -
            s.taxRub,
        ),
      })),
    };
  }

  async deleteInventoryItem(id: number): Promise<{ deleted: boolean }> {
    const res = await this.prisma.inventoryItem.deleteMany({ where: { id } });
    return { deleted: res.count > 0 };
  }

  async recordSale(dto: RecordSaleDto): Promise<SaleRecordDto> {
    const item = await this.prisma.inventoryItem.findUnique({
      where: { id: dto.inventoryItemId },
    });
    if (!item) {
      throw new NotFoundException(`Позиция склада #${dto.inventoryItemId} не найдена`);
    }
    const available = item.qtyOrdered - item.qtySold;
    if (dto.qty > available) {
      throw new BadRequestException(
        `Нельзя продать ${dto.qty} шт. — в остатке только ${available} шт.`,
      );
    }

    const defaultTax =
      dto.channel === 'sto_b2b'
        ? round2(dto.qty * dto.unitSellPriceRub * 0.06)
        : 0;
    const taxRub = dto.taxRub ?? defaultTax;
    const channelFeeRub = dto.channelFeeRub ?? 0;

    const [sale] = await this.prisma.$transaction([
      this.prisma.saleRecord.create({
        data: {
          inventoryItemId: item.id,
          channel: dto.channel,
          qty: dto.qty,
          unitSellPriceRub: dto.unitSellPriceRub,
          channelFeeRub,
          taxRub,
          customerName: dto.customerName?.trim() ?? '',
          invoiceNumber: dto.invoiceNumber?.trim() ?? '',
        },
      }),
      this.prisma.inventoryItem.update({
        where: { id: item.id },
        data: { qtySold: { increment: dto.qty } },
      }),
    ]);

    return {
      id: sale.id,
      inventoryItemId: sale.inventoryItemId,
      channel: sale.channel,
      qty: sale.qty,
      unitSellPriceRub: sale.unitSellPriceRub,
      channelFeeRub: sale.channelFeeRub,
      taxRub: sale.taxRub,
      customerName: sale.customerName,
      invoiceNumber: sale.invoiceNumber,
      soldAt: sale.soldAt.toISOString(),
      netProfitRub: round2(
        sale.qty * sale.unitSellPriceRub -
          sale.qty * item.unitLandedCostRub -
          sale.channelFeeRub -
          sale.taxRub,
      ),
    };
  }

  async deleteSale(saleId: number): Promise<{ deleted: boolean }> {
    const sale = await this.prisma.saleRecord.findUnique({
      where: { id: saleId },
    });
    if (!sale) return { deleted: false };

    await this.prisma.$transaction([
      this.prisma.saleRecord.delete({ where: { id: saleId } }),
      this.prisma.inventoryItem.update({
        where: { id: sale.inventoryItemId },
        data: { qtySold: { decrement: sale.qty } },
      }),
    ]);
    return { deleted: true };
  }

  async generateBuyerOrderCsv(options: {
    batchId?: number;
    budget?: number;
    cnyRate?: number;
  }): Promise<{ filename: string; csv: string }> {
    const rows: BuyerOrderCsvRow[] = [];

    if (options.batchId) {
      const batch = await this.prisma.purchaseBatch.findUnique({
        where: { id: options.batchId },
        include: { items: { include: { part: true } } },
      });
      if (!batch) {
        throw new NotFoundException(`Партия #${options.batchId} не найдена`);
      }

      for (const item of batch.items) {
        const estNonGoods = Math.max(
          500,
          item.unitLandedCostRub - item.unitCostCny * batch.cnyRubRate,
        );
        rows.push({
          vehicleLabel: item.vehicleLabel,
          oemNumber: item.oemNumber,
          partNameRu: item.partNameRu,
          nameCn: item.nameCn || item.part?.nameCn || '',
          condition: item.condition,
          qty: item.qtyOrdered,
          currentPriceCny: item.unitCostCny,
          maxTargetPriceCny: calculateMaxTargetPriceCny(
            item.targetSellPriceRub,
            estNonGoods,
            batch.cnyRubRate,
          ),
          cnUrl: item.cnUrl,
          estWeightKg: item.part?.weightKg ?? 1.0,
          notes: batch.notes,
        });
      }

      return {
        filename: `buyer-order-${batch.code}.csv`,
        csv: buildBuyerOrderCsv(rows),
      };
    }

    // Export directly from live optimized 300k portfolio
    const analysis = await this.analyticsService.analyze({
      budget: options.budget ?? 300_000,
      cnyRate: options.cnyRate ?? 13.8,
    });

    const oppMap = new Map(
      analysis.opportunities.map((o) => [
        `${o.part.oemNumber}::${o.ruSnapshot.condition}`,
        o,
      ]),
    );

    const sourceList =
      analysis.portfolio.items.length > 0
        ? analysis.portfolio.items.map((pi) => ({
            qty: pi.qty,
            opp: oppMap.get(`${pi.oemNumber}::${pi.condition}`),
          }))
        : analysis.opportunities
            .filter((o) => o.economics.netProfitRub > 0)
            .slice(0, 15)
            .map((opp) => ({ qty: 1, opp }));

    for (const entry of sourceList) {
      const o = entry.opp;
      if (!o) continue;
      const nonGoodsRub =
        o.economics.landedCostRub -
        o.economics.goodsCostRub -
        o.economics.buyerFeeRub -
        o.economics.insuranceRub;

      rows.push({
        vehicleLabel: `${o.vehicle.brand} ${o.vehicle.model}`,
        oemNumber: o.part.oemNumber,
        partNameRu: o.part.nameRu,
        nameCn: o.part.nameCn,
        condition: o.ruSnapshot.condition,
        qty: entry.qty,
        currentPriceCny: o.cnQuote.unitPriceCny,
        maxTargetPriceCny: calculateMaxTargetPriceCny(
          o.economics.expectedSellPriceRub,
          nonGoodsRub,
          analysis.config.cnyRubRate,
        ),
        cnUrl: o.cnQuote.url,
        estWeightKg: o.part.weightKg,
        notes: o.part.notes,
      });
    }

    return {
      filename: `buyer-order-portfolio-${Math.round(analysis.config.totalBudgetRub)}.csv`,
      csv: buildBuyerOrderCsv(rows),
    };
  }

  async generateStoPriceList(includeInTransit = true): Promise<{
    csv: string;
    telegramText: string;
    count: number;
  }> {
    const allowedStatuses: BatchStatus[] = includeInTransit
      ? ['arrived_moscow', 'in_transit', 'qc_china', 'ordered_cn', 'draft']
      : ['arrived_moscow'];

    const batches = await this.prisma.purchaseBatch.findMany({
      where: { status: { in: allowedStatuses } },
      orderBy: [{ status: 'asc' }, { id: 'desc' }],
      include: { items: true },
    });

    const statusLabels: Record<BatchStatus, string> = {
      arrived_moscow: 'В наличии в Москве',
      in_transit: 'В пути (приход 7–14 дн.)',
      qc_china: 'На складе в КНР',
      ordered_cn: 'Заказано в КНР',
      draft: 'Под заказ / План',
      completed: 'Продано',
    };

    const rows: StoPriceListRow[] = [];
    for (const b of batches) {
      for (const item of b.items) {
        const available = item.qtyOrdered - item.qtySold;
        if (available <= 0) continue;
        rows.push({
          vehicleLabel: item.vehicleLabel,
          oemNumber: item.oemNumber,
          partNameRu: item.partNameRu,
          condition: item.condition,
          qtyAvailable: available,
          stoPriceRub:
            item.stoPriceRub > 0
              ? item.stoPriceRub
              : Math.round(item.targetSellPriceRub * 0.9),
          avitoPriceRub: item.targetSellPriceRub,
          statusLabel: statusLabels[b.status],
        });
      }
    }

    return {
      csv: buildStoPriceListCsv(rows),
      telegramText: buildStoTelegramText(rows),
      count: rows.length,
    };
  }
}
