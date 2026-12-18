import { Injectable } from '@nestjs/common';
import {
  CnQuoteDto,
  DEFAULT_ECONOMICS_CONFIG,
  EconomicsConfigDto,
  PartDto,
  RuSnapshotDto,
  UnitEconomicsResultDto,
} from '@chinese-analyzer/shared';

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

@Injectable()
export class EconomicsService {
  calculate(
    part: PartDto,
    ruSnapshot: RuSnapshotDto,
    cnQuote: CnQuoteDto,
    partialConfig?: Partial<EconomicsConfigDto>,
  ): UnitEconomicsResultDto {
    const cfg: EconomicsConfigDto = {
      ...DEFAULT_ECONOMICS_CONFIG,
      ...partialConfig,
    };

    const goodsCostRub = cnQuote.unitPriceCny * cfg.cnyRubRate;
    const domesticShippingRub = cnQuote.domesticShippingCny * cfg.cnyRubRate;
    const cnSubtotalRub = goodsCostRub + domesticShippingRub;
    const buyerFeeRub = cnSubtotalRub * (cfg.buyerFeePct / 100);

    const actualWeightKg = Math.max(0.05, part.weightKg);
    const volumeM3 = (part.lengthCm * part.widthCm * part.heightCm) / 1_000_000;
    const volumetricWeightKg = volumeM3 * cfg.volumetricFactorKgPerM3;
    const chargeableWeightKg = Math.max(actualWeightKg, volumetricWeightKg);

    const insuranceRub = goodsCostRub * (cfg.insurancePct / 100);
    // Dedicated wooden crating applies to fragile items >= 1 kg (optics, mirrors, body);
    // tiny sensors/cameras (< 1 kg) ship in bubble wrap inside a consolidated carton.
    const cratingRub =
      part.isFragile && chargeableWeightKg >= 1.0
        ? cfg.cratingFeeUsdFragile * cfg.usdRubRate
        : 0;

    let internationalFreightRub = 0;
    let customsAndVatRub = 0;

    if (cfg.logisticsMode === 'cargo_auto') {
      internationalFreightRub =
        chargeableWeightKg * cfg.cargoRateUsdPerKg * cfg.usdRubRate;
    } else if (cfg.logisticsMode === 'cargo_avia') {
      internationalFreightRub =
        chargeableWeightKg * cfg.aviaRateUsdPerKg * cfg.usdRubRate;
    } else if (cfg.logisticsMode === 'white') {
      internationalFreightRub =
        chargeableWeightKg * cfg.whiteFreightUsdPerKg * cfg.usdRubRate;
      const customsBase = cnSubtotalRub + internationalFreightRub + insuranceRub;
      const duty = customsBase * (cfg.whiteDutyPct / 100);
      const vat = (customsBase + duty) * (cfg.whiteVatPct / 100);
      customsAndVatRub = duty + vat + cfg.whiteBrokerRubPerUnit;
    } else {
      throw new Error(`Unsupported logisticsMode: ${String(cfg.logisticsMode)}`);
    }

    const moscowPickupRub = cfg.moscowPickupRub;

    const landedCostRub =
      goodsCostRub +
      domesticShippingRub +
      buyerFeeRub +
      internationalFreightRub +
      insuranceRub +
      cratingRub +
      customsAndVatRub +
      moscowPickupRub;

    let expectedSellPriceRub = 0;
    let adPct = 0;
    if (cfg.salesChannel === 'avito_b2c') {
      expectedSellPriceRub = ruSnapshot.medianPriceRub * 0.95;
      adPct = cfg.avitoAdPct;
    } else if (cfg.salesChannel === 'sto_b2b') {
      expectedSellPriceRub =
        ruSnapshot.medianPriceRub * (1 - cfg.stoDiscountPct / 100);
      adPct = cfg.stoAdPct;
    } else {
      throw new Error(`Unsupported salesChannel: ${String(cfg.salesChannel)}`);
    }

    const channelMarketingRub = expectedSellPriceRub * (adPct / 100);
    const taxRub = expectedSellPriceRub * (cfg.taxPct / 100);
    const defectBufferRub = landedCostRub * (cfg.defectBufferPct / 100);

    const netProfitRub =
      expectedSellPriceRub -
      landedCostRub -
      channelMarketingRub -
      taxRub -
      defectBufferRub;

    const roiPct = landedCostRub > 0 ? (netProfitRub / landedCostRub) * 100 : 0;
    const marginPct =
      expectedSellPriceRub > 0
        ? (netProfitRub / expectedSellPriceRub) * 100
        : 0;
    const profitPerKgRub = netProfitRub / chargeableWeightKg;

    return {
      goodsCostRub: round2(goodsCostRub),
      domesticShippingRub: round2(domesticShippingRub),
      buyerFeeRub: round2(buyerFeeRub),
      actualWeightKg: round2(actualWeightKg),
      volumetricWeightKg: round2(volumetricWeightKg),
      chargeableWeightKg: round2(chargeableWeightKg),
      internationalFreightRub: round2(internationalFreightRub),
      insuranceRub: round2(insuranceRub),
      cratingRub: round2(cratingRub),
      customsAndVatRub: round2(customsAndVatRub),
      moscowPickupRub: round2(moscowPickupRub),
      landedCostRub: round2(landedCostRub),
      expectedSellPriceRub: round2(expectedSellPriceRub),
      channelMarketingRub: round2(channelMarketingRub),
      taxRub: round2(taxRub),
      defectBufferRub: round2(defectBufferRub),
      netProfitRub: round2(netProfitRub),
      roiPct: round1(roiPct),
      marginPct: round1(marginPct),
      profitPerKgRub: round2(profitPerKgRub),
    };
  }
}
