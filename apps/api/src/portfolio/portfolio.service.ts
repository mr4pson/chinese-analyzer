import { Injectable } from '@nestjs/common';
import {
  DataQuality,
  PartOpportunityDto,
  PortfolioItemDto,
  PortfolioPlanDto,
} from '@chinese-analyzer/shared';

export interface PortfolioOptions {
  totalBudgetRub?: number;
  purchasingShare?: number;
  marketingShare?: number;
  maxSkuShare?: number;
  maxBrandShare?: number;
  maxUnitsPerSku?: number;
  minRoiPct?: number;
  minOpportunityScore?: number;
  maxChargeableWeightKg?: number;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

@Injectable()
export class PortfolioService {
  buildPlan(
    opportunities: PartOpportunityDto[],
    options: PortfolioOptions = {},
  ): PortfolioPlanDto {
    const totalBudgetRub = options.totalBudgetRub ?? 300_000;
    const purchasingShare = options.purchasingShare ?? 0.72;
    const marketingShare = options.marketingShare ?? 0.08;
    const maxSkuShare = options.maxSkuShare ?? 0.18;
    const maxBrandShare = options.maxBrandShare ?? 0.35;
    const maxUnitsPerSku = options.maxUnitsPerSku ?? 3;
    const minRoiPct = options.minRoiPct ?? 35;
    const minOpportunityScore = options.minOpportunityScore ?? 55;
    const maxChargeableWeightKg = options.maxChargeableWeightKg ?? 12;

    const purchasingCapRub = round2(totalBudgetRub * purchasingShare);
    const marketingReserveRub = round2(totalBudgetRub * marketingShare);
    const safetyReserveRub = round2(
      totalBudgetRub - purchasingCapRub - marketingReserveRub,
    );

    const maxPerSkuRub = purchasingCapRub * maxSkuShare;
    const maxPerBrandRub = purchasingCapRub * maxBrandShare;

    const eligible = opportunities
      .filter(
        (opp) =>
          opp.economics.netProfitRub > 0 &&
          opp.economics.roiPct >= minRoiPct &&
          opp.opportunityScore >= minOpportunityScore &&
          opp.economics.chargeableWeightKg <= maxChargeableWeightKg &&
          opp.economics.landedCostRub * Math.max(1, opp.cnQuote.moq) <=
            maxPerSkuRub,
      )
      .sort(
        (a, b) =>
          b.opportunityScore - a.opportunityScore ||
          b.economics.roiPct - a.economics.roiPct,
      );

    let allocated = 0;
    const brandSpend = new Map<string, number>();
    const qtyByKey = new Map<string, number>();
    const selectedMap = new Map<string, PartOpportunityDto>();

    // Pass 1: diversify across top eligible SKUs (1 MOQ each)
    for (const opp of eligible) {
      const unitCost = opp.economics.landedCostRub;
      const moq = Math.max(1, opp.cnQuote.moq);
      const batchCost = unitCost * moq;
      const brand = opp.vehicle.brand;
      const currentBrandSpend = brandSpend.get(brand) ?? 0;

      if (allocated + batchCost > purchasingCapRub) continue;
      if (currentBrandSpend + batchCost > maxPerBrandRub) continue;

      const key = `${opp.part.id}:${opp.ruSnapshot.condition}`;
      qtyByKey.set(key, moq);
      selectedMap.set(key, opp);
      allocated += batchCost;
      brandSpend.set(brand, currentBrandSpend + batchCost);
    }

    // Pass 2: top up highest-scoring liquid SKUs up to maxUnitsPerSku
    for (const opp of eligible) {
      const key = `${opp.part.id}:${opp.ruSnapshot.condition}`;
      const existingQty = qtyByKey.get(key);
      if (!existingQty) continue;

      const unitCost = opp.economics.landedCostRub;
      const brand = opp.vehicle.brand;
      let qty = existingQty;

      while (qty < maxUnitsPerSku) {
        const nextSkuCost = (qty + 1) * unitCost;
        const currentBrandSpend = brandSpend.get(brand) ?? 0;
        if (nextSkuCost > maxPerSkuRub) break;
        if (allocated + unitCost > purchasingCapRub) break;
        if (currentBrandSpend + unitCost > maxPerBrandRub) break;

        qty += 1;
        qtyByKey.set(key, qty);
        allocated += unitCost;
        brandSpend.set(brand, currentBrandSpend + unitCost);
      }
    }

    const items: PortfolioItemDto[] = [];
    let totalRevenue = 0;
    let totalProfit = 0;
    let totalUnits = 0;
    let totalWeight = 0;

    for (const [key, qty] of qtyByKey.entries()) {
      const opp = selectedMap.get(key)!;
      const itemCost = round2(opp.economics.landedCostRub * qty);
      const itemRev = round2(opp.economics.expectedSellPriceRub * qty);
      const itemProfit = round2(opp.economics.netProfitRub * qty);
      const itemWeight = round2(opp.economics.chargeableWeightKg * qty);

      totalRevenue += itemRev;
      totalProfit += itemProfit;
      totalUnits += qty;
      totalWeight += itemWeight;

      const dataQuality: DataQuality =
        opp.ruSnapshot.dataQuality !== 'demo_seed' &&
        opp.cnQuote.dataQuality !== 'demo_seed'
          ? 'manual_verified'
          : 'demo_seed';

      items.push({
        oemNumber: opp.part.oemNumber,
        vehicleLabel: `${opp.vehicle.brand} ${opp.vehicle.model}`,
        partNameRu: opp.part.nameRu,
        category: opp.part.category,
        condition: opp.ruSnapshot.condition,
        qty,
        unitLandedCostRub: opp.economics.landedCostRub,
        totalLandedCostRub: itemCost,
        expectedRevenueRub: itemRev,
        expectedNetProfitRub: itemProfit,
        roiPct: opp.economics.roiPct,
        liquidityScore: opp.liquidity.liquidityScore,
        opportunityScore: opp.opportunityScore,
        avgDaysToSell: opp.ruSnapshot.avgDaysToSell,
        totalWeightKg: itemWeight,
        dataQuality,
      });
    }

    items.sort((a, b) => b.opportunityScore - a.opportunityScore);
    const blendedRoiPct = allocated > 0 ? (totalProfit / allocated) * 100 : 0;

    return {
      totalBudgetRub: round2(totalBudgetRub),
      purchasingCapRub,
      marketingReserveRub,
      safetyReserveRub,
      allocatedRub: round2(allocated),
      unallocatedPurchasingRub: round2(purchasingCapRub - allocated),
      expectedRevenueRub: round2(totalRevenue),
      expectedNetProfitRub: round2(totalProfit),
      blendedRoiPct: round1(blendedRoiPct),
      totalUnits,
      totalWeightKg: round2(totalWeight),
      items,
    };
  }
}
