import { describe, expect, it } from 'vitest';
import { DiscoveryService } from './discovery.service';
import { OemTextParserService } from './oem-text-parser.service';

describe('DiscoveryService & Storefront Spam Filter', () => {
  const parser = new OemTextParserService();
  const discovery = new DiscoveryService({} as never, parser, {} as never);

  it('rejects real Avito storefront placeholder ads from screenshots', () => {
    expect(
      parser.isStorefrontSpam(
        'Запчасти Zeekr',
        'Профессионально занимаемся подбором запчастей на Zeekr всех моделей. 6608409164',
      ).isSpam,
    ).toBe(true);

    expect(
      parser.isStorefrontSpam(
        'Запчасти на Geely Beelgy Knewstar новые',
        'При заказе необходимо уточнить наличие и цену! Цена Может Меняться!',
      ).isSpam,
    ).toBe(true);

    expect(
      parser.isStorefrontSpam(
        'Фара левая Geely Monjaro 8891807780 оригинал новая',
        'В наличии в Москве, отправка СДЭК в день заказа.',
      ).isSpam,
    ).toBe(false);
  });

  it('extracts and groups real OEMs while filtering spam, traps, and listings without OEM', () => {
    const res = discovery.extractDiscoveryBuckets({
      brand: 'Geely',
      model: 'Monjaro',
      pageUrl: 'https://www.avito.ru/all/zapchasti_i_aksessuary?q=Geely+Monjaro+фара',
      query: 'Geely Monjaro фара',
      items: [
        {
          title: 'Запчасти Zeekr',
          snippet: 'Профессионально занимаемся подбором запчастей всех моделей',
          price: 32165,
        },
        {
          title: 'Стекло фары Geely Monjaro 8891807780',
          price: 4500,
        },
        {
          title: 'Фара передняя Geely Monjaro новая без номера',
          price: 42000,
        },
        {
          title: 'Фара левая Geely Monjaro 8891807780 оригинал',
          snippet: 'В наличии в Москве',
          price: 46000,
          inStock: true,
        },
        {
          title: 'Фара Geely Monjaro 8891807780 оригинал под заказ',
          price: 41000,
          inStock: false,
        },
        {
          title: 'Камера передняя Geely Monjaro 8891435611 оригинал',
          price: 16500,
          inStock: true,
        },
      ],
    });

    expect(res.spamFiltered).toBe(1);
    expect(res.trapsFiltered).toBe(1);
    expect(res.noOemSkipped).toBe(1);
    expect(res.buckets).toHaveLength(2);
    expect(res.buckets[0].oem).toBe('8891807780');
    expect(res.buckets[0].prices).toEqual([46000, 41000]);
    expect(res.buckets[0].inStock).toBe(1);
    expect(res.buckets[0].onOrder).toBe(1);
  });
});
