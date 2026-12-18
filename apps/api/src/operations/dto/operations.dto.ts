import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  BatchStatus,
  LogisticsMode,
  PartCondition,
  SalesChannel,
} from '@chinese-analyzer/shared';

export class CreateBatchItemDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  partId?: number | null;

  @IsString()
  @IsNotEmpty()
  oemNumber: string;

  @IsString()
  @IsNotEmpty()
  vehicleLabel: string;

  @IsString()
  @IsNotEmpty()
  partNameRu: string;

  @IsOptional()
  @IsString()
  nameCn?: string;

  @IsOptional()
  @IsIn(['oem_new', 'aftermarket', 'used'])
  condition?: PartCondition;

  @IsOptional()
  @IsString()
  cnUrl?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  qtyOrdered: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  unitCostCny: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  unitLandedCostRub: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  targetSellPriceRub: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  stoPriceRub?: number;
}

export class CreateBatchDto {
  @IsOptional()
  @IsString()
  code?: string;

  @IsOptional()
  @IsString()
  buyerName?: string;

  @IsOptional()
  @IsIn(['cargo_auto', 'cargo_avia', 'white'])
  logisticsMode?: LogisticsMode;

  @IsOptional()
  @IsString()
  trackingCode?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  cnyRubRate?: number;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateBatchItemDto)
  items?: CreateBatchItemDto[];
}

export class UpdateBatchDto {
  @IsOptional()
  @IsString()
  buyerName?: string;

  @IsOptional()
  @IsString()
  trackingCode?: string;

  @IsOptional()
  @IsIn([
    'draft',
    'ordered_cn',
    'qc_china',
    'in_transit',
    'arrived_moscow',
    'completed',
  ])
  status?: BatchStatus;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  cnyRubRate?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  totalFreightRub?: number;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateInventoryItemDto {
  @IsOptional()
  @IsBoolean()
  qcPassed?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  qtyOrdered?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  unitCostCny?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  unitLandedCostRub?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  targetSellPriceRub?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  stoPriceRub?: number;
}

export class RecordSaleDto {
  @Type(() => Number)
  @IsInt()
  inventoryItemId: number;

  @IsIn(['avito_b2c', 'sto_b2b'])
  channel: SalesChannel;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  qty: number;

  @Type(() => Number)
  @IsNumber()
  @Min(1)
  unitSellPriceRub: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  channelFeeRub?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  taxRub?: number;

  @IsOptional()
  @IsString()
  customerName?: string;

  @IsOptional()
  @IsString()
  invoiceNumber?: string;
}
