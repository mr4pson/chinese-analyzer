import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { PartCategory, PartCondition } from '@chinese-analyzer/shared';

export class DiscoverAvitoItemInputDto {
  @IsString()
  title: string;

  @IsOptional()
  @IsString()
  snippet?: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  price: number;

  @IsOptional()
  @IsIn(['oem_new', 'aftermarket', 'used'])
  condition?: PartCondition;

  @IsOptional()
  @IsBoolean()
  inStock?: boolean;

  @IsOptional()
  @IsString()
  externalId?: string;

  @IsOptional()
  @IsString()
  url?: string;
}

export class DiscoverAvitoInputDto {
  @IsString()
  @IsNotEmpty()
  brand: string;

  @IsString()
  @IsNotEmpty()
  model: string;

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
  @IsBoolean()
  autoSync1688?: boolean;

  @IsString()
  pageUrl: string;

  @IsString()
  query: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DiscoverAvitoItemInputDto)
  items: DiscoverAvitoItemInputDto[];
}
