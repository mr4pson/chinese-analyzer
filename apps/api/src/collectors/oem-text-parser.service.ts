import { Injectable } from '@nestjs/common';
import {
  ParsedListingSignalsDto,
  PartCategory,
  PartCondition,
} from '@chinese-analyzer/shared';

// IMPORTANT: Specific hyphenated / alphanumeric OEM patterns MUST come BEFORE plain 10-digit
// numeric patterns so "X01-53011080 63000" extracts "X01-53011080" instead of glued digits!
const OEM_PATTERNS: RegExp[] = [
  /\b[A-Z]{1,3}\d{2,4}-[A-Z0-9]{4,10}\b/g, // Lixiang/Changan/Voyah e.g. X01-53011080, X02-41210016
  /\b[A-Z]\d{2}-\d{7}[A-Z]{0,2}\b/g, // Chery e.g. T15-3703010
  /\b\d{6,7}[A-Z]{2,4}\d{2}[A-Z0-9]?\b/g, // Haval/GWM/Tank e.g. 3641100XKN01A, 4121100XST01A
  /\b\d{9}[A-Z]{1,3}\b/g, // Chery/Exeed e.g. 602001319AA
  /\b\d{10}\b/g, // 10-digit numeric (Geely, Zeekr, BYD)
];

const TRAP_KEYWORDS_CN = [
  '灯罩',
  '灯壳',
  '空壳',
  '不含模块',
  '不带模块',
  '不含电脑',
  '单壳',
  '后壳',
  '底壳',
  '外壳',
  '面罩',
  '支架',
  '卡扣',
  '盖板',
  '贴膜',
  '保护膜',
  '饰条',
  '装饰',
  '线束',
  '插头',
  '灯泡',
  '定金',
  '补差价',
  '邮费',
  '专拍',
  '链接',
  '修复',
];

const TRAP_KEYWORDS_RU = [
  'стекло фары',
  'корпус фары',
  'ремкомплект',
  'крепление',
  'кронштейн',
  'заглушка',
  'крышка фары',
  'под заказ предоплата',
  'накладка на',
  'пленка на',
];

const STOREFRONT_TITLE_PATTERNS: RegExp[] = [
  /^(авто)?запчасти\s+(на\s+|для\s+)?[a-zа-яё0-9\s/.,-]{2,60}$/i,
  /^(оригинальные\s+)?(авто)?запчасти\s+(из\s+|в\s+наличии|под\s+заказ|оптом|новые|б\/у)/i,
  /^(разбор|авторазбор|разборка)\s+/i,
  /^подбор\s+(авто)?запчастей/i,
  /^кузовные\s+запчасти\s+(на\s+|для\s+)?/i,
];

const STOREFRONT_SPAM_PHRASES: string[] = [
  'занимаемся подбором запчастей',
  'при заказе необходимо уточнить наличие и цену',
  'цена может меняться',
  'уточняйте наличие и цену',
  'уточнить наличие и цену',
  'цены уточняйте',
  'пришлите vin',
  'на все модели',
  'всех моделей',
  'большой ассортимент запчастей',
  'подберем любые запчасти',
];

const CONCRETE_PART_NOUNS = [
  'фара',
  'фонарь',
  'камера',
  'радар',
  'лидар',
  'датчик',
  'зеркало',
  'ручка',
  'замок',
  'блок',
  'стойка',
  'пневмо',
  'компрессор',
  'амортизатор',
  'рычаг',
  'ступиц',
  'бампер',
  'решетка',
  'решётка',
  'радиатор',
  'насос',
  'привод',
  'генератор',
  'стартер',
  'шрус',
  'суппорт',
  'колодк',
  'диск тормоз',
  'фильтр',
];

const BRAND_CN_MAP: Record<string, string> = {
  geely: '吉利',
  lixiang: '理想',
  li: '理想',
  zeekr: '极氪',
  haval: '哈弗',
  chery: '奇瑞',
  exeed: '星途',
  omoda: '欧萌达',
  jaecoo: '杰酷',
  changan: '长安',
  tank: '坦克',
  voyah: '岚图',
  byd: '比亚迪',
  jetour: '捷途',
  gac: '广汽传祺',
  hongqi: '红旗',
  avatr: '阿维塔',
};

const MODEL_CN_MAP: Record<string, string> = {
  monjaro: '星越L',
  coolray: '缤越',
  tugella: '星越',
  atlas: '博越',
  jolion: '初恋',
  dargo: '大狗',
  'tiggo 7': '瑞虎7',
  'tiggo 8': '瑞虎8',
  'tiggo 4': '瑞虎5x',
  'uni-k': 'UNI-K',
  'uni-v': 'UNI-V',
  'uni-t': 'UNI-T',
  '300': '300',
  '500': '500',
  '001': '001',
  '009': '009',
  free: 'FREE',
  l7: 'L7',
  l9: 'L9',
  'l7/l9': 'L7 L9',
  l6: 'L6',
  c5: 'C5',
  t2: '旅行者',
  dashing: '大圣',
};

