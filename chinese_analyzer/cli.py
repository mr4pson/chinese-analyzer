"""Command-line interface for Chinese Auto Parts Analyzer."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from chinese_analyzer.collectors.base import OemTextParser
from chinese_analyzer.collectors.csv_importer import import_market_csv
from chinese_analyzer.db import DEFAULT_DB_PATH, Database
from chinese_analyzer.models import EconomicsConfig
from chinese_analyzer.portfolio import build_portfolio_plan
from chinese_analyzer.scoring import rank_opportunities
from chinese_analyzer.seed_data import seed_database


def _fmt_rub(val: float) -> str:
    return f"{val:,.0f} ₽".replace(",", " ")


def _print_analysis_table(opportunities, portfolio, config: EconomicsConfig) -> None:
    try:
        from rich.console import Console
        from rich.table import Table

        console = Console()
        console.print(
            f"\n[bold cyan]Chinese Auto Parts Analyzer[/bold cyan] | "
            f"Режим: [bold]{config.logistics_mode}[/bold] | "
            f"Канал: [bold]{config.sales_channel}[/bold] | "
            f"Курс CNY: [bold]{config.cny_rub_rate:.2f} ₽[/bold] | "
            f"Бюджет: [bold]{_fmt_rub(config.total_budget_rub)}[/bold]\n"
        )

        table = Table(title="Топ позиций по Opportunity Score (РФ vs Китай)")
        table.add_column("#", justify="right")
        table.add_column("Авто / OEM")
        table.add_column("Запчасть")
        table.add_column("Вес расч.", justify="right")
        table.add_column("Себест. МСК", justify="right")
        table.add_column("Продажа РФ", justify="right")
        table.add_column("Прибыль", justify="right")
        table.add_column("ROI", justify="right")
        table.add_column("Ликв.", justify="right")
        table.add_column("Score", justify="right")
        table.add_column("Статус")

        for idx, opp in enumerate(opportunities, start=1):
            e = opp.economics
            q_tag = "VERIFIED" if opp.ru_snapshot.data_quality != "demo_seed" else "DEMO"
            roi_style = "green" if e.roi_pct >= 50 else ("yellow" if e.roi_pct >= 25 else "red")
            table.add_row(
                str(idx),
                f"{opp.vehicle.brand} {opp.vehicle.model}\n[dim]{opp.part.oem_number}[/dim]",
                f"{opp.part.name_ru[:40]}",
                f"{e.chargeable_weight_kg:.1f} кг",
                _fmt_rub(e.landed_cost_rub),
                _fmt_rub(e.expected_sell_price_rub),
                f"[{roi_style}]{_fmt_rub(e.net_profit_rub)}[/{roi_style}]",
                f"[{roi_style}]{e.roi_pct:.0f}%[/{roi_style}]",
                f"{opp.liquidity.liquidity_score:.0f}",
                f"[bold]{opp.opportunity_score:.1f}[/bold]",
                q_tag,
            )

        console.print(table)

        p_table = Table(
            title=(
                f"\nРекомендуемая первая закупка на бюджет {_fmt_rub(portfolio.total_budget_rub)} "
                f"(Закупка+логистика: {_fmt_rub(portfolio.allocated_rub)} / "
                f"Реклама: {_fmt_rub(portfolio.marketing_reserve_rub)} / "
                f"Резерв: {_fmt_rub(portfolio.safety_reserve_rub)})"
            )
        )
        p_table.add_column("Авто")
        p_table.add_column("OEM")
        p_table.add_column("Деталь")
        p_table.add_column("Кол-во", justify="right")
        p_table.add_column("Вложения", justify="right")
        p_table.add_column("Ожид. прибыль", justify="right")
        p_table.add_column("ROI", justify="right")
        p_table.add_column("Вес", justify="right")

        for item in portfolio.items:
            p_table.add_row(
                item.vehicle_label,
                item.oem_number,
                item.part_name_ru[:38],
                str(item.qty),
                _fmt_rub(item.total_landed_cost_rub),
                f"[green]{_fmt_rub(item.expected_net_profit_rub)}[/green]",
                f"{item.roi_pct:.0f}%",
                f"{item.total_weight_kg:.1f} кг",
            )

        console.print(p_table)
        console.print(
            f"\n[bold]Итого по партии:[/bold] {portfolio.total_units} шт. ({portfolio.total_weight_kg:.1f} кг) | "
            f"Закупка+доставка: [bold]{_fmt_rub(portfolio.allocated_rub)}[/bold] | "
            f"Ожид. выручка: [bold]{_fmt_rub(portfolio.expected_revenue_rub)}[/bold] | "
            f"Ожид. чистая прибыль: [bold green]{_fmt_rub(portfolio.expected_net_profit_rub)}[/bold green] "
            f"(Blended ROI: [bold green]{portfolio.blended_roi_pct:.1f}%[/bold green])\n"
        )
    except ImportError:
        print(f"\n=== Analysis ({config.logistics_mode}, {config.sales_channel}) ===")
        for idx, opp in enumerate(opportunities, start=1):
            e = opp.economics
            print(
                f"{idx:2d}. {opp.vehicle.brand} {opp.vehicle.model} [{opp.part.oem_number}] "
                f"{opp.part.name_ru[:35]:35s} | Landed: {e.landed_cost_rub:8.0f} | "
                f"Sell: {e.expected_sell_price_rub:8.0f} | Profit: {e.net_profit_rub:8.0f} | "
                f"ROI: {e.roi_pct:5.1f}% | Score: {opp.opportunity_score:4.1f}"
            )
        print(
            f"\nPortfolio ({portfolio.total_units} units, {portfolio.total_weight_kg:.1f} kg): "
            f"Allocated {portfolio.allocated_rub:.0f} RUB -> Expected Profit {portfolio.expected_net_profit_rub:.0f} RUB "
            f"({portfolio.blended_roi_pct:.1f}% ROI)"
        )


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="chinese-analyzer",
        description="Анализатор автозапчастей для китайских авто (Авито/ZZAP <-> 1688/Taobao/Xianyu)",
    )
    parser.add_argument(
        "--db",
        default=str(DEFAULT_DB_PATH),
        help=f"Путь к файлу SQLite (по умолчанию: {DEFAULT_DB_PATH})",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("init-db", help="Инициализировать схему SQLite")

    p_seed = sub.add_parser("seed", help="Загрузить стартовый каталог китайских авто и OEM-бенчмарки")
    p_seed.add_argument("--keep-existing-demo", action="store_true", help="Не очищать старые demo-записи")

    p_analyze = sub.add_parser("analyze", help="Рассчитать ликвидность, юнит-экономику и портфель закупки")
    p_analyze.add_argument("--budget", type=float, default=300_000.0, help="Стартовый бюджет в рублях")
    p_analyze.add_argument("--cny-rate", type=float, default=13.8, help="Курс юаня к рублю")
    p_analyze.add_argument("--usd-rate", type=float, default=98.0, help="Курс доллара к рублю")
    p_analyze.add_argument(
        "--mode",
        choices=("cargo_auto", "cargo_avia", "white"),
        default="cargo_auto",
        help="Режим доставки",
    )
    p_analyze.add_argument(
        "--channel",
        choices=("avito_b2c", "sto_b2b"),
        default="avito_b2c",
        help="Канал продаж (Авито физлица или СТО B2B)",
    )
    p_analyze.add_argument("--tax-pct", type=float, default=6.0, help="Налог % (например, 6 для УСН Доходы)")
    p_analyze.add_argument("--brand", default=None, help="Фильтр по марке авто")
    p_analyze.add_argument("--category", default=None, help="Фильтр по категории запчасти")
    p_analyze.add_argument("--verified-only", action="store_true", help="Только вручную подтверждённые/live данные")

    p_import = sub.add_parser("import-csv", help="Импортировать реальные замеры цен из CSV")
    p_import.add_argument("csv_path", help="Путь к CSV-файлу")

    p_parse = sub.add_parser("parse-title", help="Проверить извлечение OEM и фильтры ловушек на заголовке")
    p_parse.add_argument("title", help="Заголовок объявления с Авито, 1688 или Taobao")

    p_serve = sub.add_parser("serve", help="Запустить интерактивный веб-дашборд")
    p_serve.add_argument("--host", default="127.0.0.1", help="Хост сервера")
    p_serve.add_argument("--port", type=int, default=8080, help="Порт сервера")

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    db = Database(Path(args.db))

    if args.command == "init-db":
        db.init_schema()
        print(f"Database initialized at {db.db_path}")
        return 0

    if args.command == "seed":
        res = seed_database(db, reset_demo=not args.keep_existing_demo)
        print(f"Seeded {res['vehicles']} vehicles and {res['parts']} OEM demo entries into {db.db_path}")
        return 0

    if args.command == "import-csv":
        db.init_schema()
        res = import_market_csv(db, args.csv_path)
        print(
            f"Imported {res['rows']} rows "
            f"(RU snapshots: {res['ru_added']}, CN quotes: {res['cn_added']}) into {db.db_path}"
        )
        return 0

    if args.command == "parse-title":
        parsed = OemTextParser.parse(args.title)
        print(f"OEMs: {parsed.extracted_oems}")
        print(f"Condition: {parsed.detected_condition}")
        print(f"Complete assembly: {parsed.is_complete_assembly} ({parsed.trap_reason or 'OK'})")
        return 0

    if args.command == "analyze":
        db.init_schema()
        config = EconomicsConfig(
            cny_rub_rate=args.cny_rate,
            usd_rub_rate=args.usd_rate,
            logistics_mode=args.mode,
            sales_channel=args.channel,
            tax_pct=args.tax_pct,
            total_budget_rub=args.budget,
        )
        pairs = db.get_matched_market_pairs(
            brand=args.brand,
            category=args.category,
            verified_only=args.verified_only,
        )
        if not pairs:
            print("Нет данных для анализа. Запустите `python -m chinese_analyzer seed` или `import-csv`.")
            return 1
        opportunities = rank_opportunities(pairs, config)
        portfolio = build_portfolio_plan(opportunities, total_budget_rub=args.budget)
        _print_analysis_table(opportunities, portfolio, config)
        return 0

    if args.command == "serve":
        from chinese_analyzer.server import run_server

        db.init_schema()
        if db.stats()["parts"] == 0:
            seed_database(db)
        run_server(db_path=db.db_path, host=args.host, port=args.port)
        return 0

    return 0


if __name__ == "__main__":
    sys.exit(main())
