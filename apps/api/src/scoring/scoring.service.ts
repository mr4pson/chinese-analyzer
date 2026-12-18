import { Injectable } from '@nestjs/common';
import {
  CnQuoteDto,
  DEFAULT_ECONOMICS_CONFIG,
  EconomicsConfigDto,
  LiquidityResultDto,
  PartDto,
  PartOpportunityDto,
  RuSnapshotDto,
  VehicleDto,
} from '@chinese-analyzer/shared';
import { EconomicsService } from '../economics/economics.service';

export interface MarketPairInput {
  vehicle: VehicleDto;
  part: PartDto;
  ruSnapshot: RuSnapshotDto;
  cnQuote: CnQuoteDto;
}

function clamp(val: number, low = 0, high = 100): number {
  return Math.max(low, Math.min(high, val));
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

@Injectable()
export class ScoringService {
  constructor(private readonly economicsService: EconomicsService) {}

  calculateLiquidity(
    part: PartDto,
    vehicle: VehicleDto,
    ruSnapshot: RuSnapshotDto,
  ): LiquidityResultDto {
    const viewsScore = clamp((ruSnapshot.avgViewsPerDay / 25) * 100);

    const totalSupply = ruSnapshot.listingsInStock + ruSnapshot.listingsOnOrder;
    const deficitRatio = (ruSnapshot.listingsOnOrder + 1) / (totalSupply + 1);
    const scarcityBonus =
      ruSnapshot.listingsInStock <= 3
        ? 20
        : ruSnapshot.listingsInStock <= 6
          ? 10
          : 0;
    const deficitScore = clamp(deficitRatio * 85 + scarcityBonus);

    const days = Math.max(1, ruSnapshot.avgDaysToSell);
    const turnoverScore = clamp(112 - days * 1.75);

    const wsComponent = clamp(
      (Math.log10(Math.max(10, ruSnapshot.wordstatMonthly)) - 1) * 33,
    );
    const stoBonusMap = { low: 5, medium: 18, high: 32 } as const;
    const stoBonus = stoBonusMap[part.b2bStoDemand] ?? 15;
    const fleetBonus =
      vehicle.fleetSizeRf >= 25_000
        ? 15
        : vehicle.fleetSizeRf >= 10_000
          ? 10
          : 5;
    const demandScore = clamp(wsComponent * 0.55 + stoBonus + fleetBonus);

    const liquidityScore =
      viewsScore * 0.3 +
      deficitScore * 0.3 +
      turnoverScore * 0.25 +
      demandScore * 0.15;

    return {
      viewsScore: round1(viewsScore),
      deficitScore: round1(deficitScore),
      turnoverScore: round1(turnoverScore),
      demandScore: round1(demandScore),
      deficitRatio: round2(deficitRatio),
      liquidityScore: round1(liquidityScore),
    };
  }

  evaluateOpportunity(
    pair: MarketPairInput,
    partialConfig?: Partial<EconomicsConfigDto>,
  ): PartOpportunityDto {
    const cfg: EconomicsConfigDto = {
      ...DEFAULT_ECONOMICS_CONFIG,
      ...partialConfig,
    };
    const { vehicle, part, ruSnapshot, cnQuote } = pair;
    const economics = this.economicsService.calculate(
      part,
      ruSnapshot,
      cnQuote,
      cfg,
    );
    const liquidity = this.calculateLiquidity(part, vehicle, ruSnapshot);

    const roiScore = clamp((economics.roiPct / 120) * 100);

    const budget = Math.max(50_000, cfg.totalBudgetRub);
    const unitShare = economics.landedCostRub / budget;
    let capitalFitScore = 5;
    if (unitShare <= 0.08) capitalFitScore = 100;
    else if (unitShare <= 0.15) capitalFitScore = 82;
    else if (unitShare <= 0.25) capitalFitScore = 55;
    else if (unitShare <= 0.4) capitalFitScore = 25;

    let safety = 100;
    if (part.isFragile) safety -= 22;
    if (economics.chargeableWeightKg > 10) safety -= 30;
    else if (economics.chargeableWeightKg > 5) safety -= 15;
    if (economics.volumetricWeightKg > economics.actualWeightKg * 1.5) {
      safety -= 20;
    }
    const logisticsSafetyScore = clamp(safety);

    const opportunityScore =
      economics.netProfitRub <= 0
        ? 0
        : liquidity.liquidityScore * 0.4 +
          roiScore * 0.35 +
          capitalFitScore * 0.15 +
          logisticsSafetyScore * 0.1;

    const warnings: string[] = [];
    if (
      ruSnapshot.dataQuality === 'demo_seed' ||
      cnQuote.dataQuality === 'demo_seed'
    ) {
      warnings.push('DEMO_DATA: проверьте живые цены перед закупкой');
    }
    if (part.isFragile) {
      warnings.push('ХРУПКОЕ: нужна деревянная обрешётка в Китае');
    }
    if (economics.volumetricWeightKg > economics.actualWeightKg * 1.5) {
      warnings.push(
        `ОБЪЁМНЫЙ ВЕС (${economics.volumetricWeightKg.toFixed(1)} кг > факт ${economics.actualWeightKg.toFixed(1)} кг)`,
      );
    }
    if (unitShare > 0.2) {
      warnings.push(
        `ВЫСОКИЙ ЧЕК: 1 шт. занимает ${(unitShare * 100).toFixed(0)}% всего бюджета`,
      );
    }
    const totalRuListings =
      ruSnapshot.listingsInStock + ruSnapshot.listingsOnOrder;
    if (totalRuListings < 3) {
      warnings.push(
        `МАЛАЯ ВЫБОРКА РФ (${totalRuListings} объявл. — перепроверьте по OEM на Авито/ZZAP!)`,
      );
    }
    if (ruSnapshot.demandVerified === false) {
      warnings.push(
        'СПРОС НЕ ПРОВЕРЕН: снимите просмотры с карточки Авито или заполните в «Разборе»',
      );
    }
    if (ruSnapshot.listingsInStock >= 12 && liquidity.deficitRatio < 0.35) {
      warnings.push('ВЫСОКАЯ КОНКУРЕНЦИЯ В НАЛИЧИИ В РФ');
    }
    if (economics.roiPct < 25) {
      warnings.push('НИЗКИЙ ROI (<25%) — рискованно для старта');
    }
    if (cnQuote.moq > 1 && cnQuote.moq * economics.landedCostRub > budget * 0.25) {
      warnings.push(`ВЫСОКИЙ MOQ (${cnQuote.moq} шт.)`);
    }

    return {
      part,
      vehicle,
      ruSnapshot,
      cnQuote,
      economics,
      liquidity,
      capitalFitScore: round1(capitalFitScore),
      logisticsSafetyScore: round1(logisticsSafetyScore),
      opportunityScore: round1(opportunityScore),
      warnings,
    };
  }

  rankOpportunities(
    pairs: MarketPairInput[],
    partialConfig?: Partial<EconomicsConfigDto>,
  ): PartOpportunityDto[] {
    return pairs
      .map((pair) => this.evaluateOpportunity(pair, partialConfig))
      .sort(
        (a, b) =>
          b.opportunityScore - a.opportunityScore ||
          b.economics.roiPct - a.economics.roiPct,
      );
  }
}
