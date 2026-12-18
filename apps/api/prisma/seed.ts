import 'dotenv/config';
import {
  PartCategory,
  PartCondition,
  PrismaClient,
  Segment,
  StoDemand,
} from '@prisma/client';

const prisma = new PrismaClient();

const SEED_VEHICLES: Array<{
  brand: string;
  model: string;
  cnName: string;
  segment: Segment;
  fleetSizeRf: number;
  avgAgeYears: number;
}> = [
  { brand: 'Geely', model: 'Monjaro', cnName: '吉利星越L', segment: 'premium', fleetSizeRf: 65000, avgAgeYears: 2.0 },
  { brand: 'Lixiang', model: 'L7/L9', cnName: '理想L7 L9', segment: 'premium', fleetSizeRf: 42000, avgAgeYears: 1.6 },
  { brand: 'Zeekr', model: '001', cnName: '极氪001', segment: 'premium', fleetSizeRf: 18000, avgAgeYears: 1.8 },
  { brand: 'Haval', model: 'Jolion', cnName: '哈弗初恋', segment: 'mass', fleetSizeRf: 170000, avgAgeYears: 2.8 },
  { brand: 'Chery', model: 'Tiggo 7 Pro Max', cnName: '奇瑞瑞虎7 PLUS', segment: 'mass', fleetSizeRf: 145000, avgAgeYears: 2.4 },
  { brand: 'Changan', model: 'UNI-K', cnName: '长安UNI-K', segment: 'mass', fleetSizeRf: 38000, avgAgeYears: 2.3 },
  { brand: 'Tank', model: '300', cnName: '坦克300', segment: 'premium', fleetSizeRf: 32000, avgAgeYears: 1.9 },
  { brand: 'Voyah', model: 'Free', cnName: '岚图FREE', segment: 'premium', fleetSizeRf: 15000, avgAgeYears: 2.1 },
];

