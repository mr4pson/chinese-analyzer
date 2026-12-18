import { describe, expect, it } from 'vitest';
import { BrowserCaptureService } from './browser-capture.service';
import { OemTextParserService } from './oem-text-parser.service';

describe('BrowserCaptureService', () => {
  const service = new BrowserCaptureService(
    {} as never,
    new OemTextParserService(),
  );

  it('filters RU accessory traps, bait-low prices, and splits in-stock vs on-order', () => {
    const cleaned = service.cleanItems([
      { title: 'Стекло фары Geely Monjaro 8891807780', price: 2500, currency: 'RUB', inStock: true }, // trap
      { title: 'Фара Geely Monjaro 8891807780 оригинал (предоплата)', price: 1000, currency: 'RUB', inStock: false }, // bait-low outlier
      { title: 'Фара Geely Monjaro 8891807780 оригинал', price: 42000, currency: 'RUB', inStock: true, viewsToday: 18 },
      { title: 'Фара Geely Monjaro 8891807780 оригинал новая', price: 45000, currency: 'RUB', inStock: false, deliveryDays: 18, viewsToday: 24 },
      { title: 'Фара Geely Monjaro 8891807780 оригинал в наличии', price: 48000, currency: 'RUB', inStock: true, viewsToday: 21 },
    ]);

    expect(cleaned.trapsFiltered).toBe(1);
    expect(cleaned.outliersFiltered).toBe(1);
    expect(cleaned.itemsUsed).toBe(3);
    expect(cleaned.medianPrice).toBe(45000);
    expect(cleaned.minPrice).toBe(42000);
    expect(cleaned.listingsInStock).toBe(2);
    expect(cleaned.listingsOnOrder).toBe(1);
    expect(cleaned.avgViewsPerDay).toBe(21);
    expect(cleaned.dominantCondition).toBe('oem_new');
  });

  it('filters Chinese 1688 traps and identifies used Xianyu condition', () => {
    const cleaned = service.cleanItems([
      { title: '理想L9 雷达支架 X01-36070011', price: 35, currency: 'CNY' }, // trap bracket
      { title: '理想L9 毫米波雷达 X01-36070011 拆车原厂', price: 620, currency: 'CNY' },
      { title: '理想L9 前雷达 X01-36070011 原车拆车件', price: 680, currency: 'CNY' },
      { title: '理想L9 前毫米波雷达 X01-36070011 拆车', price: 700, currency: 'CNY' },
    ]);

    expect(cleaned.trapsFiltered).toBe(1);
    expect(cleaned.itemsUsed).toBe(3);
    expect(cleaned.medianPrice).toBe(680);
    expect(cleaned.minPrice).toBe(620);
    expect(cleaned.dominantCondition).toBe('used');
  });
});
