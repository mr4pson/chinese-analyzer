"""Unit and integration tests for Chinese Auto Parts Analyzer."""

from __future__ import annotations

import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.request import Request, urlopen

from chinese_analyzer.collectors.base import OemTextParser
from chinese_analyzer.collectors.csv_importer import import_market_csv
from chinese_analyzer.db import Database
from chinese_analyzer.economics import calculate_unit_economics
from chinese_analyzer.models import CnQuote, EconomicsConfig, Part, RuSnapshot, Vehicle
from chinese_analyzer.portfolio import build_portfolio_plan
from chinese_analyzer.scoring import evaluate_opportunity, rank_opportunities
from chinese_analyzer.seed_data import seed_database
from chinese_analyzer.server import create_handler


class TestUnitEconomics(unittest.TestCase):
    def setUp(self) -> None:
        self.sensor = Part(
            id=1,
            vehicle_id=1,
            oem_number="8891807780",
            name_ru="Камера 360",
            name_cn="吉利星越L 前摄像头",
            category="sensors",
            weight_kg=0.3,
            length_cm=12,
            width_cm=10,
            height_cm=8,
            is_fragile=True,
            b2b_sto_demand="high",
        )
        self.bumper = Part(
            id=2,
            vehicle_id=1,
            oem_number="8888641122",
            name_ru="Бампер передний",
            name_cn="吉利星越L 前保险杠",
            category="body",
            weight_kg=6.5,
            length_cm=190,
            width_cm=58,
            height_cm=52,
            is_fragile=True,
            b2b_sto_demand="medium",
        )
        self.ru = RuSnapshot(
            id=1,
            part_id=1,
            source="avito",
            condition="oem_new",
            captured_at="2026-12-18T00:00:00Z",
            median_price_rub=17000,
            min_price_rub=15000,
            listings_in_stock=3,
            listings_on_order=10,
            avg_views_per_day=24.0,
            avg_days_to_sell=10.0,
            wordstat_monthly=700,
            data_quality="manual_verified",
        )
        self.cn = CnQuote(
            id=1,
            part_id=1,
            source="1688",
            condition="oem_new",
            captured_at="2026-12-18T00:00:00Z",
            unit_price_cny=390,
            domestic_shipping_cny=12,
            moq=1,
            seller_rating=4.9,
            is_complete_assembly=True,
            data_quality="manual_verified",
        )

    def test_compact_sensor_is_highly_profitable(self) -> None:
        cfg = EconomicsConfig(logistics_mode="cargo_auto", sales_channel="avito_b2c")
        res = calculate_unit_economics(self.sensor, self.ru, self.cn, cfg)
        self.assertGreater(res.net_profit_rub, 4000)
        self.assertGreater(res.roi_pct, 50)
        self.assertGreater(res.crating_rub, 0)
        self.assertEqual(res.chargeable_weight_kg, 0.3)

    def test_bulky_bumper_triggers_volumetric_weight_penalty(self) -> None:
        ru_bumper = RuSnapshot(
            id=2,
            part_id=2,
            source="avito",
            condition="oem_new",
            captured_at="2026-12-18T00:00:00Z",
            median_price_rub=39000,
            min_price_rub=34000,
            listings_in_stock=6,
            listings_on_order=6,
            avg_views_per_day=20.0,
            avg_days_to_sell=18.0,
            wordstat_monthly=900,
        )
        cn_bumper = CnQuote(
            id=2,
            part_id=2,
            source="1688",
            condition="oem_new",
            captured_at="2026-12-18T00:00:00Z",
            unit_price_cny=950,
            domestic_shipping_cny=90,
        )
        res = calculate_unit_economics(self.bumper, ru_bumper, cn_bumper, EconomicsConfig())
        self.assertGreater(res.volumetric_weight_kg, 90.0)
        self.assertEqual(res.chargeable_weight_kg, res.volumetric_weight_kg)
        self.assertLess(res.net_profit_rub, 0)

    def test_white_import_adds_customs_and_vat(self) -> None:
        cargo = calculate_unit_economics(
            self.sensor, self.ru, self.cn, EconomicsConfig(logistics_mode="cargo_auto")
        )
        white = calculate_unit_economics(
            self.sensor, self.ru, self.cn, EconomicsConfig(logistics_mode="white")
        )
        self.assertEqual(cargo.customs_and_vat_rub, 0.0)
        self.assertGreater(white.customs_and_vat_rub, 2000.0)

    def test_sto_b2b_applies_discount_and_lower_marketing(self) -> None:
        b2c = calculate_unit_economics(
            self.sensor, self.ru, self.cn, EconomicsConfig(sales_channel="avito_b2c")
        )
        b2b = calculate_unit_economics(
            self.sensor, self.ru, self.cn, EconomicsConfig(sales_channel="sto_b2b")
        )
        self.assertLess(b2b.expected_sell_price_rub, b2c.expected_sell_price_rub)
        self.assertLess(b2b.channel_marketing_rub, b2c.channel_marketing_rub)


