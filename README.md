# Chinese Auto Parts Analyzer (`chinese-analyzer`)

Аналитическая система поиска высоколиквидных и высокомаржинальных автозапчастей для китайских автомобилей (Geely, Lixiang, Zeekr, Haval, Chery, Changan, Tank, Voyah, BYD и др.) на стыке российского рынка (**Авито, ZZAP**) и китайского рынка (**1688, Taobao, Xianyu**).

Спроектирована с учётом старта собственного бизнеса с бюджетом **300 000 ₽** и параллельных продаж **физлицам (Авито)** и **СТО/автосервисам (через ИП)**.

## Документация

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — архитектура системы, схема БД, формулы юнит-экономики и индекса ликвидности.
- [docs/CHINA_TO_MOSCOW_GUIDE.md](docs/CHINA_TO_MOSCOW_GUIDE.md) — пошаговая схема закупки в Китае и доставки в Москву (с диаграммами, расчётом бюджета 300 000 ₽ и ролью ИП/Авито).
- [docs/WORKLOG.md](docs/WORKLOG.md) — хронологический журнал разработки и принятых решений.

## Быстрый старт

Требуется Python 3.11+ (внешние зависимости для ядра не требуются — всё работает на стандартной библиотеке Python + SQLite).

```bash
# 1. Инициализировать БД и загрузить стартовый каталог китайских авто и OEM-позиций
python -m chinese_analyzer init-db
python -m chinese_analyzer seed

# 2. Запустить расчёт ликвидности, маржи и подбор закупки на 300 000 ₽
python -m chinese_analyzer analyze --budget 300000

# 3. Импортировать собственные замеры цен из CSV
python -m chinese_analyzer import-csv data/sample_import_template.csv

# 4. Запустить локальный интерактивный веб-дашборд
python -m chinese_analyzer serve --port 8080
```

## Тесты

```bash
python -m unittest discover -s tests -v
```
