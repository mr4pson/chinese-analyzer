# Chinese Auto Parts Analyzer (`chinese-analyzer`)

Аналитическая платформа поиска высоколиквидных и высокомаржинальных автозапчастей для китайских автомобилей (Geely, Lixiang, Zeekr, Haval, Chery, Changan, Tank, Voyah, BYD и др.) на стыке российского рынка (**Авито, ZZAP**) и китайского рынка (**1688, Taobao, Xianyu**).

Спроектирована с учётом старта собственного бизнеса с бюджетом **300 000 ₽** и параллельных продаж **физлицам (Авито)** и **СТО/автосервисам (через ИП)**.

## Технологический стек

- **Backend**: NestJS 11 + TypeScript 5.7
- **ORM & DB**: Prisma 6 + PostgreSQL 16 (`docker-compose.yml`)
- **Frontend**: Angular 19 (Standalone Components, Signals, HttpClient)
- **Shared Contracts**: `@chinese-analyzer/shared` (единые DTO и типы для API и UI)
- **Tests**: Vitest

## Структура монорепозитория

```text
chinese-analyzer/
├── apps/
│   ├── api/                 # NestJS 11 API + Prisma schema & seed
│   └── web/                 # Angular 19 интерактивный дашборд
├── extensions/
│   └── market-clipper/      # Chrome MV3 расширение (1-клик сбор с Авито/ZZAP/1688/Taobao)
├── packages/
│   └── shared/              # Общие TypeScript DTO и константы
├── docs/
│   ├── ARCHITECTURE.md      # Архитектура, схема PostgreSQL, формулы
│   ├── CHINA_TO_MOSCOW_GUIDE.md  # Пошаговая схема закупки и логистики
│   └── WORKLOG.md           # Хронологический журнал разработки
├── data/
│   └── sample_import_template.csv
└── docker-compose.yml       # PostgreSQL 16
```

## Быстрый старт

Требуется Node.js 20+ и Docker (для PostgreSQL 16).

```bash
# 1. Установка зависимостей и настройка .env
npm install
cp .env.example .env
cp .env.example apps/api/.env

# 2. Запуск PostgreSQL 16 в Docker
npm run db:up

# 3. Генерация Prisma Client, применение схемы и загрузка стартового каталога
npm run db:generate
npm run db:push
npm run db:seed

# 4. Запуск NestJS API (порт 3000) и Angular UI (порт 4200) в двух терминалах
npm run dev:api
npm run dev:web
```

Откройте `http://localhost:4200` в браузере (запросы `/api/*` автоматически проксируются на NestJS `http://localhost:3000`).

## Сборка и тесты

```bash
npm run build      # Сборка shared + NestJS API + Angular production bundle
npm run test:api   # Запуск юнит-тестов Vitest
```