class TestOemTextParser(unittest.TestCase):
    def test_extracts_oems_and_detects_chinese_traps(self) -> None:
        trap = OemTextParser.parse("吉利星越L 前大灯灯罩 8891807780 原厂")
        self.assertIn("8891807780", trap.extracted_oems)
        self.assertFalse(trap.is_complete_assembly)
        self.assertEqual(trap.detected_condition, "oem_new")

        used = OemTextParser.parse("理想L9 毫米波雷达 X01-36070011 拆车原厂件")
        self.assertIn("X01-36070011", used.extracted_oems)
        self.assertTrue(used.is_complete_assembly)
        self.assertEqual(used.detected_condition, "used")

        aftermarket = OemTextParser.parse("Фара Chery 602001319AA аналог новая")
        self.assertIn("602001319AA", aftermarket.extracted_oems)
        self.assertEqual(aftermarket.detected_condition, "aftermarket")


class TestDatabasePortfolioAndServer(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.db_path = Path(self._tmp.name) / "test.db"
        self.db = Database(self.db_path)
        seed_database(self.db)

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def test_ranking_and_300k_portfolio_allocation(self) -> None:
        cfg = EconomicsConfig(total_budget_rub=300_000.0)
        pairs = self.db.get_matched_market_pairs()
        opps = rank_opportunities(pairs, cfg)
        self.assertGreaterEqual(len(opps), 15)

        # Compact high-deficit sensors should outrank bulky bumpers and oil filters
        top_oems = {o.part.oem_number for o in opps[:5]}
        self.assertNotIn("8888641122", top_oems)  # bulky bumper
        self.assertNotIn("1017100XEB02", top_oems)  # saturated oil filter

        plan = build_portfolio_plan(opps, total_budget_rub=300_000.0)
        self.assertGreater(plan.total_units, 5)
        self.assertLessEqual(plan.allocated_rub, plan.purchasing_cap_rub)
        self.assertGreater(plan.expected_net_profit_rub, 100_000.0)
        self.assertGreater(plan.blended_roi_pct, 50.0)

    def test_csv_import_overrides_demo_seed(self) -> None:
        sample_csv = Path("data") / "sample_import_template.csv"
        res = import_market_csv(self.db, sample_csv)
        self.assertEqual(res["rows"], 1)

        verified_pairs = self.db.get_matched_market_pairs(verified_only=True)
        self.assertEqual(len(verified_pairs), 1)
        _, part, ru, cn = verified_pairs[0]
        self.assertEqual(part.oem_number, "8891807780")
        self.assertEqual(ru.data_quality, "manual_verified")
        self.assertEqual(cn.data_quality, "manual_verified")

    def test_http_api_endpoints(self) -> None:
        server = ThreadingHTTPServer(("127.0.0.1", 0), create_handler(self.db))
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with urlopen(f"http://127.0.0.1:{port}/api/analyze?budget=300000") as resp:
                self.assertEqual(resp.status, 200)
                payload = json.loads(resp.read().decode("utf-8"))
                self.assertIn("opportunities", payload)
                self.assertIn("portfolio", payload)
                self.assertGreater(len(payload["opportunities"]), 10)

            req = Request(
                f"http://127.0.0.1:{port}/api/quotes",
                data=json.dumps(
                    {
                        "brand": "BYD",
                        "model": "Song Plus",
                        "cn_name": "比亚迪宋PLUS",
                        "oem_number": "1345678901",
                        "name_ru": "Камера 360 задняя",
                        "name_cn": "比亚迪宋PLUS 后摄像头 原厂",
                        "category": "sensors",
                        "ru_median_price_rub": 15500,
                        "cn_unit_price_cny": 340,
                        "weight_kg": 0.25,
                    }
                ).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urlopen(req) as resp:
                self.assertEqual(resp.status, 201)

            with urlopen(f"http://127.0.0.1:{port}/api/analyze?verified_only=1") as resp:
                payload = json.loads(resp.read().decode("utf-8"))
                self.assertEqual(len(payload["opportunities"]), 1)
                self.assertEqual(payload["opportunities"][0]["part"]["oem_number"], "1345678901")
        finally:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    unittest.main()
