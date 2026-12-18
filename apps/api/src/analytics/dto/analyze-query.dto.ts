import { Type } from 'class-transformer';
import { IsIn, IsNumber, IsOptional, IsString } from 'class-validator';
import { LogisticsMode, SalesChannel } from '@chinese-analyzer/shared';

export class AnalyzeQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  budget?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  cnyRate?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  usdRate?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  cargoRate?: number;

  @IsOptional()
  @IsIn(['cargo_auto', 'cargo_avia', 'white'])
  logisticsMode?: LogisticsMode;

  @IsOptional()
  @IsIn(['avito_b2c', 'sto_b2b'])
  salesChannel?: SalesChannel;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  taxPct?: number;

  @IsOptional()
  @IsString()
  brand?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  verifiedOnly?: string;
}
