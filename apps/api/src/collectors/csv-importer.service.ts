import { Injectable } from '@nestjs/common';
import {
  CsvImportResultDto,
  DataQuality,
  PartCategory,
  PartCondition,
  Segment,
  StoDemand,
} from '@chinese-analyzer/shared';
import { PrismaService } from '../prisma/prisma.service';
import { OemTextParserService } from './oem-text-parser.service';

/**
 * Lightweight RFC-4180 CSV parser supporting UTF-8 BOM, quoted values,
 * and automatic detection of comma (`,`) vs Russian Excel semicolon (`;`).
 */
export function parseCsvRecords(csvText: string): Record<string, string>[] {
  const cleaned = csvText.replace(/^\uFEFF/, '').trim();
  if (!cleaned) return [];

  const firstLine = cleaned.split(/\r?\n/, 1)[0] ?? '';
  const semicolonCount = (firstLine.match(/;/g) ?? []).length;
  const commaCount = (firstLine.match(/,/g) ?? []).length;
  const delimiter = semicolonCount > commaCount ? ';' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    rows.push(row);
  }

  if (rows.length < 2) return [];

  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const records: Record<string, string>[] = [];

  for (let r = 1; r < rows.length; r++) {
    const current = rows[r];
    if (current.every((c) => c === '')) continue;
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = current[c] ?? '';
    }
    records.push(obj);
  }

  return records;
}

function toBool(raw: string | undefined, fallback = false): boolean {
  if (!raw) return fallback;
  return ['1', 'true', 'yes', 'да', 'y'].includes(raw.trim().toLowerCase());
}

function toNumber(raw: string | undefined, fallback: number): number {
  if (!raw || raw.trim() === '') return fallback;
  const parsed = Number(raw.replace(',', '.').replace(/\s+/g, ''));
  return Number.isFinite(parsed) ? parsed : fallback;
}

@Injectable()
export class CsvImporterService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly parser: OemTextParserService,
  ) {}

  async importFromText(csvText: string): Promise<CsvImportResultDto> {
    const records = parseCsvRecords(csvText);
    const result: CsvImportResultDto = {
      rowsProcessed: 0,
      ruAdded: 0,
      cnAdded: 0,
      skippedTraps: 0,
      errors: [],
    };

    for (let idx = 0; idx < records.length; idx++) {
      const row = records[idx];
      const lineNo = idx + 2;

      const brand = row['brand']?.trim();
      const model = row['model']?.trim();
      const oem = row['oem_number']?.trim().toUpperCase();
      const nameRu = row['name_ru']?.trim();

      if (!brand || !model || !oem || !nameRu) {
        result.errors.push(
          `Строка ${lineNo}: обязательны поля brand, model, oem_number, name_ru`,
        );
        continue;
      }

      const nameCn = row['name_cn']?.trim() ?? '';
      const trapCheck = this.parser.checkCompleteAssembly(`${nameRu} ${nameCn}`);
      const explicitComplete = toBool(row['is_complete_assembly'], true);
      if (!explicitComplete || !trapCheck.isCompleteAssembly) {
        result.skippedTraps += 1;
        continue;
      }

      try {
        const vehicle = await this.prisma.vehicle.upsert({
          where: { brand_model: { brand, model } },
          update: {
            cnName: row['cn_name']?.trim() || model,
            segment: (row['segment']?.trim() as Segment) || 'mass',
            fleetSizeRf: Math.round(toNumber(row['fleet_size_rf'], 15000)),
            avgAgeYears: toNumber(row['avg_age_years'], 2.0),
          },
          create: {
            brand,
            model,
            cnName: row['cn_name']?.trim() || model,
            segment: (row['segment']?.trim() as Segment) || 'mass',
            fleetSizeRf: Math.round(toNumber(row['fleet_size_rf'], 15000)),
            avgAgeYears: toNumber(row['avg_age_years'], 2.0),
          },
        });

        const part = await this.prisma.part.upsert({
          where: {
            vehicleId_oemNumber: { vehicleId: vehicle.id, oemNumber: oem },
          },
          update: {
            nameRu,
            nameCn,
            category: (row['category']?.trim() as PartCategory) || 'electronics',
            weightKg: toNumber(row['weight_kg'], 0.8),
            lengthCm: toNumber(row['length_cm'], 20),
            widthCm: toNumber(row['width_cm'], 15),
            heightCm: toNumber(row['height_cm'], 10),
            isFragile: toBool(row['is_fragile'], false),
            b2bStoDemand: (row['b2b_sto_demand']?.trim() as StoDemand) || 'medium',
            notes: row['notes']?.trim() ?? '',
          },
          create: {
            vehicleId: vehicle.id,
            oemNumber: oem,
            nameRu,
            nameCn,
            category: (row['category']?.trim() as PartCategory) || 'electronics',
            weightKg: toNumber(row['weight_kg'], 0.8),
            lengthCm: toNumber(row['length_cm'], 20),
            widthCm: toNumber(row['width_cm'], 15),
            heightCm: toNumber(row['height_cm'], 10),
            isFragile: toBool(row['is_fragile'], false),
            b2bStoDemand: (row['b2b_sto_demand']?.trim() as StoDemand) || 'medium',
            notes: row['notes']?.trim() ?? '',
          },
        });

        const condition: PartCondition =
          (row['condition']?.trim() as PartCondition) || 'oem_new';
        const dataQuality: DataQuality =
          (row['data_quality']?.trim() as DataQuality) || 'manual_verified';

        const ruMedian = toNumber(row['ru_median_price_rub'], 0);
        if (ruMedian > 0) {
          await this.prisma.ruMarketSnapshot.create({
            data: {
              partId: part.id,
              source: row['ru_source']?.trim() || 'avito',
              condition,
              medianPriceRub: ruMedian,
              minPriceRub: toNumber(row['ru_min_price_rub'], ruMedian * 0.88),
              listingsInStock: Math.round(toNumber(row['listings_in_stock'], 3)),
              listingsOnOrder: Math.round(toNumber(row['listings_on_order'], 6)),
              avgViewsPerDay: toNumber(row['avg_views_per_day'], 14),
              avgDaysToSell: toNumber(row['avg_days_to_sell'], 16),
              wordstatMonthly: Math.round(toNumber(row['wordstat_monthly'], 300)),
              dataQuality,
            },
          });
          result.ruAdded += 1;
        }

        const cnPrice = toNumber(row['cn_unit_price_cny'], 0);
        if (cnPrice > 0) {
          await this.prisma.cnMarketQuote.create({
            data: {
              partId: part.id,
              source: row['cn_source']?.trim() || '1688',
              condition,
              unitPriceCny: cnPrice,
              domesticShippingCny: toNumber(row['cn_domestic_shipping_cny'], 15),
              moq: Math.max(1, Math.round(toNumber(row['moq'], 1))),
              sellerRating: toNumber(row['seller_rating'], 4.8),
              isCompleteAssembly: true,
              url: row['cn_url']?.trim() ?? '',
              dataQuality,
            },
          });
          result.cnAdded += 1;
        }

        result.rowsProcessed += 1;
      } catch (err) {
        result.errors.push(
          `Строка ${lineNo} (${oem}): ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    return result;
  }
}