export interface InferredPartMeta {
  category: PartCategory;
  weightKg: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  isFragile: boolean;
  cnPartTerm: string;
}

@Injectable()
export class OemTextParserService {
  extractOems(text: string): string[] {
    const upper = text.toUpperCase().trim();
    const found: string[] = [];
    for (const pattern of OEM_PATTERNS) {
      const matches = upper.match(pattern) ?? [];
      for (const m of matches) {
        // Ignore obvious phone-like 10-digit sequences starting with 9 (Russian mobile without 8/+7)
        if (/^9\d{9}$/.test(m)) continue;
        if (!found.includes(m)) {
          found.push(m);
        }
      }
    }
    if (
      found.length === 0 &&
      /^[A-Z0-9][A-Z0-9-]{5,19}$/.test(upper) &&
      /\d{4,}/.test(upper) &&
      !/^9\d{9}$/.test(upper)
    ) {
      found.push(upper);
    }
    return found;
  }

  detectCondition(text: string): PartCondition {
    const low = text.toLowerCase();
    // 1. Used / dismantled markers (including standalone "бу", "б/у", "б\у", "б.у"!)
    if (
      ['拆车', '二手', '原车拆', 'б/у', 'б\\у', 'б.у', 'разбор', 'контракт'].some(
        (kw) => low.includes(kw),
      ) ||
      /(?:^|[^a-zа-яё])б[\s./\\-]?у(?:$|[^a-zа-яё])/i.test(low)
    ) {
      return 'used';
    }
    // 2. Explicit OEM-new markers win over casual mentions like "не аналог"
    const hasExplicitOriginal =
      low.includes('原厂全新') ||
      low.includes('纯正') ||
      (low.includes('оригинал') &&
        !low.includes('не оригинал') &&
        !low.includes('аналог оригинал'));
    if (hasExplicitOriginal) {
      return 'oem_new';
    }
    // 3. Aftermarket / replica markers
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

  /**
   * Detects Avito SEO storefront / catalog placeholder ads such as:
   * - "Запчасти Zeekr", "Запчасти на Geely Beelgy Knewstar новые"
   * - descriptions with "подбором запчастей", "уточнить наличие и цену", "цена может меняться"
   * - multi-OEM spam walls (>= 4 distinct OEMs stuffed into one ad)
   */
  isStorefrontSpam(
    title: string,
    description = '',
  ): { isSpam: boolean; reason: string | null } {
    const cleanTitle = title.trim();
    const lowTitle = cleanTitle.toLowerCase();
    const lowCombined = `${cleanTitle} ${description}`.toLowerCase();

    const hasConcreteNoun = CONCRETE_PART_NOUNS.some((n) =>
      lowTitle.includes(n),
    );

    if (!hasConcreteNoun) {
      for (const pat of STOREFRONT_TITLE_PATTERNS) {
        if (pat.test(cleanTitle)) {
          return {
            isSpam: true,
            reason: `Объявление-витрина: "${cleanTitle.slice(0, 50)}"`,
          };
        }
      }
    }

    for (const phrase of STOREFRONT_SPAM_PHRASES) {
      if (lowCombined.includes(phrase)) {
        return {
          isSpam: true,
          reason: `SEO-заглушка продавца ("${phrase}")`,
        };
      }
    }

    const oems = this.extractOems(`${cleanTitle} ${description}`);
    if (oems.length >= 4) {
      return {
        isSpam: true,
        reason: `Мульти-артикульный спам (${oems.length} OEM в одном объявлении)`,
      };
    }

    return { isSpam: false, reason: null };
  }

  inferPartMeta(text: string): InferredPartMeta {
    const low = text.toLowerCase();
    if (low.includes('камера')) {
      return {
        category: 'sensors',
        weightKg: 0.3,
        lengthCm: 12,
        widthCm: 10,
        heightCm: 8,
        isFragile: true,
        cnPartTerm: '摄像头 原厂',
      };
    }
    if (low.includes('радар') || low.includes('лидар') || low.includes('bsd')) {
      return {
        category: 'sensors',
        weightKg: 0.6,
        lengthCm: 18,
        widthCm: 14,
        heightCm: 9,
        isFragile: false,
        cnPartTerm: '毫米波雷达 原厂',
      };
    }
    if (low.includes('датчик') || low.includes('tpms') || low.includes('парктроник')) {
      return {
        category: 'sensors',
        weightKg: 0.35,
        lengthCm: 14,
        widthCm: 12,
        heightCm: 7,
        isFragile: false,
        cnPartTerm: '传感器 原厂',
      };
    }
    if (low.includes('фонарь') || low.includes('стоп-сигнал') || low.includes('задний фонар')) {
      return {
        category: 'optics',
        weightKg: 2.5,
        lengthCm: 48,
        widthCm: 24,
        heightCm: 22,
        isFragile: true,
        cnPartTerm: '尾灯总成 原厂',
      };
    }
    if (low.includes('дхо') || low.includes('ходовой') || low.includes('дневн')) {
      return {
        category: 'optics',
        weightKg: 2.6,
        lengthCm: 48,
        widthCm: 22,
        heightCm: 20,
        isFragile: true,
        cnPartTerm: '前日行灯 原厂',
      };
    }
    if (low.includes('фара') || low.includes('птф')) {
      return {
        category: 'optics',
        weightKg: 4.0,
        lengthCm: 64,
        widthCm: 32,
        heightCm: 28,
        isFragile: true,
        cnPartTerm: '前大灯总成 原厂',
      };
    }
    if (low.includes('зеркало')) {
      return {
        category: 'mirrors',
        weightKg: 2.3,
        lengthCm: 36,
        widthCm: 26,
        heightCm: 22,
        isFragile: true,
        cnPartTerm: '后视镜总成 原厂',
      };
    }
    if (low.includes('ручка') || low.includes('замок') || low.includes('привод')) {
      return {
        category: 'electronics',
        weightKg: 0.9,
        lengthCm: 26,
        widthCm: 12,
        heightCm: 10,
        isFragile: false,
        cnPartTerm: '门把手总成 原厂',
      };
    }
    if (low.includes('блок') || low.includes('модуль') || low.includes('эбу')) {
      return {
        category: 'electronics',
        weightKg: 0.55,
        lengthCm: 20,
        widthCm: 15,
        heightCm: 8,
        isFragile: false,
        cnPartTerm: '控制模块 原厂',
      };
    }
    if (low.includes('компрессор')) {
      return {
        category: 'suspension',
        weightKg: 4.2,
        lengthCm: 32,
        widthCm: 22,
        heightCm: 20,
        isFragile: false,
        cnPartTerm: '空气悬架打气泵 原厂',
      };
    }
    if (low.includes('пневмо') || low.includes('стойка') || low.includes('амортизатор') || low.includes('рычаг')) {
      return {
        category: 'suspension',
        weightKg: 6.8,
        lengthCm: 68,
        widthCm: 22,
        heightCm: 22,
        isFragile: false,
        cnPartTerm: '减震器总成 原厂',
      };
    }
    if (low.includes('решетка') || low.includes('решётка')) {
      return {
        category: 'body',
        weightKg: 3.5,
        lengthCm: 120,
        widthCm: 35,
        heightCm: 18,
        isFragile: true,
        cnPartTerm: '中网 原厂',
      };
    }
    if (low.includes('бампер') || low.includes('капот') || low.includes('крыло')) {
      return {
        category: 'body',
        weightKg: 6.5,
        lengthCm: 185,
        widthCm: 56,
        heightCm: 50,
        isFragile: true,
        cnPartTerm: '前保险杠 原厂',
      };
    }
    if (low.includes('фильтр') || low.includes('колодк') || low.includes('свеч')) {
      return {
        category: 'consumables',
        weightKg: 0.6,
        lengthCm: 18,
        widthCm: 14,
        heightCm: 10,
        isFragile: false,
        cnPartTerm: '原厂',
      };
    }
    return {
      category: 'electronics',
      weightKg: 1.0,
      lengthCm: 24,
      widthCm: 18,
      heightCm: 12,
      isFragile: false,
      cnPartTerm: '原厂配件',
    };
  }

  buildChineseQuery(brand: string, model: string, titleRu: string): {
    cnModelName: string;
    cnPartQuery: string;
  } {
    const bKey = brand.trim().toLowerCase();
    const titleLow = titleRu.toLowerCase();
    const mKey = model.trim().toLowerCase();
    const cnBrand = BRAND_CN_MAP[bKey] ?? brand.trim();

    // Prefer specific model mentioned in titleRu (e.g. "L9" over generic "L7/L9")
    let cnModel = model.trim();
    const titleSpecificModels: Array<[RegExp, string]> = [
      [/\bl9\b|\bli\s*9\b/i, 'L9'],
      [/\bl8\b|\bli\s*8\b/i, 'L8'],
      [/\bl7\b|\bli\s*7\b/i, 'L7'],
      [/\bl6\b|\bli\s*6\b/i, 'L6'],
    ];
    let matchedTitleModel = false;
    for (const [pat, label] of titleSpecificModels) {
      if (pat.test(titleLow)) {
        cnModel = label;
        matchedTitleModel = true;
        break;
      }
    }
    if (!matchedTitleModel) {
      for (const [k, v] of Object.entries(MODEL_CN_MAP)) {
        if (mKey.includes(k)) {
          cnModel = v;
          break;
        }
      }
    }
    const cnModelName = `${cnBrand}${cnModel}`.trim();
    const meta = this.inferPartMeta(titleRu);
    return {
      cnModelName,
      cnPartQuery: `${cnModelName} ${meta.cnPartTerm}`.trim(),
    };
  }

  parse(title: string, description = ''): ParsedListingSignalsDto {
    const combined = `${title} ${description}`.trim();
    const extractedOems = this.extractOems(combined);
    const detectedCondition = this.detectCondition(combined);
    const spam = this.isStorefrontSpam(title, description);
    if (spam.isSpam) {
      return {
        extractedOems,
        detectedCondition,
        isCompleteAssembly: false,
        trapReason: spam.reason,
      };
    }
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
