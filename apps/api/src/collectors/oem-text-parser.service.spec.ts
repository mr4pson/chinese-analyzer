import { describe, expect, it } from 'vitest';
import { OemTextParserService } from './oem-text-parser.service';

describe('OemTextParserService', () => {
  const parser = new OemTextParserService();

  it('extracts OEM and flags Chinese accessory traps', () => {
    const res = parser.parse('吉利星越L 前大灯灯罩 8891807780 原厂');
    expect(res.extractedOems).toContain('8891807780');
    expect(res.isCompleteAssembly).toBe(false);
    expect(res.detectedCondition).toBe('oem_new');
  });

  it('detects dismantled used OEM parts from Xianyu/China', () => {
    const res = parser.parse('理想L9 毫米波雷达 X01-36070011 拆车原厂件');
    expect(res.extractedOems).toContain('X01-36070011');
    expect(res.isCompleteAssembly).toBe(true);
    expect(res.detectedCondition).toBe('used');
  });

  it('detects aftermarket parts in Russian titles', () => {
    const res = parser.parse('Фара Chery 602001319AA аналог новая');
    expect(res.extractedOems).toContain('602001319AA');
    expect(res.detectedCondition).toBe('aftermarket');
  });

  it('extracts Haval/GWM/Tank 3-letter OEM codes like 3641100XKN01A', () => {
    const res = parser.parse('Датчик давления шин HAVAL 3641100XKN01A оригинал');
    expect(res.extractedOems).toContain('3641100XKN01A');

    const res2 = parser.parse('4121100XST01A');
    expect(res2.extractedOems).toContain('4121100XST01A');
  });

  it('prefers hyphenated Lixiang OEM over 10-digit numbers and detects standalone "бу"', () => {
    const oems = parser.extractOems('Фара правая Lixiang L9 X01-53011080 5301108063');
    expect(oems[0]).toBe('X01-53011080');

    expect(parser.detectCondition('Фара левая LiXiang L9 бу оригинал')).toBe('used');
    expect(parser.detectCondition('Фонарь задний левый б\\у Zeekr 001 рест 6608081070')).toBe('used');
    expect(parser.inferPartMeta('Фонарь задний левый Zeekr 001').cnPartTerm).toContain('尾灯');
    expect(parser.inferPartMeta('Фара ДХО Zeekr 001').cnPartTerm).toContain('日行灯');
    expect(parser.inferPartMeta('Решетка радиатора Jetour T2').category).toBe('body');
    expect(parser.checkCompleteAssembly('Кронштейн камеры Geely Monjaro 6013044200').isCompleteAssembly).toBe(false);
    expect(parser.buildChineseQuery('Lixiang', 'L7/L9', 'Фара правая Lixiang L9').cnPartQuery).toContain('理想L9');
  });
});
