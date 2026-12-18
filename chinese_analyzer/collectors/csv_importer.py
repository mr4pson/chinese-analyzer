"""CSV importer for user-verified Avito/ZZAP and 1688/Taobao quotes."""

from __future__ import annotations

import csv
from datetime import datetime, timezone
from pathlib import Path

from chinese_analyzer.db import Database
from chinese_analyzer.models import CnQuote, Part, RuSnapshot, Vehicle


def _to_bool(val: str) -> bool:
    return str(val).strip().lower() in ("1", "true", "yes", "да", "y")


def import_market_csv(db: Database, csv_path: str | Path) -> dict[str, int]:
    """
    Import manually verified or exported market rows from CSV into SQLite.
    Marks imported snapshots/quotes as `manual_verified` so they override demo rows.
    """
    path = Path(csv_path)
    if not path.exists():
        raise FileNotFoundError(f"CSV file not found: {path}")

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    counts = {"rows": 0, "ru_added": 0, "cn_added": 0}

    with path.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        for row in reader:
            if not row.get("oem_number"):
                continue

            vehicle = Vehicle(
                id=None,
                brand=row["brand"].strip(),
                model=row["model"].strip(),
                cn_name=row.get("cn_name", "").strip() or row["model"].strip(),
                segment=(row.get("segment", "mass").strip() or "mass"),  # type: ignore[arg-type]
                fleet_size_rf=int(float(row.get("fleet_size_rf") or 10000)),
                avg_age_years=float(row.get("avg_age_years") or 1.5),
            )
            vehicle_id = db.upsert_vehicle(vehicle)

            part = Part(
                id=None,
                vehicle_id=vehicle_id,
                oem_number=row["oem_number"].strip().upper(),
                name_ru=row["name_ru"].strip(),
                name_cn=row.get("name_cn", "").strip(),
                category=(row.get("category", "electronics").strip() or "electronics"),  # type: ignore[arg-type]
                weight_kg=float(row.get("weight_kg") or 1.0),
                length_cm=float(row.get("length_cm") or 20.0),
                width_cm=float(row.get("width_cm") or 15.0),
                height_cm=float(row.get("height_cm") or 10.0),
                is_fragile=_to_bool(row.get("is_fragile", "0")),
                b2b_sto_demand=(row.get("b2b_sto_demand", "medium").strip() or "medium"),  # type: ignore[arg-type]
                notes=row.get("notes", "").strip(),
            )
            part_id = db.upsert_part(part)

            condition = (row.get("condition", "oem_new").strip() or "oem_new")
            quality = (row.get("data_quality", "manual_verified").strip() or "manual_verified")

            if row.get("ru_median_price_rub"):
                median_rub = float(row["ru_median_price_rub"])
                min_rub = float(row.get("ru_min_price_rub") or median_rub * 0.88)
                db.add_ru_snapshot(
                    RuSnapshot(
                        id=None,
                        part_id=part_id,
                        source=row.get("ru_source", "avito").strip() or "avito",
                        condition=condition,  # type: ignore[arg-type]
                        captured_at=now_iso,
                        median_price_rub=median_rub,
                        min_price_rub=min_rub,
                        listings_in_stock=int(float(row.get("listings_in_stock") or 3)),
                        listings_on_order=int(float(row.get("listings_on_order") or 5)),
                        avg_views_per_day=float(row.get("avg_views_per_day") or 12.0),
                        avg_days_to_sell=float(row.get("avg_days_to_sell") or 18.0),
                        wordstat_monthly=int(float(row.get("wordstat_monthly") or 250)),
                        data_quality=quality,  # type: ignore[arg-type]
                    )
                )
                counts["ru_added"] += 1

            if row.get("cn_unit_price_cny"):
                db.add_cn_quote(
                    CnQuote(
                        id=None,
                        part_id=part_id,
                        source=row.get("cn_source", "1688").strip() or "1688",
                        condition=condition,  # type: ignore[arg-type]
                        captured_at=now_iso,
                        unit_price_cny=float(row["cn_unit_price_cny"]),
                        domestic_shipping_cny=float(row.get("cn_domestic_shipping_cny") or 15.0),
                        moq=int(float(row.get("moq") or 1)),
                        seller_rating=float(row.get("seller_rating") or 4.8),
                        is_complete_assembly=_to_bool(row.get("is_complete_assembly", "1")),
                        url=row.get("cn_url", "").strip(),
                        data_quality=quality,  # type: ignore[arg-type]
                    )
                )
                counts["cn_added"] += 1

            counts["rows"] += 1

    return counts
