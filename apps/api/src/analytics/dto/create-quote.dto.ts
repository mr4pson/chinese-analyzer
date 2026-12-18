import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import {
  PartCategory,
  PartCondition,
  Segment,
  StoDemand,
} from '@chinese-analyzer/shared';

export class CreateQuoteDto {
  @IsString()
  @IsNotEmpty()
  brand: string;

  @IsString()
  @IsNotEmpty()
  model: string;

  @IsOptional()
  @IsString()
  cnName?: string;

  @IsOptional()
  @IsIn(['mass', 'premium'])
  segment?: Segment;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  fleetSizeRf?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  avgAgeYears?: number;

  @IsString()
  @IsNotEmpty()
  oemNumber: string;

  @IsString()
  @IsNotEmpty()
  nameRu: string;

  @IsOptional()
  @IsString()
  nameCn?: string;

  @IsOptional()
  @IsIn([
    'optics',
    'electronics',
    'sensors',
    'mirrors',
    'body',
    'suspension',
    'cooling',
    'consumables',
  ])
  category?: PartCategory;

  @IsOptional()
  @IsIn(['oem_new', 'aftermarket', 'used'])
  condition?: PartCondition;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.05)
  weightKg?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  lengthCm?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  widthCm?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  heightCm?: number;

  @IsOptional()
  @IsBoolean()
  isFragile?: boolean;

  @IsOptional()
  @IsIn(['low', 'medium', 'high'])
  b2bStoDemand?: StoDemand;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  ruSource?: string;

  @Type(() => Number)
  @IsNumber()
  @Min(1)
  ruMedianPriceRub: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  ruMinPriceRub?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  listingsInStock?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  listingsOnOrder?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  avgViewsPerDay?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  avgDaysToSell?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  wordstatMonthly?: number;

  @IsOptional()
  @IsString()
  cnSource?: string;

  @Type(() => Number)
  @IsNumber()
  @Min(1)
  cnUnitPriceCny: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  cnDomesticShippingCny?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  moq?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  sellerRating?: number;

  @IsOptional()
  @IsString()
  cnUrl?: string;
}
