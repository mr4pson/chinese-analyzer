import { Injectable } from '@nestjs/common';
import { ParsedListingSignalsDto, PartCondition } from '@chinese-analyzer/shared';

const OEM_PATTERNS: RegExp[] = [
  /\b\d{10}\b/g, // 10-digit numeric (Geely, Zeekr, BYD)
  /\b[A-Z]\d{2}-\d{7}[A-Z]{0,2}\b/g, // Chery e.g. T15-3703010
  /\b\d{9}[A-Z]{1,3}\b/g, // Chery/Exeed e.g. 602001319AA
  /\b[A-Z]{1,3}\d{2,4}-[A-Z0-9]{4,10}\b/g, // Lixiang/Changan/Voyah
  /\b\d{6,7}[A-Z]{2,4}\d{2}[A-Z0-9]?\b/g, // Haval/GWM/Tank e.g. 3641100XKN01A, 4121100XST01A, 1017100XEB02
];

const TRAP_KEYWORDS_CN = [
  '灯罩',
  '后壳',
  '支架',
  '卡扣',
  '盖板',
  '贴膜',
  '定金',
  '补差价',
  '邮费',
];

const TRAP_KEYWORDS_RU = [
  'стекло фары',
  'корпус фары',
  'ремкомплект',
  'крепление',
  'заглушка',
  'крышка',
  'под заказ предоплата',
];

@Injectable()
export class OemTextParserService {
  extractOems(text: string): string[] {
    const upper = text.toUpperCase().trim();
    const found: string[] = [];
    for (const pattern of OEM_PATTERNS) {
      const matches = upper.match(pattern) ?? [];
      for (const m of matches) {
        if (!found.includes(m)) {
          found.push(m);
        }
      }
    }
    // Fallback: standalone single-token OEM query (e.g. from ZZAP/Avito search bar)
    if (
      found.length === 0 &&
      /^[A-Z0-9][A-Z0-9-]{5,19}$/.test(upper) &&
      /\d{4,}/.test(upper)
    ) {
      found.push(upper);
    }
    return found;
  }

  detectCondition(text: string): PartCondition {
    const low = text.toLowerCase();
    if (
      ['拆车', '二手', '原车拆', 'б/у', 'б.у', 'разбор', 'контракт'].some((kw) =>
        low.includes(kw),
      )
    ) {
      return 'used';
    }
    if (
      ['副厂', '高仿', '品牌件', '替代', 'аналог', 'дубликат', 'не оригинал'].some(
        (kw) => low.includes(kw),
      )
    ) {
      return 'aftermarket';
    }
    return 'oem_new';
  }

  checkCompleteAssembly(text: string): {
    isCompleteAssembly: boolean;
    trapReason: string | null;
  } {
    for (const kw of TRAP_KEYWORDS_CN) {
      if (text.includes(kw)) {
        return {
          isCompleteAssembly: false,
          trapReason: `CN trap keyword detected: ${kw}`,
        };
      }
    }
    const low = text.toLowerCase();
    for (const kw of TRAP_KEYWORDS_RU) {
      if (low.includes(kw)) {
        return {
          isCompleteAssembly: false,
          trapReason: `RU trap keyword detected: ${kw}`,
        };
      }
    }
    return { isCompleteAssembly: true, trapReason: null };
  }

  parse(title: string, description = ''): ParsedListingSignalsDto {
    const combined = `${title} ${description}`.trim();
    const extractedOems = this.extractOems(combined);
    const detectedCondition = this.detectCondition(combined);
    const { isCompleteAssembly, trapReason } =
      this.checkCompleteAssembly(combined);

    return {
      extractedOems,
      detectedCondition,
      isCompleteAssembly,
      trapReason,
    };
  }
}
