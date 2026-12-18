"""SQLite storage layer for Chinese Auto Parts Analyzer."""

from __future__ import annotations

from contextlib import contextmanager
import json
import sqlite3
from pathlib import Path
from typing import Iterator

from chinese_analyzer.models import CnQuote, Part, RuSnapshot, Vehicle

DEFAULT_DB_PATH = Path("data") / "analyzer.db"

SCHEMA_SQL = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS vehicles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    brand TEXT NOT NULL,
    model TEXT NOT NULL,
    cn_name TEXT NOT NULL,
    segment TEXT NOT NULL CHECK (segment IN ('mass', 'premium')),
    fleet_size_rf INTEGER NOT NULL DEFAULT 0,
    avg_age_years REAL NOT NULL DEFAULT 1.5,
    UNIQUE(brand, model)
);

CREATE TABLE IF NOT EXISTS parts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vehicle_id INTEGER NOT NULL,
    oem_number TEXT NOT NULL,
    name_ru TEXT NOT NULL,
    name_cn TEXT NOT NULL,
    category TEXT NOT NULL,
    weight_kg REAL NOT NULL,
    length_cm REAL NOT NULL,
    width_cm REAL NOT NULL,
    height_cm REAL NOT NULL,
    is_fragile INTEGER NOT NULL DEFAULT 0,
    b2b_sto_demand TEXT NOT NULL DEFAULT 'medium',
    cross_numbers TEXT NOT NULL DEFAULT '[]',
    notes TEXT NOT NULL DEFAULT '',
    FOREIGN KEY(vehicle_id) REFERENCES vehicles(id) ON DELETE CASCADE,
    UNIQUE(vehicle_id, oem_number)
);

CREATE TABLE IF NOT EXISTS ru_market_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    part_id INTEGER NOT NULL,
    source TEXT NOT NULL,
    condition TEXT NOT NULL CHECK (condition IN ('oem_new', 'aftermarket', 'used')),
    captured_at TEXT NOT NULL,
    median_price_rub REAL NOT NULL,
    min_price_rub REAL NOT NULL,
    listings_in_stock INTEGER NOT NULL DEFAULT 0,
    listings_on_order INTEGER NOT NULL DEFAULT 0,
    avg_views_per_day REAL NOT NULL DEFAULT 0.0,
    avg_days_to_sell REAL NOT NULL DEFAULT 30.0,
    wordstat_monthly INTEGER NOT NULL DEFAULT 0,
    data_quality TEXT NOT NULL DEFAULT 'demo_seed',
    FOREIGN KEY(part_id) REFERENCES parts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_ru_snapshots_part_cond_date
    ON ru_market_snapshots(part_id, condition, captured_at DESC);

CREATE TABLE IF NOT EXISTS cn_market_quotes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    part_id INTEGER NOT NULL,
    source TEXT NOT NULL,
    condition TEXT NOT NULL CHECK (condition IN ('oem_new', 'aftermarket', 'used')),
    captured_at TEXT NOT NULL,
    unit_price_cny REAL NOT NULL,
    domestic_shipping_cny REAL NOT NULL DEFAULT 15.0,
    moq INTEGER NOT NULL DEFAULT 1,
    seller_rating REAL NOT NULL DEFAULT 4.8,
    is_complete_assembly INTEGER NOT NULL DEFAULT 1,
    url TEXT NOT NULL DEFAULT '',
    data_quality TEXT NOT NULL DEFAULT 'demo_seed',
    FOREIGN KEY(part_id) REFERENCES parts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_cn_quotes_part_cond_date
    ON cn_market_quotes(part_id, condition, captured_at DESC);