const SEED_ITEMS: Array<{
  brand: string;
  model: string;
  oem: string;
  nameRu: string;
  nameCn: string;
  category: PartCategory;
  weightKg: number;
  dims: [number, number, number];
  fragile: boolean;
  sto: StoDemand;
  condition: PartCondition;
  ruMedian: number;
  ruMin: number;
  inStock: number;
  onOrder: number;
  viewsDay: number;
  daysSell: number;
  ws: number;
  cnCny: number;
  cnShip: number;
  cnSrc: string;
  notes: string;
}> = [
  {
    brand: 'Lixiang', model: 'L7/L9', oem: 'X01-36070011',
    nameRu: 'Радар передний адаптивного круиза (миллиметровый)',
    nameCn: '理想L7 L9 前毫米波雷达 原厂', category: 'sensors',
    weightKg: 0.65, dims: [18, 14, 10], fragile: false, sto: 'high', condition: 'oem_new',
    ruMedian: 38500, ruMin: 34000, inStock: 2, onOrder: 9, viewsDay: 24, daysSell: 11, ws: 480,
    cnCny: 980, cnShip: 18, cnSrc: '1688',
    notes: 'Часто страдает при лёгком переднем ДТП; минимальный вес и высокий спрос в профильных СТО.',
  },
  {
    brand: 'Lixiang', model: 'L7/L9', oem: 'X01-36050120',
    nameRu: 'Камера кругового обзора 360 передняя',
    nameCn: '理想L7 L9 前视摄像头 360全景 原厂', category: 'sensors',
    weightKg: 0.25, dims: [12, 10, 8], fragile: true, sto: 'high', condition: 'oem_new',
    ruMedian: 18500, ruMin: 15900, inStock: 3, onOrder: 11, viewsDay: 21, daysSell: 10, ws: 520,
    cnCny: 420, cnShip: 12, cnSrc: 'taobao',
    notes: 'Камни на трассе разбивают линзу; суперплотность цены на кг.',
  },
  {
    brand: 'Geely', model: 'Monjaro', oem: '8891807780',
    nameRu: 'Камера переднего вида 360 в решётку радиатора',
    nameCn: '吉利星越L 前摄像头 8891807780 原厂', category: 'sensors',
    weightKg: 0.28, dims: [12, 10, 8], fragile: true, sto: 'high', condition: 'oem_new',
    ruMedian: 16800, ruMin: 14500, inStock: 4, onOrder: 12, viewsDay: 26.5, daysSell: 9, ws: 740,
    cnCny: 390, cnShip: 12, cnSrc: '1688',
    notes: 'Хит продаж на Monjaro — массовый парк + уязвимое расположение.',
  },
  {
    brand: 'Geely', model: 'Monjaro', oem: '8891435611',
    nameRu: 'Датчик слепых зон (радар BSD задний левый/правый)',
    nameCn: '吉利星越L 盲区监测雷达 BSD 原厂', category: 'sensors',
    weightKg: 0.45, dims: [16, 12, 8], fragile: false, sto: 'high', condition: 'oem_new',
    ruMedian: 26500, ruMin: 23000, inStock: 2, onOrder: 8, viewsDay: 19.5, daysSell: 13, ws: 390,
    cnCny: 680, cnShip: 15, cnSrc: '1688',
    notes: 'Заливает реагентами и страдает при ударе в задний бампер.',
  },
  {
    brand: 'Zeekr', model: '001', oem: '6608123401',
    nameRu: 'Ручка двери выдвижная в сборе с актуатором',
    nameCn: '极氪001 隐藏式门把手总成 原厂', category: 'electronics',
    weightKg: 0.95, dims: [28, 12, 10], fragile: false, sto: 'high', condition: 'oem_new',
    ruMedian: 24500, ruMin: 21000, inStock: 2, onOrder: 10, viewsDay: 22, daysSell: 12, ws: 460,
    cnCny: 560, cnShip: 18, cnSrc: 'taobao',
    notes: 'Зимой в РФ выдвижные ручки часто ломаются от обледенения — сезонный хит!',
  },
  {
    brand: 'Zeekr', model: '001', oem: '6608291104',
    nameRu: 'Компрессор пневмоподвески с блоком клапанов',
    nameCn: '极氪001 空气悬架打气泵 分配阀 原厂', category: 'suspension',
    weightKg: 4.2, dims: [32, 22, 20], fragile: false, sto: 'high', condition: 'oem_new',
    ruMedian: 68000, ruMin: 59000, inStock: 1, onOrder: 7, viewsDay: 16, daysSell: 16, ws: 310,
    cnCny: 1850, cnShip: 35, cnSrc: '1688',
    notes: 'Частая зимняя болячка пневмы; высокий чек, брать 1 шт. после теста спроса.',
  },
  {
    brand: 'Voyah', model: 'Free', oem: 'H56-2901010',
    nameRu: 'Пневмостойка передняя в сборе (оригинал)',
    nameCn: '岚图FREE 前空气减震器总成 原厂', category: 'suspension',
    weightKg: 7.8, dims: [72, 22, 22], fragile: false, sto: 'high', condition: 'oem_new',
    ruMedian: 56000, ruMin: 49000, inStock: 2, onOrder: 9, viewsDay: 18.5, daysSell: 14, ws: 410,
    cnCny: 1520, cnShip: 40, cnSrc: '1688',
    notes: 'Сильный спрос от СТО; тяжелее электроники, но отличная маржа.',
  },
  {
    brand: 'Changan', model: 'UNI-K', oem: 'S202011-0400',
    nameRu: 'Замок двери с электроприводом и выдвижной ручкой',
    nameCn: '长安UNI-K 隐藏门把手总成 原厂', category: 'electronics',
    weightKg: 0.85, dims: [26, 12, 10], fragile: false, sto: 'high', condition: 'oem_new',
    ruMedian: 14900, ruMin: 12500, inStock: 3, onOrder: 8, viewsDay: 18, daysSell: 12, ws: 420,
    cnCny: 320, cnShip: 15, cnSrc: '1688',
    notes: 'Болезнь выдвижных ручек UNI-K зимой в Москве и регионах.',
  },
  {
    brand: 'Tank', model: '300', oem: '4121100XKN01A',
    nameRu: 'Фара передняя LED круглая в сборе (левая/правая)',
    nameCn: '坦克300 前大灯总成 LED 原厂', category: 'optics',
    weightKg: 3.8, dims: [38, 36, 30], fragile: true, sto: 'high', condition: 'oem_new',
    ruMedian: 48000, ruMin: 42000, inStock: 2, onOrder: 10, viewsDay: 21.5, daysSell: 14, ws: 590,
    cnCny: 1150, cnShip: 30, cnSrc: '1688',
    notes: 'Компактнее обычных длинных фар, высокая маржа, обязательна обрешётка.',
  },
  {
    brand: 'Tank', model: '300', oem: '8202100XKN01A',
    nameRu: 'Зеркало боковое в сборе с камерой 360 и подогревом',
    nameCn: '坦克300 后视镜总成 360全景 原厂', category: 'mirrors',
    weightKg: 2.4, dims: [36, 26, 22], fragile: true, sto: 'medium', condition: 'oem_new',
    ruMedian: 29500, ruMin: 25500, inStock: 2, onOrder: 7, viewsDay: 15, daysSell: 15, ws: 330,
    cnCny: 740, cnShip: 25, cnSrc: '1688',
    notes: 'Часто сносят на бездорожье и парковках.',
  },
  {
    brand: 'Chery', model: 'Tiggo 7 Pro Max', oem: '605000394AA',
    nameRu: 'Блок управления парктрониками и камерами (AVM)',
    nameCn: '奇瑞瑞虎7 PLUS 360全景模块 605000394AA', category: 'electronics',
    weightKg: 0.45, dims: [18, 14, 7], fragile: false, sto: 'high', condition: 'oem_new',
    ruMedian: 21500, ruMin: 18500, inStock: 3, onOrder: 7, viewsDay: 17, daysSell: 14, ws: 480,
    cnCny: 520, cnShip: 15, cnSrc: '1688',
    notes: 'Массовая модель + компактный дорогой электронный блок.',
  },
  {
    brand: 'Chery', model: 'Tiggo 7 Pro Max', oem: '602001319AA',
    nameRu: 'Фара передняя LED в сборе (левая)',
    nameCn: '奇瑞瑞虎7 PRO MAX 前大灯总成 原厂', category: 'optics',
    weightKg: 4.5, dims: [72, 34, 30], fragile: true, sto: 'high', condition: 'oem_new',
    ruMedian: 44000, ruMin: 38500, inStock: 5, onOrder: 9, viewsDay: 23, daysSell: 13, ws: 890,
    cnCny: 1220, cnShip: 35, cnSrc: '1688',
    notes: 'Объёмный вес выше фактического (~13 кг) — пример важности расчёта габаритов.',
  },
  {
    brand: 'Haval', model: 'Jolion', oem: '3641100XKN01A',
    nameRu: 'Датчик давления в шинах TPMS (комплект 4 шт.)',
    nameCn: '哈弗初恋 胎压传感器 4个装 原厂', category: 'sensors',
    weightKg: 0.35, dims: [14, 12, 6], fragile: false, sto: 'medium', condition: 'oem_new',
    ruMedian: 7200, ruMin: 6000, inStock: 14, onOrder: 4, viewsDay: 28, daysSell: 7, ws: 1800,
    cnCny: 155, cnShip: 12, cnSrc: '1688',
    notes: 'Очень быстрый оборот на второй комплект колёс, но выше конкуренция в РФ.',
  },
  {
    brand: 'Haval', model: 'Jolion', oem: '4121100XST01A',
    nameRu: 'Фара передняя LED в сборе',
    nameCn: '哈弗初恋 前大灯总成 LED 原厂', category: 'optics',
    weightKg: 4.1, dims: [68, 32, 28], fragile: true, sto: 'high', condition: 'oem_new',
    ruMedian: 36000, ruMin: 31000, inStock: 8, onOrder: 7, viewsDay: 25, daysSell: 12, ws: 1350,
    cnCny: 1080, cnShip: 30, cnSrc: '1688',
    notes: 'Самый массовый китайский кроссовер в РФ, но выше конкуренция по наличию.',
  },
  {
    brand: 'Geely', model: 'Monjaro', oem: '8888641122',
    nameRu: 'Бампер передний неокрашенный (крупногабарит)',
    nameCn: '吉利星越L 前保险杠 原厂', category: 'body',
    weightKg: 6.5, dims: [190, 58, 52], fragile: true, sto: 'medium', condition: 'oem_new',
    ruMedian: 39000, ruMin: 34000, inStock: 6, onOrder: 6, viewsDay: 20, daysSell: 18, ws: 980,
    cnCny: 950, cnShip: 90, cnSrc: '1688',
    notes: 'Антипример для карго: объём 0.57 м³ -> расчётный вес >100 кг съедает всю прибыль.',
  },
  {
    brand: 'Haval', model: 'Jolion', oem: '1017100XEB02',
    nameRu: 'Фильтр масляный оригинальный (мелкий расходник)',
    nameCn: '哈弗初恋 机油滤芯 原厂', category: 'consumables',
    weightKg: 0.35, dims: [10, 10, 12], fragile: false, sto: 'low', condition: 'oem_new',
    ruMedian: 850, ruMin: 650, inStock: 45, onOrder: 2, viewsDay: 14, daysSell: 10, ws: 2400,
    cnCny: 22, cnShip: 8, cnSrc: '1688',
    notes: 'Антипример: локальный забор в Москве и конкуренция дистрибьюторов убивают маржу.',
  },
  {
    brand: 'Lixiang', model: 'L7/L9', oem: 'X01-41210010',
    nameRu: 'Фара матричная передняя (б/у оригинал идеальная с разборки)',
    nameCn: '理想L7 L9 大灯 拆车原厂 无损', category: 'optics',
    weightKg: 4.4, dims: [64, 34, 30], fragile: true, sto: 'high', condition: 'used',
    ruMedian: 82000, ruMin: 72000, inStock: 2, onOrder: 6, viewsDay: 20, daysSell: 15, ws: 640,
    cnCny: 2250, cnShip: 35, cnSrc: 'xianyu',
    notes: 'Б/у оригинал с Xianyu — огромная маржа, но 1 шт. занимает крупную долю стартового бюджета.',
  },
];

