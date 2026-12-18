import { CnQuoteDto, PartDto, RuSnapshotDto } from '@chinese-analyzer/shared';

export interface RuMarketCollector {
  readonly sourceName: string;
  fetchSnapshots(part: PartDto): Promise<Omit<RuSnapshotDto, 'id'>[]>;
}

export interface CnMarketCollector {
  readonly sourceName: string;
  fetchQuotes(part: PartDto): Promise<Omit<CnQuoteDto, 'id'>[]>;
}