"""


class Database:
    """Thin SQLite repository wrapper."""

    def __init__(self, db_path: str | Path = DEFAULT_DB_PATH) -> None:
        self.db_path = Path(db_path)

    @contextmanager
    def connect(self) -> Iterator[sqlite3.Connection]:
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def init_schema(self) -> None:
        with self.connect() as conn:
            conn.executescript(SCHEMA_SQL)

    def upsert_vehicle(self, vehicle: Vehicle) -> int:
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO vehicles (brand, model, cn_name, segment, fleet_size_rf, avg_age_years)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(brand, model) DO UPDATE SET
                    cn_name = excluded.cn_name,
                    segment = excluded.segment,
                    fleet_size_rf = excluded.fleet_size_rf,
                    avg_age_years = excluded.avg_age_years
                """,
                (
                    vehicle.brand,
                    vehicle.model,
                    vehicle.cn_name,
                    vehicle.segment,
                    vehicle.fleet_size_rf,
                    vehicle.avg_age_years,
                ),
            )
            row = conn.execute(
                "SELECT id FROM vehicles WHERE brand = ? AND model = ?",
                (vehicle.brand, vehicle.model),
            ).fetchone()
            return int(row["id"])

    def upsert_part(self, part: Part) -> int:
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO parts (
                    vehicle_id, oem_number, name_ru, name_cn, category,
                    weight_kg, length_cm, width_cm, height_cm,
                    is_fragile, b2b_sto_demand, cross_numbers, notes
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(vehicle_id, oem_number) DO UPDATE SET
                    name_ru = excluded.name_ru,
                    name_cn = excluded.name_cn,
                    category = excluded.category,
                    weight_kg = excluded.weight_kg,
                    length_cm = excluded.length_cm,
                    width_cm = excluded.width_cm,
                    height_cm = excluded.height_cm,
                    is_fragile = excluded.is_fragile,
                    b2b_sto_demand = excluded.b2b_sto_demand,
                    cross_numbers = excluded.cross_numbers,
                    notes = excluded.notes
                """,
                (
                    part.vehicle_id,
                    part.oem_number.strip().upper(),
                    part.name_ru,
                    part.name_cn,
                    part.category,
                    part.weight_kg,
                    part.length_cm,
                    part.width_cm,
                    part.height_cm,
                    1 if part.is_fragile else 0,
                    part.b2b_sto_demand,
                    json.dumps(part.cross_numbers, ensure_ascii=False),
                    part.notes,
                ),
            )
            row = conn.execute(
                "SELECT id FROM parts WHERE vehicle_id = ? AND oem_number = ?",
                (part.vehicle_id, part.oem_number.strip().upper()),
            ).fetchone()
            return int(row["id"])

    def add_ru_snapshot(self, snapshot: RuSnapshot) -> int:
        with self.connect() as conn:
            cur = conn.execute(
                """
                INSERT INTO ru_market_snapshots (
                    part_id, source, condition, captured_at,
                    median_price_rub, min_price_rub,
                    listings_in_stock, listings_on_order,
                    avg_views_per_day, avg_days_to_sell,
                    wordstat_monthly, data_quality
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    snapshot.part_id,
                    snapshot.source,
                    snapshot.condition,
                    snapshot.captured_at,
                    snapshot.median_price_rub,
                    snapshot.min_price_rub,
                    snapshot.listings_in_stock,
                    snapshot.listings_on_order,
                    snapshot.avg_views_per_day,
                    snapshot.avg_days_to_sell,
                    snapshot.wordstat_monthly,
                    snapshot.data_quality,
                ),
            )
            return int(cur.lastrowid)

    def add_cn_quote(self, quote: CnQuote) -> int:
        with self.connect() as conn:
            cur = conn.execute(
                """
                INSERT INTO cn_market_quotes (
                    part_id, source, condition, captured_at,
                    unit_price_cny, domestic_shipping_cny, moq,
                    seller_rating, is_complete_assembly, url, data_quality
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    quote.part_id,
                    quote.source,
                    quote.condition,
                    quote.captured_at,
                    quote.unit_price_cny,
                    quote.domestic_shipping_cny,
                    quote.moq,
                    quote.seller_rating,
                    1 if quote.is_complete_assembly else 0,
                    quote.url,
                    quote.data_quality,
                ),
            )
            return int(cur.lastrowid)

    def list_vehicles(self) -> list[Vehicle]:
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM vehicles ORDER BY brand, model"
            ).fetchall()
            return [
                Vehicle(
                    id=row["id"],
                    brand=row["brand"],
                    model=row["model"],
                    cn_name=row["cn_name"],
                    segment=row["segment"],
                    fleet_size_rf=row["fleet_size_rf"],
                    avg_age_years=row["avg_age_years"],
                )
                for row in rows
            ]

    def get_matched_market_pairs(
        self,
        *,
        brand: str | None = None,
        category: str | None = None,
        condition: str | None = None,
        verified_only: bool = False,
    ) -> list[tuple[Vehicle, Part, RuSnapshot, CnQuote]]:
        """
        Return latest RU snapshot paired with the best valid (complete assembly)
        CN quote for each (part_id, condition).
        Prefers manual_verified / api_live over demo_seed when available.
        """
        quality_clause = (
            "AND ru.data_quality IN ('manual_verified', 'api_live') "
            "AND cn.data_quality IN ('manual_verified', 'api_live')"
            if verified_only
            else ""
        )
        filters = []
        params: list = []
        if brand:
            filters.append("LOWER(v.brand) = LOWER(?)")
            params.append(brand)
        if category:
            filters.append("LOWER(p.category) = LOWER(?)")
            params.append(category)
        if condition:
            filters.append("LOWER(ru.condition) = LOWER(?)")
            params.append(condition)

        where_extra = ("AND " + " AND ".join(filters)) if filters else ""

        sql = f"""
        WITH ranked_ru AS (
            SELECT *,
                   ROW_NUMBER() OVER (
                       PARTITION BY part_id, condition
                       ORDER BY
                           CASE data_quality
                               WHEN 'api_live' THEN 3
                               WHEN 'manual_verified' THEN 2
                               ELSE 1
                           END DESC,
                           captured_at DESC,
                           id DESC
                   ) AS rn
            FROM ru_market_snapshots
        ),
        ranked_cn AS (
            SELECT *,
                   ROW_NUMBER() OVER (
                       PARTITION BY part_id, condition
                       ORDER BY
                           CASE data_quality
                               WHEN 'api_live' THEN 3
                               WHEN 'manual_verified' THEN 2
                               ELSE 1
                           END DESC,
                           captured_at DESC,
                           (unit_price_cny + domestic_shipping_cny) ASC,
                           id DESC
                   ) AS rn
            FROM cn_market_quotes
            WHERE is_complete_assembly = 1
        )
        SELECT
            v.id AS v_id, v.brand, v.model, v.cn_name, v.segment, v.fleet_size_rf, v.avg_age_years,
            p.id AS p_id, p.vehicle_id, p.oem_number, p.name_ru, p.name_cn, p.category,
            p.weight_kg, p.length_cm, p.width_cm, p.height_cm, p.is_fragile,
            p.b2b_sto_demand, p.cross_numbers, p.notes,
            ru.id AS ru_id, ru.source AS ru_source, ru.condition AS ru_condition,
            ru.captured_at AS ru_captured_at, ru.median_price_rub, ru.min_price_rub,
            ru.listings_in_stock, ru.listings_on_order, ru.avg_views_per_day,
            ru.avg_days_to_sell, ru.wordstat_monthly, ru.data_quality AS ru_quality,
            cn.id AS cn_id, cn.source AS cn_source, cn.condition AS cn_condition,
            cn.captured_at AS cn_captured_at, cn.unit_price_cny, cn.domestic_shipping_cny,
            cn.moq, cn.seller_rating, cn.is_complete_assembly, cn.url AS cn_url,
            cn.data_quality AS cn_quality
        FROM parts p
        JOIN vehicles v ON v.id = p.vehicle_id
        JOIN ranked_ru ru ON ru.part_id = p.id AND ru.rn = 1
        JOIN ranked_cn cn ON cn.part_id = p.id AND cn.condition = ru.condition AND cn.rn = 1
        WHERE 1 = 1
        {quality_clause}
        {where_extra}
        ORDER BY v.brand, v.model, p.oem_number
        """

        results: list[tuple[Vehicle, Part, RuSnapshot, CnQuote]] = []
        with self.connect() as conn:
            rows = conn.execute(sql, params).fetchall()
            for row in rows:
                vehicle = Vehicle(
                    id=row["v_id"],
                    brand=row["brand"],
                    model=row["model"],
                    cn_name=row["cn_name"],
                    segment=row["segment"],
                    fleet_size_rf=row["fleet_size_rf"],
                    avg_age_years=row["avg_age_years"],
                )
                part = Part(
                    id=row["p_id"],
                    vehicle_id=row["vehicle_id"],
                    oem_number=row["oem_number"],
                    name_ru=row["name_ru"],
                    name_cn=row["name_cn"],
                    category=row["category"],
                    weight_kg=row["weight_kg"],
                    length_cm=row["length_cm"],
                    width_cm=row["width_cm"],
                    height_cm=row["height_cm"],
                    is_fragile=bool(row["is_fragile"]),
                    b2b_sto_demand=row["b2b_sto_demand"],
                    cross_numbers=json.loads(row["cross_numbers"] or "[]"),
                    notes=row["notes"] or "",
                )
                ru = RuSnapshot(
                    id=row["ru_id"],
                    part_id=row["p_id"],
                    source=row["ru_source"],
                    condition=row["ru_condition"],
                    captured_at=row["ru_captured_at"],
                    median_price_rub=row["median_price_rub"],
                    min_price_rub=row["min_price_rub"],
                    listings_in_stock=row["listings_in_stock"],
                    listings_on_order=row["listings_on_order"],
                    avg_views_per_day=row["avg_views_per_day"],
                    avg_days_to_sell=row["avg_days_to_sell"],
                    wordstat_monthly=row["wordstat_monthly"],
                    data_quality=row["ru_quality"],
                )
                cn = CnQuote(
                    id=row["cn_id"],
                    part_id=row["p_id"],
                    source=row["cn_source"],
                    condition=row["cn_condition"],
                    captured_at=row["cn_captured_at"],
                    unit_price_cny=row["unit_price_cny"],
                    domestic_shipping_cny=row["domestic_shipping_cny"],
                    moq=row["moq"],
                    seller_rating=row["seller_rating"],
                    is_complete_assembly=bool(row["is_complete_assembly"]),
                    url=row["cn_url"],
                    data_quality=row["cn_quality"],
                )
                results.append((vehicle, part, ru, cn))
        return results

    def clear_demo_seed_rows(self) -> None:
        with self.connect() as conn:
            conn.execute("DELETE FROM ru_market_snapshots WHERE data_quality = 'demo_seed'")
            conn.execute("DELETE FROM cn_market_quotes WHERE data_quality = 'demo_seed'")

    def stats(self) -> dict[str, int]:
        with self.connect() as conn:
            return {
                "vehicles": conn.execute("SELECT COUNT(*) FROM vehicles").fetchone()[0],
                "parts": conn.execute("SELECT COUNT(*) FROM parts").fetchone()[0],
                "ru_snapshots": conn.execute("SELECT COUNT(*) FROM ru_market_snapshots").fetchone()[0],
                "cn_quotes": conn.execute("SELECT COUNT(*) FROM cn_market_quotes").fetchone()[0],
                "verified_ru": conn.execute(
                    "SELECT COUNT(*) FROM ru_market_snapshots WHERE data_quality != 'demo_seed'"
                ).fetchone()[0],
                "verified_cn": conn.execute(
                    "SELECT COUNT(*) FROM cn_market_quotes WHERE data_quality != 'demo_seed'"
                ).fetchone()[0],
            }
