"""Capital allocator for starter budgets (e.g. 300,000 RUB)."""

from __future__ import annotations

from collections import defaultdict

from chinese_analyzer.models import PartOpportunity, PortfolioItem, PortfolioPlan


def build_portfolio_plan(
    opportunities: list[PartOpportunity],
    *,
    total_budget_rub: float = 300_000.0,
    purchasing_share: float = 0.72,
    marketing_share: float = 0.08,
    max_sku_share: float = 0.18,
    max_brand_share: float = 0.35,
    max_units_per_sku: int = 3,
    min_roi_pct: float = 35.0,
    min_opportunity_score: float = 55.0,
    max_chargeable_weight_kg: float = 12.0,
) -> PortfolioPlan:
    """
    Build a diversified first-batch purchase plan that fits safely inside the
    user's starting capital, leaving reserves for Avito ads and cash buffer.
    """
    purchasing_cap = round(total_budget_rub * purchasing_share, 2)
    marketing_reserve = round(total_budget_rub * marketing_share, 2)
    safety_reserve = round(
        total_budget_rub - purchasing_cap - marketing_reserve, 2
    )

    max_per_sku_rub = purchasing_cap * max_sku_share
    max_per_brand_rub = purchasing_cap * max_brand_share

    eligible = [
        opp
        for opp in opportunities
        if opp.economics.net_profit_rub > 0
        and opp.economics.roi_pct >= min_roi_pct
        and opp.opportunity_score >= min_opportunity_score
        and opp.economics.chargeable_weight_kg <= max_chargeable_weight_kg
        and opp.economics.landed_cost_rub * max(1, opp.cn_quote.moq) <= max_per_sku_rub
    ]
    eligible.sort(
        key=lambda o: (o.opportunity_score, o.economics.roi_pct),
        reverse=True,
    )

    allocated = 0.0
    brand_spend: dict[str, float] = defaultdict(float)
    qty_by_key: dict[tuple[int | None, str], int] = {}
    selected_map: dict[tuple[int | None, str], PartOpportunity] = {}

    # Pass 1: diversify across top eligible SKUs (1 MOQ each first)
    for opp in eligible:
        unit_cost = opp.economics.landed_cost_rub
        moq = max(1, opp.cn_quote.moq)
        batch_cost = unit_cost * moq
        brand = opp.vehicle.brand

        if allocated + batch_cost > purchasing_cap:
            continue
        if brand_spend[brand] + batch_cost > max_per_brand_rub:
            continue

        key = (opp.part.id, opp.ru_snapshot.condition)
        qty_by_key[key] = moq
        selected_map[key] = opp
        allocated += batch_cost
        brand_spend[brand] += batch_cost

    # Pass 2: top-up highest-scoring liquid SKUs up to max_units_per_sku
    for opp in eligible:
        key = (opp.part.id, opp.ru_snapshot.condition)
        if key not in qty_by_key:
            continue
        unit_cost = opp.economics.landed_cost_rub
        brand = opp.vehicle.brand

        while qty_by_key[key] < max_units_per_sku:
            next_sku_cost = (qty_by_key[key] + 1) * unit_cost
            if next_sku_cost > max_per_sku_rub:
                break
            if allocated + unit_cost > purchasing_cap:
                break
            if brand_spend[brand] + unit_cost > max_per_brand_rub:
                break
            qty_by_key[key] += 1
            allocated += unit_cost
            brand_spend[brand] += unit_cost

    items: list[PortfolioItem] = []
    total_revenue = 0.0
    total_profit = 0.0
    total_units = 0
    total_weight = 0.0

    for key, qty in qty_by_key.items():
        opp = selected_map[key]
        item_cost = round(opp.economics.landed_cost_rub * qty, 2)
        item_rev = round(opp.economics.expected_sell_price_rub * qty, 2)
        item_profit = round(opp.economics.net_profit_rub * qty, 2)
        item_weight = round(opp.economics.chargeable_weight_kg * qty, 2)

        total_revenue += item_rev
        total_profit += item_profit
        total_units += qty
        total_weight += item_weight

        quality = (
            "manual_verified"
            if (
                opp.ru_snapshot.data_quality != "demo_seed"
                and opp.cn_quote.data_quality != "demo_seed"
            )
            else "demo_seed"
        )

        items.append(
            PortfolioItem(
                oem_number=opp.part.oem_number,
                vehicle_label=f"{opp.vehicle.brand} {opp.vehicle.model}",
                part_name_ru=opp.part.name_ru,
                category=opp.part.category,
                condition=opp.ru_snapshot.condition,
                qty=qty,
                unit_landed_cost_rub=opp.economics.landed_cost_rub,
                total_landed_cost_rub=item_cost,
                expected_revenue_rub=item_rev,
                expected_net_profit_rub=item_profit,
                roi_pct=opp.economics.roi_pct,
                liquidity_score=opp.liquidity.liquidity_score,
                opportunity_score=opp.opportunity_score,
                avg_days_to_sell=opp.ru_snapshot.avg_days_to_sell,
                total_weight_kg=item_weight,
                data_quality=quality,
            )
        )

    items.sort(key=lambda x: x.opportunity_score, reverse=True)
    blended_roi = (total_profit / allocated * 100.0) if allocated > 0 else 0.0

    return PortfolioPlan(
        total_budget_rub=round(total_budget_rub, 2),
        purchasing_cap_rub=purchasing_cap,
        marketing_reserve_rub=marketing_reserve,
        safety_reserve_rub=safety_reserve,
        allocated_rub=round(allocated, 2),
        unallocated_purchasing_rub=round(purchasing_cap - allocated, 2),
        expected_revenue_rub=round(total_revenue, 2),
        expected_net_profit_rub=round(total_profit, 2),
        blended_roi_pct=round(blended_roi, 1),
        total_units=total_units,
        total_weight_kg=round(total_weight, 2),
        items=items,
    )
