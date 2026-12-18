"""Unit economics calculator for China -> Moscow auto parts arbitrage."""

from __future__ import annotations

from chinese_analyzer.models import (
    CnQuote,
    EconomicsConfig,
    Part,
    RuSnapshot,
    UnitEconomicsResult,
)


def calculate_unit_economics(
    part: Part,
    ru_snapshot: RuSnapshot,
    cn_quote: CnQuote,
    config: EconomicsConfig | None = None,
) -> UnitEconomicsResult:
    """Calculate landed cost in Moscow, net profit, ROI, and margin."""
    cfg = config or EconomicsConfig()

    goods_cost_rub = cn_quote.unit_price_cny * cfg.cny_rub_rate
    domestic_shipping_rub = cn_quote.domestic_shipping_cny * cfg.cny_rub_rate
    cn_subtotal_rub = goods_cost_rub + domestic_shipping_rub
    buyer_fee_rub = cn_subtotal_rub * (cfg.buyer_fee_pct / 100.0)

    actual_weight_kg = max(0.05, part.weight_kg)
    volumetric_weight_kg = part.volume_m3 * cfg.volumetric_factor_kg_per_m3
    chargeable_weight_kg = max(actual_weight_kg, volumetric_weight_kg)

    insurance_rub = goods_cost_rub * (cfg.insurance_pct / 100.0)
    crating_rub = (
        cfg.crating_fee_usd_fragile * cfg.usd_rub_rate if part.is_fragile else 0.0
    )

    customs_and_vat_rub = 0.0
    if cfg.logistics_mode == "cargo_auto":
        international_freight_rub = (
            chargeable_weight_kg * cfg.cargo_rate_usd_per_kg * cfg.usd_rub_rate
        )
    elif cfg.logistics_mode == "cargo_avia":
        international_freight_rub = (
            chargeable_weight_kg * cfg.avia_rate_usd_per_kg * cfg.usd_rub_rate
        )
    elif cfg.logistics_mode == "white":
        international_freight_rub = (
            chargeable_weight_kg * cfg.white_freight_usd_per_kg * cfg.usd_rub_rate
        )
        customs_base = cn_subtotal_rub + international_freight_rub + insurance_rub
        duty = customs_base * (cfg.white_duty_pct / 100.0)
        vat = (customs_base + duty) * (cfg.white_vat_pct / 100.0)
        customs_and_vat_rub = duty + vat + cfg.white_broker_rub_per_unit
    else:
        raise ValueError(f"Unsupported logistics_mode: {cfg.logistics_mode}")

    moscow_pickup_rub = cfg.moscow_pickup_rub

    landed_cost_rub = (
        goods_cost_rub
        + domestic_shipping_rub
        + buyer_fee_rub
        + international_freight_rub
        + insurance_rub
        + crating_rub
        + customs_and_vat_rub
        + moscow_pickup_rub
    )

    # Expected sale price depends on sales channel:
    # - avito_b2c targets slightly below median for faster turnover (95% of median)
    # - sto_b2b gives B2B discount to repair shops for volume/speed
    if cfg.sales_channel == "avito_b2c":
        expected_sell_price_rub = ru_snapshot.median_price_rub * 0.95
        ad_pct = cfg.avito_ad_pct
    elif cfg.sales_channel == "sto_b2b":
        expected_sell_price_rub = ru_snapshot.median_price_rub * (
            1.0 - cfg.sto_discount_pct / 100.0
        )
        ad_pct = cfg.sto_ad_pct
    else:
        raise ValueError(f"Unsupported sales_channel: {cfg.sales_channel}")

    channel_marketing_rub = expected_sell_price_rub * (ad_pct / 100.0)
    tax_rub = expected_sell_price_rub * (cfg.tax_pct / 100.0)
    defect_buffer_rub = landed_cost_rub * (cfg.defect_buffer_pct / 100.0)

    net_profit_rub = (
        expected_sell_price_rub
        - landed_cost_rub
        - channel_marketing_rub
        - tax_rub
        - defect_buffer_rub
    )

    roi_pct = (net_profit_rub / landed_cost_rub * 100.0) if landed_cost_rub > 0 else 0.0
    margin_pct = (
        (net_profit_rub / expected_sell_price_rub * 100.0)
        if expected_sell_price_rub > 0
        else 0.0
    )
    profit_per_kg_rub = net_profit_rub / chargeable_weight_kg

    return UnitEconomicsResult(
        goods_cost_rub=round(goods_cost_rub, 2),
        domestic_shipping_rub=round(domestic_shipping_rub, 2),
        buyer_fee_rub=round(buyer_fee_rub, 2),
        actual_weight_kg=round(actual_weight_kg, 2),
        volumetric_weight_kg=round(volumetric_weight_kg, 2),
        chargeable_weight_kg=round(chargeable_weight_kg, 2),
        international_freight_rub=round(international_freight_rub, 2),
        insurance_rub=round(insurance_rub, 2),
        crating_rub=round(crating_rub, 2),
        customs_and_vat_rub=round(customs_and_vat_rub, 2),
        moscow_pickup_rub=round(moscow_pickup_rub, 2),
        landed_cost_rub=round(landed_cost_rub, 2),
        expected_sell_price_rub=round(expected_sell_price_rub, 2),
        channel_marketing_rub=round(channel_marketing_rub, 2),
        tax_rub=round(tax_rub, 2),
        defect_buffer_rub=round(defect_buffer_rub, 2),
        net_profit_rub=round(net_profit_rub, 2),
        roi_pct=round(roi_pct, 1),
        margin_pct=round(margin_pct, 1),
        profit_per_kg_rub=round(profit_per_kg_rub, 2),
    )
