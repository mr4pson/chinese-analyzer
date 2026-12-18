import { describe, expect, it } from 'vitest';
import { PurchaseBatchDto } from '@chinese-analyzer/shared';
import {
  buildBuyerOrderCsv,
  buildStoPriceListCsv,
  buildStoTelegramText,
  calculateMaxTargetPriceCny,
  calculatePnlSummary,
} from './operations.service';

describe('OperationsService pure calculators & exporters', () => {
  it('computes realized P&L across transit and Moscow stock with Avito + STO revenue split', () => {
    const batches: PurchaseBatchDto[] = [
      {
        id: 1,
        code: 'BATCH-202612-001',
        buyerName: 'Guangzhou Buyer',
        logisticsMode: 'cargo_auto',
        trackingCode: 'TRK-1',
        cnyRubRate: 13.8,
        status: 'arrived_moscow',
        totalFreightRub: 4500,
        notes: '',
        createdAt: '2026-12-18T00:00:00Z',
        totalCostRub: 30000,
        totalUnits: 5,
        soldUnits: 3,
        items: [
          {
            id: 10,
            batchId: 1,
            partId: 21,
            oemNumber: '8889021206',
            vehicleLabel: 'Geely Monjaro',
            partNameRu: 'Камера 360 передняя',
            nameCn: '吉利星越L 摄像头',
            condition: 'oem_new',
            cnUrl: 'https://detail.1688.com/offer/1076931236637.html',
            qtyOrdered: 5,
            qtySold: 3,
            qtyAvailable: 2,
            unitCostCny: 350,
            unitLandedCostRub: 6000,
            targetSellPriceRub: 14000,
            stoPriceRub: 12500,
            qcPassed: true,
            sales: [
              {
                id: 100,
                inventoryItemId: 10,
                channel: 'avito_b2c',
                qty: 2,
                unitSellPriceRub: 14000,
                channelFeeRub: 1200,
                taxRub: 0,
                customerName: 'Авито Доставка',
                invoiceNumber: '',
                soldAt: '2026-12-18T10:00:00Z',
                netProfitRub: 14800,
              },
              {
                id: 101,
                inventoryItemId: 10,
                channel: 'sto_b2b',
                qty: 1,
                unitSellPriceRub: 12500,
                channelFeeRub: 500,
                taxRub: 750,
                customerName: 'СТО Китай-Авто',
                invoiceNumber: 'УПД-001',
                soldAt: '2026-12-18T11:00:00Z',
                netProfitRub: 5250,
              },
            ],
          },
        ],
      },
      {
        id: 2,
        code: 'BATCH-202612-002',
        buyerName: 'Guangzhou Buyer',
        logisticsMode: 'cargo_auto',
        trackingCode: 'TRK-2',
        cnyRubRate: 13.8,
        status: 'in_transit',
        totalFreightRub: 8000,
        notes: '',
        createdAt: '2026-12-18T05:00:00Z',
        totalCostRub: 30000,
        totalUnits: 1,
        soldUnits: 0,
        items: [
          {
            id: 11,
            batchId: 2,
            partId: 152,
            oemNumber: 'F26-4421010',
            vehicleLabel: 'Jetour T2',
            partNameRu: 'Фара левая LED',
            nameCn: '捷途旅行者 前大灯',
            condition: 'oem_new',
            cnUrl: '',
            qtyOrdered: 1,
            qtySold: 0,
            qtyAvailable: 1,
            unitCostCny: 1550,
            unitLandedCostRub: 30000,
            targetSellPriceRub: 57000,
            stoPriceRub: 52000,
            qcPassed: true,
            sales: [],
          },
        ],
      },
    ];

    const pnl = calculatePnlSummary(batches);
    expect(pnl.totalInvestedRub).toBe(60000);
    expect(pnl.inMoscowStockCostRub).toBe(12000); // 2 * 6000
    expect(pnl.inTransitCostRub).toBe(30000);
    expect(pnl.avitoRevenueRub).toBe(28000);
    expect(pnl.stoRevenueRub).toBe(12500);
    expect(pnl.totalRevenueRub).toBe(40500);
    expect(pnl.totalCogsRub).toBe(18000); // 3 * 6000
    expect(pnl.totalFeesAndTaxRub).toBe(2450); // 1200 + 500 + 750
    expect(pnl.realizedNetProfitRub).toBe(20050);
    expect(pnl.realizedRoiPct).toBeCloseTo(111.4, 1);
    expect(pnl.totalUnitsInMoscow).toBe(2);
    expect(pnl.totalUnitsSold).toBe(3);
  });

  it('reverse-calculates max target CNY price and formats Russian Excel CSV + STO Telegram text', () => {
    const maxCny = calculateMaxTargetPriceCny(14000, 700, 13.8, 60);
    expect(maxCny).toBeGreaterThan(350);
    expect(maxCny).toBeLessThan(550);

    const buyerCsv = buildBuyerOrderCsv([
      {
        vehicleLabel: 'Geely Monjaro',
        oemNumber: '8889021206',
        partNameRu: 'Камера 360',
        nameCn: '吉利星越L 摄像头',
        condition: 'oem_new',
        qty: 3,
        currentPriceCny: 350,
        maxTargetPriceCny: maxCny,
        cnUrl: 'https://detail.1688.com/offer/1076931236637.html',
        estWeightKg: 0.3,
        notes: 'Проверить оригинал',
      },
    ]);
    expect(buyerCsv.startsWith('\uFEFF')).toBe(true);
    expect(buyerCsv).toContain(';8889021206;');

    const stoRows = [
      {
        vehicleLabel: 'Geely Monjaro',
        oemNumber: '8889021206',
        partNameRu: 'Камера 360',
        condition: 'oem_new',
        qtyAvailable: 2,
        stoPriceRub: 12500,
        avitoPriceRub: 14000,
        statusLabel: 'В наличии в Москве',
      },
    ];
    const stoCsv = buildStoPriceListCsv(stoRows);
    expect(stoCsv).toContain('Цена для СТО');
    const tg = buildStoTelegramText(stoRows);
    expect(tg).toContain('В НАЛИЧИИ В МОСКВЕ');
    expect(tg).toContain('8889021206');
  });
});
