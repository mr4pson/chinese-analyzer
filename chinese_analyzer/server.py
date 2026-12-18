"""Lightweight local HTTP server and JSON API for the interactive dashboard."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from chinese_analyzer.collectors.base import OemTextParser
from chinese_analyzer.db import DEFAULT_DB_PATH, Database
from chinese_analyzer.models import CnQuote, EconomicsConfig, Part, RuSnapshot, Vehicle
from chinese_analyzer.portfolio import build_portfolio_plan
from chinese_analyzer.scoring import rank_opportunities

WEB_DIR = Path(__file__).parent / "web"


def _qp_float(qs: dict[str, list[str]], key: str, default: float) -> float:
    raw = qs.get(key, [None])[0]
    if raw is None or raw == "":
        return default
    try:
        return float(raw)
    except ValueError:
        return default


def _qp_str(qs: dict[str, list[str]], key: str, default: str | None = None) -> str | None:
    raw = qs.get(key, [None])[0]
    if raw is None or raw.strip() == "":
        return default
    return raw.strip()


def create_handler(db: Database):
    class AnalyzerRequestHandler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args) -> None:  # noqa: A002
            return  # Keep console clean

        def _send_json(self, payload: dict, status: int = HTTPStatus.OK) -> None:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _send_html(self, html_path: Path) -> None:
            if not html_path.exists():
                self.send_error(HTTPStatus.NOT_FOUND, "Dashboard HTML not found")
                return
            body = html_path.read_bytes()
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self) -> None:  # noqa: N802
            parsed = urlparse(self.path)
            if parsed.path in ("/", "/index.html"):
                self._send_html(WEB_DIR / "index.html")
                return

            if parsed.path == "/api/health":
                self._send_json({"status": "ok", "stats": db.stats()})
                return

            if parsed.path == "/api/analyze":
                qs = parse_qs(parsed.query)
                mode = _qp_str(qs, "logistics_mode", "cargo_auto")
                if mode not in ("cargo_auto", "cargo_avia", "white"):
                    mode = "cargo_auto"
                channel = _qp_str(qs, "sales_channel", "avito_b2c")
                if channel not in ("avito_b2c", "sto_b2b"):
                    channel = "avito_b2c"

                config = EconomicsConfig(
                    cny_rub_rate=_qp_float(qs, "cny_rate", 13.8),
                    usd_rub_rate=_qp_float(qs, "usd_rate", 98.0),
                    logistics_mode=mode,  # type: ignore[arg-type]
                    cargo_rate_usd_per_kg=_qp_float(qs, "cargo_rate", 4.6),
                    avia_rate_usd_per_kg=_qp_float(qs, "avia_rate", 11.5),
                    buyer_fee_pct=_qp_float(qs, "buyer_fee_pct", 5.0),
                    sales_channel=channel,  # type: ignore[arg-type]
                    avito_ad_pct=_qp_float(qs, "avito_ad_pct", 6.0),
                    sto_discount_pct=_qp_float(qs, "sto_discount_pct", 12.0),
                    tax_pct=_qp_float(qs, "tax_pct", 6.0),
                    defect_buffer_pct=_qp_float(qs, "defect_buffer_pct", 5.0),
                    total_budget_rub=_qp_float(qs, "budget", 300_000.0),
                )
                brand = _qp_str(qs, "brand")
                category = _qp_str(qs, "category")
                verified_only = _qp_str(qs, "verified_only", "0") in ("1", "true", "yes")

                pairs = db.get_matched_market_pairs(
                    brand=brand,
                    category=category,
                    verified_only=verified_only,
                )
                opportunities = rank_opportunities(pairs, config)
                portfolio = build_portfolio_plan(
                    opportunities, total_budget_rub=config.total_budget_rub
                )
                vehicles = [
                    {"brand": v.brand, "model": v.model, "cn_name": v.cn_name}
                    for v in db.list_vehicles()
                ]
                self._send_json(
                    {
                        "stats": db.stats(),
                        "config": config.to_dict(),
                        "vehicles": vehicles,
                        "opportunities": [o.to_dict() for o in opportunities],
                        "portfolio": portfolio.to_dict(),
                    }
                )
                return

            self.send_error(HTTPStatus.NOT_FOUND, "Not found")

        def do_POST(self) -> None:  # noqa: N802
            parsed = urlparse(self.path)
            content_length = int(self.headers.get("Content-Length", "0"))
            raw_body = self.rfile.read(content_length) if content_length > 0 else b"{}"
            try:
                data = json.loads(raw_body.decode("utf-8"))
            except json.JSONDecodeError:
                self._send_json({"error": "Invalid JSON body"}, HTTPStatus.BAD_REQUEST)
                return

            if parsed.path == "/api/parse-title":
                title = str(data.get("title", ""))
                desc = str(data.get("description", ""))
                res = OemTextParser.parse(title, desc)
                self._send_json(
                    {
                        "extracted_oems": res.extracted_oems,
                        "detected_condition": res.detected_condition,
                        "is_complete_assembly": res.is_complete_assembly,
                        "trap_reason": res.trap_reason,
                    }
                )
                return

            if parsed.path == "/api/quotes":
                try:
                    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
                    vid = db.upsert_vehicle(
                        Vehicle(
                            id=None,
                            brand=str(data["brand"]).strip(),
                            model=str(data["model"]).strip(),
                            cn_name=str(data.get("cn_name") or data["model"]).strip(),
                            segment=data.get("segment", "premium"),
                            fleet_size_rf=int(data.get("fleet_size_rf", 20000)),
                            avg_age_years=float(data.get("avg_age_years", 2.0)),
                        )
                    )
                    part_id = db.upsert_part(
                        Part(
                            id=None,
                            vehicle_id=vid,
                            oem_number=str(data["oem_number"]).strip().upper(),
                            name_ru=str(data["name_ru"]).strip(),
                            name_cn=str(data.get("name_cn", "")).strip(),
                            category=data.get("category", "sensors"),
                            weight_kg=float(data.get("weight_kg", 0.8)),
                            length_cm=float(data.get("length_cm", 20.0)),
                            width_cm=float(data.get("width_cm", 15.0)),
                            height_cm=float(data.get("height_cm", 10.0)),
                            is_fragile=bool(data.get("is_fragile", False)),
                            b2b_sto_demand=data.get("b2b_sto_demand", "high"),
                            notes=str(data.get("notes", "")).strip(),
                        )
                    )
                    condition = data.get("condition", "oem_new")
                    ru_median = float(data["ru_median_price_rub"])
                    db.add_ru_snapshot(
                        RuSnapshot(
                            id=None,
                            part_id=part_id,
                            source=str(data.get("ru_source", "avito")),
                            condition=condition,
                            captured_at=now_iso,
                            median_price_rub=ru_median,
                            min_price_rub=float(data.get("ru_min_price_rub", ru_median * 0.9)),
                            listings_in_stock=int(data.get("listings_in_stock", 2)),
                            listings_on_order=int(data.get("listings_on_order", 6)),
                            avg_views_per_day=float(data.get("avg_views_per_day", 18.0)),
                            avg_days_to_sell=float(data.get("avg_days_to_sell", 14.0)),
                            wordstat_monthly=int(data.get("wordstat_monthly", 350)),
                            data_quality="manual_verified",
                        )
                    )
                    db.add_cn_quote(
                        CnQuote(
                            id=None,
                            part_id=part_id,
                            source=str(data.get("cn_source", "1688")),
                            condition=condition,
                            captured_at=now_iso,
                            unit_price_cny=float(data["cn_unit_price_cny"]),
                            domestic_shipping_cny=float(data.get("cn_domestic_shipping_cny", 15.0)),
                            moq=int(data.get("moq", 1)),
                            seller_rating=float(data.get("seller_rating", 4.9)),
                            is_complete_assembly=True,
                            url=str(data.get("cn_url", "")).strip(),
                            data_quality="manual_verified",
                        )
                    )
                    self._send_json({"status": "created", "part_id": part_id}, HTTPStatus.CREATED)
                except (KeyError, ValueError, TypeError) as exc:
                    self._send_json({"error": f"Invalid payload: {exc}"}, HTTPStatus.BAD_REQUEST)
                return

            self.send_error(HTTPStatus.NOT_FOUND, "Not found")

    return AnalyzerRequestHandler


def run_server(
    db_path: str | Path = DEFAULT_DB_PATH,
    host: str = "127.0.0.1",
    port: int = 8080,
) -> None:
    db = Database(db_path)
    db.init_schema()
    server = ThreadingHTTPServer((host, port), create_handler(db))
    print(f"Chinese Auto Parts Analyzer dashboard running at http://{host}:{port}")
    print("Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