async function main(): Promise<void> {
  // Clean previous demo_seed market rows so re-seeding is idempotent
  await prisma.ruMarketSnapshot.deleteMany({ where: { dataQuality: 'demo_seed' } });
  await prisma.cnMarketQuote.deleteMany({ where: { dataQuality: 'demo_seed' } });

  const vehicleMap = new Map<string, number>();
  for (const v of SEED_VEHICLES) {
    const saved = await prisma.vehicle.upsert({
      where: { brand_model: { brand: v.brand, model: v.model } },
      update: {
        cnName: v.cnName,
        segment: v.segment,
        fleetSizeRf: v.fleetSizeRf,
        avgAgeYears: v.avgAgeYears,
      },
      create: v,
    });
    vehicleMap.set(`${v.brand}::${v.model}`, saved.id);
  }

  for (const item of SEED_ITEMS) {
    const vehicleId = vehicleMap.get(`${item.brand}::${item.model}`);
    if (!vehicleId) continue;

    const [lengthCm, widthCm, heightCm] = item.dims;
    const part = await prisma.part.upsert({
      where: {
        vehicleId_oemNumber: {
          vehicleId,
          oemNumber: item.oem.toUpperCase(),
        },
      },
      update: {
        nameRu: item.nameRu,
        nameCn: item.nameCn,
        category: item.category,
        weightKg: item.weightKg,
        lengthCm,
        widthCm,
        heightCm,
        isFragile: item.fragile,
        b2bStoDemand: item.sto,
        notes: item.notes,
      },
      create: {
        vehicleId,
        oemNumber: item.oem.toUpperCase(),
        nameRu: item.nameRu,
        nameCn: item.nameCn,
        category: item.category,
        weightKg: item.weightKg,
        lengthCm,
        widthCm,
        heightCm,
        isFragile: item.fragile,
        b2bStoDemand: item.sto,
        notes: item.notes,
      },
    });

    await prisma.ruMarketSnapshot.create({
      data: {
        partId: part.id,
        source: 'avito',
        condition: item.condition,
        medianPriceRub: item.ruMedian,
        minPriceRub: item.ruMin,
        listingsInStock: item.inStock,
        listingsOnOrder: item.onOrder,
        avgViewsPerDay: item.viewsDay,
        avgDaysToSell: item.daysSell,
        wordstatMonthly: item.ws,
        dataQuality: 'demo_seed',
      },
    });

    await prisma.cnMarketQuote.create({
      data: {
        partId: part.id,
        source: item.cnSrc,
        condition: item.condition,
        unitPriceCny: item.cnCny,
        domesticShippingCny: item.cnShip,
        moq: 1,
        sellerRating: 4.9,
        isCompleteAssembly: true,
        url: '',
        dataQuality: 'demo_seed',
      },
    });
  }

  // eslint-disable-next-line no-console
  console.log(
    `Seeded ${SEED_VEHICLES.length} vehicles and ${SEED_ITEMS.length} OEM demo entries into PostgreSQL.`,
  );
}

main()
  .catch((err) => {
    // eslint-disable-next-line no-console
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
