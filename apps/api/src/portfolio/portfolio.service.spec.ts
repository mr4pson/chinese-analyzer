import { describe, expect, it } from 'vitest';
import { EconomicsService } from '../economics/economics.service';
import { MarketPairInput, ScoringService } from '../scoring/scoring.service';
import { PortfolioService } from './portfolio.service';

describe('ScoringService & PortfolioService', () => {
  const economics = new EconomicsService();
  const scoring = new ScoringService(economics);
  const portfolio = new PortfolioService();

  const makePair = (
    id: number,
    brand: string,
    oem: string,
    ruMedian: number,
    cnCny: number,
    weightKg: number,
    dims: [number, number, number],
  ): MarketPairInput => ({
    vehicle: {
      id,
      brand,
      model: 'ModelX',
      cnName: '测试车',
      segment: 'premium',
      fleetSizeRf: 45000,
      avgAgeYears: 2,
    },
    part: {
      id,
      vehicleId: id,
      oemNumber: oem,
      nameRu: `Деталь ${oem}`,
      nameCn: `配件 ${oem}`,
      category: 'sensors',
      weightKg,
      lengthCm: dims[0],
      widthCm: dims[1],
      heightCm: dims[2],
      isFragile: false,
      b2bStoDemand: 'high',
      crossNumbers: [],
      notes: '',
    },
    ruSnapshot: {
      id,
      partId: id,
      source: 'avito',
      condition: 'oem_new',
      capturedAt: '2026-12-18T00:00:00Z',
      medianPriceRub: ruMedian,
      minPriceRub: ruMedian * 0.9,
      listingsInStock: 2,
      listingsOnOrder: 9,
      avgViewsPerDay: 22,
      avgDaysToSell: 11,
      wordstatMonthly: 550,
      dataQuality: 'manual_verified',
    },
    cnQuote: {
      id,
      partId: id,
      source: '1688',
      condition: 'oem_new',
      capturedAt: '2026-12-18T00:00:00Z',
      unitPriceCny: cnCny,
      domesticShippingCny: 15,
      moq: 1,
      sellerRating: 4.9,
      isCompleteAssembly: true,
      url: '',
      dataQuality: 'manual_verified',
    },
  });

  it('ranks compact high-ROI parts above bulky negative-ROI parts and fits 300k budget', () => {
    const pairs = [
      makePair(1, 'Lixiang', 'X01-36070011', 38500, 980, 0.65, [18, 14, 10]),
      makePair(2, 'Geely', '8891807780', 17000, 390, 0.28, [12, 10, 8]),
      makePair(3, 'Zeekr', '6608123401', 24500, 560, 0.95, [28, 12, 10]),
      makePair(4, 'Changan', 'S202011-0400', 14900, 320, 0.85, [26, 12, 10]),
      makePair(5, 'Geely', '8888641122', 39000, 950, 6.5, [190, 58, 52]), // bulky bumper
    ];

    const ranked = scoring.rankOpportunities(pairs, { totalBudgetRub: 300_000 });
    expect(ranked[ranked.length - 1].part.oemNumber).toBe('8888641122');
    expect(ranked[0].opportunityScore).toBeGreaterThan(80);

    const plan = portfolio.buildPlan(ranked, { totalBudgetRub: 300_000 });
    expect(plan.allocatedRub).toBeLessThanOrEqual(plan.purchasingCapRub);
    expect(plan.totalUnits).toBeGreaterThanOrEqual(4);
    expect(plan.expectedNetProfitRub).toBeGreaterThan(50_000);
    expect(plan.items.some((i) => i.oemNumber === '8888641122')).toBe(false);
  });
});
