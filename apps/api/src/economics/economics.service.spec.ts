import { describe, expect, it } from 'vitest';
import { CnQuoteDto, PartDto, RuSnapshotDto } from '@chinese-analyzer/shared';
import { EconomicsService } from './economics.service';

describe('EconomicsService', () => {
  const service = new EconomicsService();

  const sensor: PartDto = {
    id: 1,
    vehicleId: 1,
    oemNumber: '8891807780',
    nameRu: 'Камера 360',
    nameCn: '吉利星越L 前摄像头',
    category: 'sensors',
    weightKg: 0.3,
    lengthCm: 12,
    widthCm: 10,
    heightCm: 8,
    isFragile: true,
    b2bStoDemand: 'high',
    crossNumbers: [],
    notes: '',
  };

  const ru: RuSnapshotDto = {
    id: 1,
    partId: 1,
    source: 'avito',
    condition: 'oem_new',
    capturedAt: '2026-12-18T00:00:00Z',
    medianPriceRub: 17000,
    minPriceRub: 15000,
    listingsInStock: 3,
    listingsOnOrder: 10,
    avgViewsPerDay: 24,
    avgDaysToSell: 10,
    wordstatMonthly: 700,
    dataQuality: 'manual_verified',
  };

  const cn: CnQuoteDto = {
    id: 1,
    partId: 1,
    source: '1688',
    condition: 'oem_new',
    capturedAt: '2026-12-18T00:00:00Z',
    unitPriceCny: 390,
    domesticShippingCny: 12,
    moq: 1,
    sellerRating: 4.9,
    isCompleteAssembly: true,
    url: '',
    dataQuality: 'manual_verified',
  };

  it('calculates profitable cargo_auto economics for compact sensor without wooden crate overhead', () => {
    const res = service.calculate(sensor, ru, cn, {
      logisticsMode: 'cargo_auto',
      salesChannel: 'avito_b2c',
    });
    expect(res.netProfitRub).toBeGreaterThan(5000);
    expect(res.roiPct).toBeGreaterThan(70);
    expect(res.cratingRub).toBe(0); // < 1 kg fragile camera uses bubble wrap, not wooden crate
    expect(res.chargeableWeightKg).toBe(0.3);

    // Larger fragile headlight (>= 1 kg) DOES incur wooden crating fee
    const headlightRes = service.calculate(
      { ...sensor, category: 'optics', weightKg: 4, lengthCm: 64, widthCm: 32, heightCm: 28 },
      { ...ru, medianPriceRub: 55000 },
      { ...cn, unitPriceCny: 1200 },
    );
    expect(headlightRes.cratingRub).toBeGreaterThan(1000);
  });

  it('penalizes bulky bumper via volumetric weight', () => {
    const bumper: PartDto = {
      ...sensor,
      id: 2,
      oemNumber: '8888641122',
      category: 'body',
      weightKg: 6.5,
      lengthCm: 190,
      widthCm: 58,
      heightCm: 52,
    };
    const res = service.calculate(
      bumper,
      { ...ru, medianPriceRub: 39000 },
      { ...cn, unitPriceCny: 950, domesticShippingCny: 90 },
    );
    expect(res.volumetricWeightKg).toBeGreaterThan(90);
    expect(res.chargeableWeightKg).toBe(res.volumetricWeightKg);
    expect(res.netProfitRub).toBeLessThan(0);
  });

  it('adds customs duty, VAT, and broker fee in white logistics mode', () => {
    const cargo = service.calculate(sensor, ru, cn, { logisticsMode: 'cargo_auto' });
    const white = service.calculate(sensor, ru, cn, { logisticsMode: 'white' });
    expect(cargo.customsAndVatRub).toBe(0);
    expect(white.customsAndVatRub).toBeGreaterThan(2000);
  });

  it('applies B2B discount and lower marketing cost for sto_b2b channel', () => {
    const b2c = service.calculate(sensor, ru, cn, { salesChannel: 'avito_b2c' });
    const b2b = service.calculate(sensor, ru, cn, { salesChannel: 'sto_b2b' });
    expect(b2b.expectedSellPriceRub).toBeLessThan(b2c.expectedSellPriceRub);
    expect(b2b.channelMarketingRub).toBeLessThan(b2c.channelMarketingRub);
  });
});
