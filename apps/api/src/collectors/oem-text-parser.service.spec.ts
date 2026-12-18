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
});
