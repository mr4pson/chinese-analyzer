import { describe, expect, it } from 'vitest';
import { parseCsvRecords } from './csv-importer.service';

describe('parseCsvRecords', () => {
  it('parses standard comma-separated CSV with UTF-8 BOM', () => {
    const csv =
      '\uFEFFbrand,model,oem_number,name_ru,ru_median_price_rub,cn_unit_price_cny\n' +
      'Geely,Monjaro,8891807780,"Камера 360, передняя",17200,380\n';

    const records = parseCsvRecords(csv);
    expect(records).toHaveLength(1);
    expect(records[0].brand).toBe('Geely');
    expect(records[0].name_ru).toBe('Камера 360, передняя');
    expect(records[0].cn_unit_price_cny).toBe('380');
  });

  it('auto-detects semicolon-delimited Russian Excel CSV', () => {
    const csv =
      'brand;model;oem_number;name_ru;ru_median_price_rub;cn_unit_price_cny\r\n' +
      'Lixiang;L9;X01-36070011;Радар передний;39000;960\r\n';

    const records = parseCsvRecords(csv);
    expect(records).toHaveLength(1);
    expect(records[0].oem_number).toBe('X01-36070011');
    expect(records[0].ru_median_price_rub).toBe('39000');
  });
});
