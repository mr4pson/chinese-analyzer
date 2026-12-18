"""Core domain models and configuration dataclasses."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Literal

Segment = Literal["mass", "premium"]
PartCategory = Literal[
    "optics",
    "electronics",
    "sensors",
    "mirrors",
    "body",
    "suspension",
    "cooling",
    "consumables",
]
Condition = Literal["oem_new", "aftermarket", "used"]
DataQuality = Literal["demo_seed", "manual_verified", "api_live"]
LogisticsMode = Literal["cargo_auto", "cargo_avia", "white"]
SalesChannel = Literal["avito_b2c", "sto_b2b"]
StoDemand = Literal["low", "medium", "high"]


@dataclass(slots=True)
class Vehicle:
    id: int | None
    brand: str
    model: str
    cn_name: str
    segment: Segment
    fleet_size_rf: int
    avg_age_years: float


@dataclass(slots=True)
class Part:
    id: int | None
    vehicle_id: int
    oem_number: str
    name_ru: str
    name_cn: str
    category: PartCategory
    weight_kg: float
    length_cm: float
    width_cm: float
    height_cm: float
    is_fragile: bool = False
    b2b_sto_demand: StoDemand = "medium"
    cross_numbers: list[str] = field(default_factory=list)
    notes: str = ""

    @property
    def volume_m3(self) -> float:
        return (self.length_cm * self.width_cm * self.height_cm) / 1_000_000.0


@dataclass(slots=True)
class RuSnapshot:
    id: int | None
    part_id: int
    source: str
    condition: Condition
    captured_at: str
    median_price_rub: float
    min_price_rub: float
    listings_in_stock: int
    listings_on_order: int
    avg_views_per_day: float
    avg_days_to_sell: float
    wordstat_monthly: int = 0
    data_quality: DataQuality = "demo_seed"


@dataclass(slots=True)
class CnQuote:
    id: int | None
    part_id: int
    source: str
    condition: Condition
    captured_at: str
    unit_price_cny: float
    domestic_shipping_cny: float = 15.0
    moq: int = 1
    seller_rating: float = 4.8
    is_complete_assembly: bool = True
    url: str = ""
    data_quality: DataQuality = "demo_seed"


@dataclass(slots=True)
class EconomicsConfig:
    """Configurable financial, FX, logistics, and sales parameters."""

    cny_rub_rate: float = 13.8
    usd_rub_rate: float = 98.0
    logistics_mode: LogisticsMode = "cargo_auto"
    cargo_rate_usd_per_kg: float = 4.6
    avia_rate_usd_per_kg: float = 11.5
    volumetric_factor_kg_per_m3: float = 180.0
    buyer_fee_pct: float = 5.0
    insurance_pct: float = 2.0
    crating_fee_usd_fragile: float = 14.0
    moscow_pickup_rub: float = 350.0
    # White customs import assumptions (used when logistics_mode == "white")
    white_freight_usd_per_kg: float = 3.2
    white_duty_pct: float = 5.0
    white_vat_pct: float = 20.0
    white_broker_rub_per_unit: float = 1800.0
    # Sales & taxes in Russia
    sales_channel: SalesChannel = "avito_b2c"
    avito_ad_pct: float = 6.0
    sto_ad_pct: float = 1.5
    sto_discount_pct: float = 12.0
    tax_pct: float = 6.0  # USN 6% default (set 0 for personal test estimate if needed)
    defect_buffer_pct: float = 5.0
    # Capital constraint
    total_budget_rub: float = 300_000.0

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass(slots=True)
class UnitEconomicsResult:
    goods_cost_rub: float
    domestic_shipping_rub: float
    buyer_fee_rub: float
    actual_weight_kg: float
    volumetric_weight_kg: float
    chargeable_weight_kg: float
    international_freight_rub: float
    insurance_rub: float
    crating_rub: float
    customs_and_vat_rub: float
    moscow_pickup_rub: float
    landed_cost_rub: float
    expected_sell_price_rub: float
    channel_marketing_rub: float
    tax_rub: float
    defect_buffer_rub: float
    net_profit_rub: float
    roi_pct: float
    margin_pct: float
    profit_per_kg_rub: float

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass(slots=True)
class LiquidityResult:
    views_score: float
    deficit_score: float
    turnover_score: float
    demand_score: float
    deficit_ratio: float
    liquidity_score: float

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass(slots=True)
class PartOpportunity:
    part: Part
    vehicle: Vehicle
    ru_snapshot: RuSnapshot
    cn_quote: CnQuote
    economics: UnitEconomicsResult
    liquidity: LiquidityResult
    capital_fit_score: float
    logistics_safety_score: float
    opportunity_score: float
    warnings: list[str]

    def to_dict(self) -> dict:
        return {
            "part": asdict(self.part),
            "vehicle": asdict(self.vehicle),
            "ru_snapshot": asdict(self.ru_snapshot),
            "cn_quote": asdict(self.cn_quote),
            "economics": self.economics.to_dict(),
            "liquidity": self.liquidity.to_dict(),
            "capital_fit_score": round(self.capital_fit_score, 1),
            "logistics_safety_score": round(self.logistics_safety_score, 1),
            "opportunity_score": round(self.opportunity_score, 1),
            "warnings": self.warnings,
        }


@dataclass(slots=True)
class PortfolioItem:
    oem_number: str
    vehicle_label: str
    part_name_ru: str
    category: str
    condition: str
    qty: int
    unit_landed_cost_rub: float
    total_landed_cost_rub: float
    expected_revenue_rub: float
    expected_net_profit_rub: float
    roi_pct: float
    liquidity_score: float
    opportunity_score: float
    avg_days_to_sell: float
    total_weight_kg: float
    data_quality: str

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass(slots=True)
class PortfolioPlan:
    total_budget_rub: float
    purchasing_cap_rub: float
    marketing_reserve_rub: float
    safety_reserve_rub: float
    allocated_rub: float
    unallocated_purchasing_rub: float
    expected_revenue_rub: float
    expected_net_profit_rub: float
    blended_roi_pct: float
    total_units: int
    total_weight_kg: float
    items: list[PortfolioItem]

    def to_dict(self) -> dict:
        data = asdict(self)
        data["items"] = [item.to_dict() for item in self.items]
        return data
