"""Liquidity scoring, opportunity ranking, and risk warnings."""

from __future__ import annotations

import math

from chinese_analyzer.economics import calculate_unit_economics
from chinese_analyzer.models import (
    CnQuote,
    EconomicsConfig,
    LiquidityResult,
    Part,
    PartOpportunity,
    RuSnapshot,
    Vehicle,
)


def _clamp(value: float, low: float = 0.0, high: float = 100.0) -> float:
    return max(low, min(high, value))


def calculate_liquidity(
    part: Part,
    vehicle: Vehicle,
    ru_snapshot: RuSnapshot,
) -> LiquidityResult:
    """
    Estimate part liquidity on Avito / RF market using dynamic signals:
      - avg_views_per_day (30%)
      - stock deficit ratio: on-order vs in-stock (30%)
      - turnover speed: avg_days_to_sell (25%)
      - search demand & STO B2B demand & RF fleet size (15%)
    """
    # 1. Views velocity: 25+ views/day per OEM listing is very strong in auto parts
    views_score = _clamp((ru_snapshot.avg_views_per_day / 25.0) * 100.0)

    # 2. Stock deficit: high share of "on order from China" + few local stock listings
    total_supply = ru_snapshot.listings_in_stock + ru_snapshot.listings_on_order
    deficit_ratio = (ru_snapshot.listings_on_order + 1.0) / (total_supply + 1.0)
    # Bonus if local in-stock competition is low (<= 5 listings)
    scarcity_bonus = 20.0 if ru_snapshot.listings_in_stock <= 3 else (
        10.0 if ru_snapshot.listings_in_stock <= 6 else 0.0
    )
    deficit_score = _clamp(deficit_ratio * 85.0 + scarcity_bonus)

    # 3. Turnover speed: 7 days -> 100, 30 days -> ~55, 60+ days -> ~10
    days = max(1.0, ru_snapshot.avg_days_to_sell)
    turnover_score = _clamp(112.0 - days * 1.75)

    # 4. Search & B2B demand
    ws_component = _clamp((math.log10(max(10, ru_snapshot.wordstat_monthly)) - 1.0) * 33.0)
    sto_bonus = {"low": 5.0, "medium": 18.0, "high": 32.0}.get(part.b2b_sto_demand, 15.0)
    fleet_bonus = 15.0 if vehicle.fleet_size_rf >= 25_000 else (
        10.0 if vehicle.fleet_size_rf >= 10_000 else 5.0
    )
    demand_score = _clamp(ws_component * 0.55 + sto_bonus + fleet_bonus)

    liquidity_score = (
        views_score * 0.30
        + deficit_score * 0.30
        + turnover_score * 0.25
        + demand_score * 0.15
    )

    return LiquidityResult(
        views_score=round(views_score, 1),
        deficit_score=round(deficit_score, 1),
        turnover_score=round(turnover_score, 1),
        demand_score=round(demand_score, 1),
        deficit_ratio=round(deficit_ratio, 2),
        liquidity_score=round(liquidity_score, 1),
    )


def evaluate_opportunity(
    vehicle: Vehicle,
    part: Part,
    ru_snapshot: RuSnapshot,
    cn_quote: CnQuote,
    config: EconomicsConfig | None = None,
) -> PartOpportunity:
    """Combine unit economics, liquidity, budget fit, and logistics safety."""
    cfg = config or EconomicsConfig()
    econ = calculate_unit_economics(part, ru_snapshot, cn_quote, cfg)
    liq = calculate_liquidity(part, vehicle, ru_snapshot)

    # ROI score: 0% -> 0, 50% -> 50, 120%+ -> 100
    roi_score = _clamp((econ.roi_pct / 120.0) * 100.0)

    # Capital fit score for starter budget (e.g. 300k RUB):
    # Ideally 1 unit costs <= 10% of total budget (30k RUB) for healthy diversification.
    budget = max(50_000.0, cfg.total_budget_rub)
    unit_share = econ.landed_cost_rub / budget
    if unit_share <= 0.08:
        capital_fit_score = 100.0
    elif unit_share <= 0.15:
        capital_fit_score = 82.0
    elif unit_share <= 0.25:
        capital_fit_score = 55.0
    elif unit_share <= 0.40:
        capital_fit_score = 25.0
    else:
        capital_fit_score = 5.0

    # Logistics safety score: rewards compact, lightweight, non-fragile goods
    safety = 100.0
    if part.is_fragile:
        safety -= 22.0
    if econ.chargeable_weight_kg > 10.0:
        safety -= 30.0
    elif econ.chargeable_weight_kg > 5.0:
        safety -= 15.0
    if econ.volumetric_weight_kg > econ.actual_weight_kg * 1.5:
        safety -= 20.0
    logistics_safety_score = _clamp(safety)

    # Composite Opportunity Score (0..100)
    if econ.net_profit_rub <= 0:
        opportunity_score = 0.0
    else:
        opportunity_score = (
            liq.liquidity_score * 0.40
            + roi_score * 0.35
            + capital_fit_score * 0.15
            + logistics_safety_score * 0.10
        )

    warnings: list[str] = []
    if ru_snapshot.data_quality == "demo_seed" or cn_quote.data_quality == "demo_seed":
        warnings.append("DEMO_DATA: проверьте живые цены перед закупкой")
    if part.is_fragile:
        warnings.append("ХРУПКОЕ: нужна деревянная обрешётка в Китае")
    if econ.volumetric_weight_kg > econ.actual_weight_kg * 1.5:
        warnings.append(
            f"ОБЪЁМНЫЙ ВЕС ({econ.volumetric_weight_kg:.1f} кг > факт {econ.actual_weight_kg:.1f} кг)"
        )
    if unit_share > 0.20:
        warnings.append(
            f"ВЫСОКИЙ ЧЕК: 1 шт. занимает {unit_share * 100:.0f}% всего бюджета"
        )
    if ru_snapshot.listings_in_stock >= 12 and liq.deficit_ratio < 0.35:
        warnings.append("ВЫСОКАЯ КОНКУРЕНЦИЯ В НАЛИЧИИ В РФ")
    if econ.roi_pct < 25.0:
        warnings.append("НИЗКИЙ ROI (<25%) — рискованно для старта")
    if cn_quote.moq > 1 and (cn_quote.moq * econ.landed_cost_rub) > budget * 0.25:
        warnings.append(f"ВЫСОКИЙ MOQ ({cn_quote.moq} шт.)")

    return PartOpportunity(
        part=part,
        vehicle=vehicle,
        ru_snapshot=ru_snapshot,
        cn_quote=cn_quote,
        economics=econ,
        liquidity=liq,
        capital_fit_score=round(capital_fit_score, 1),
        logistics_safety_score=round(logistics_safety_score, 1),
        opportunity_score=round(opportunity_score, 1),
        warnings=warnings,
    )


def rank_opportunities(
    pairs: list[tuple[Vehicle, Part, RuSnapshot, CnQuote]],
    config: EconomicsConfig | None = None,
) -> list[PartOpportunity]:
    """Evaluate and sort opportunities from best to worst."""
    evaluated = [
        evaluate_opportunity(v, p, ru, cn, config) for v, p, ru, cn in pairs
    ]
    evaluated.sort(
        key=lambda item: (item.opportunity_score, item.economics.roi_pct),
        reverse=True,
    )
    return evaluated
