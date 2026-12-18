import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  CaptureSource,
  PartCategory,
  PartCondition,
} from '@chinese-analyzer/shared';

export class CapturedListingItemInputDto {
  @IsString()
  title: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  price: number;

  @IsIn(['RUB', 'CNY'])
  currency: 'RUB' | 'CNY';

  @IsOptional()
  @IsIn(['oem_new', 'aftermarket', 'used'])
  condition?: PartCondition;

  @IsOptional()
  @IsBoolean()
  inStock?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  deliveryDays?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  viewsToday?: number;

  @IsOptional()
  @IsString()
  externalId?: string;

  @IsOptional()
  @IsString()
  url?: string;
}

export class BrowserCaptureInputDto {
  @IsIn(['avito', 'zzap', '1688', 'taobao', 'xianyu'])
  source: CaptureSource;

  @IsString()
  pageUrl: string;

  @IsString()
  query: string;

  @IsOptional()
  @IsString()
  oemNumber?: string;

  @IsOptional()
  @IsString()
  brand?: string;

  @IsOptional()
  @IsString()
  model?: string;

  @IsOptional()
  @IsString()
  nameRu?: string;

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
  weightKg?: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CapturedListingItemInputDto)
  items: CapturedListingItemInputDto[];
}
