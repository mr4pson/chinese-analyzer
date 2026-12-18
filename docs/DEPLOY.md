# Деплой Chinese Auto Parts Analyzer на Ubuntu VPS (2 GB RAM / 20 GB SSD)

Пошаговая инструкция развёртывания на компактном сервере:
- **ОС:** Ubuntu 24.04 LTS
- **CPU:** 1 vCPU (даже с 10% гарантированной доли)
- **RAM:** 2 GB (+ 2 GB swap-файл для сборки Angular)
- **Диск:** 20 GB SSD (минимум 8–10 GB свободно)

В продакшене вся система (`PostgreSQL 16` + скомпилированный `NestJS API` + `Nginx` с готовым `Angular`-бандлом) потребляет **~550–700 МБ ОЗУ**, а порт PostgreSQL (`5432`) скрыт внутри Docker-сети и не торчит наружу.

---

## Шаг 1. Подготовка сервера: Swap 2 GB + лимит логов

> **Обязательно на сервере с 2 GB RAM:** без swap-файла сборка Angular (`ng build`) может упереться в лимит памяти.

```bash
# 1. Создаём 2 GB swap-файл
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

# Проверяем swap
free -h

# 2. Ограничиваем размер системных логов journald до 100 MB (бережём 20 GB SSD)
sudo mkdir -p /etc/systemd/journald.conf.d
printf "[Journal]\nSystemMaxUse=100M\n" | sudo tee /etc/systemd/journald.conf.d/limit.conf
sudo systemctl restart systemd-journald
```

---

## Шаг 2. Установка Docker и Docker Compose

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
newgrp docker

# Проверка
docker --version
docker compose version
```

---

## Шаг 3. Загрузка проекта и настройка `.env`

Клонируйте репозиторий (или скопируйте папку проекта через `scp`/`rsync` на сервер):

```bash
mkdir -p ~/apps && cd ~/apps
git clone <URL_ВАШЕГО_РЕПОЗИТОРИЯ> chinese-analyzer
cd chinese-analyzer
```

> Если приватного Git-репозитория ещё нет, можно залить проект напрямую с Windows PowerShell (без `node_modules` и `.git`):
> ```powershell
> tar --exclude=node_modules --exclude=dist --exclude=.git --exclude=.env --exclude=apps/web/.angular -czf analyzer.tar.gz .
> scp analyzer.tar.gz root@<IP_СЕРВЕРА>:~/
> # На сервере:
> mkdir -p ~/apps/chinese-analyzer && tar -xzf ~/analyzer.tar.gz -C ~/apps/chinese-analyzer && rm ~/analyzer.tar.gz
> ```

Создайте файл `.env` в корне `~/apps/chinese-analyzer`:

```bash
cat <<'EOF' > .env
POSTGRES_USER=analyzer
POSTGRES_PASSWORD=СЮДА_СЛОЖНЫЙ_ПАРОЛЬ_БД
POSTGRES_DB=chinese_analyzer

# Ключ доступа к интерфейсу, API и экспорту (защищает базу и лимит TMAPI!)
# Придумайте свой секрет, например: openssl rand -hex 16
APP_ACCESS_KEY=СЮДА_ВАШ_СЕКРЕТНЫЙ_КЛЮЧ

# Разрешённые origin (для доступа по IP и Chrome-расширения оставьте * или укажите http://<IP>)
CORS_ORIGIN=*

# Порт веб-интерфейса (по умолчанию 80)
WEB_PORT=80

# Live API 1688 (TMAPI)
TMAPI_BASE_URL=https://api.tmapi.top
TMAPI_API_TOKEN=СЮДА_ВАШ_ТОКЕН_TMAPI
EOF

chmod 600 .env
```

---

## Шаг 4. Сборка и запуск

```bash
docker compose -f docker-compose.prod.yml up -d --build
```

> **Время первой сборки:** на 1 vCPU (10% гарантированной доли) первая сборка Angular + NestJS занимает **4–8 минут** — это нормально, не прерывайте команду. Повторные запуски и работа приложения в фоне практически не нагружают CPU.

Проверка состояния контейнеров:

```bash
docker compose -f docker-compose.prod.yml ps
docker stats --no-stream
```

Откройте в браузере `http://<IP_СЕРВЕРА>`. При первом входе система попросит ввести ваш `APP_ACCESS_KEY` (он сохранится в `localStorage` браузера).

---

## Шаг 5. Перенос уже собранных данных с локального ПК (опционально)

Если вы уже собрали реальные OEM-позиции и цены 1688 в локальном Docker PostgreSQL на Windows и хотите перенести их на сервер:

1. **На локальном ПК (Windows PowerShell):**
   ```powershell
   docker exec chinese_analyzer_db pg_dump -U analyzer --clean --if-exists chinese_analyzer > backup_analyzer.sql
   scp backup_analyzer.sql root@<IP_СЕРВЕРА>:~/
   ```

2. **На Ubuntu-сервере:**
   ```bash
   docker exec -i chinese_analyzer_db psql -U analyzer -d chinese_analyzer < ~/backup_analyzer.sql
   rm ~/backup_analyzer.sql
   ```

Обновите страницу `http://<IP_СЕРВЕРА>` — все ваши позиции, замеры РФ/1688, партии и склад появятся на сервере.

---

## Шаг 6. Подключение Chrome-расширения `Chinese Analyzer Clipper`

1. Откройте `chrome://extensions` и нажмите кнопку обновления **↻** у расширения **Chinese Analyzer Clipper** (чтобы подхватить версию `0.3.0`).
2. Откройте любую выдачу Авито / ZZAP и нажмите на иконку расширения.
3. В правом верхнем углу окна нажмите **«Сервер»**.
4. Введите:
   - **URL сервера:** `http://<IP_СЕРВЕРА>` (без слэша на конце, порт 80 указывать не нужно).
   - **Ключ доступа:** ваш `APP_ACCESS_KEY` из `.env`.
5. Нажмите **«Сохранить»**. Расширение начнёт отправлять OEM-снимки и запускать Discovery сразу на ваш удалённый сервер.

---

## Шаг 7. Обслуживание, бэкапы и очистка диска

```bash
# Посмотреть логи API
docker compose -f docker-compose.prod.yml logs -f --tail=100 api

# Обновить проект после git pull
git pull
docker compose -f docker-compose.prod.yml up -d --build
docker image prune -f

# Сделать резервную копию базы данных
docker exec chinese_analyzer_db pg_dump -U analyzer chinese_analyzer | gzip > ~/backup_$(date +%F).sql.gz

# Проверить свободное место на диске (20 GB SSD)
df -h /
docker system df
```

### Подключение домена и HTTPS (когда появится домен)

Если позже привяжете домен (например `parts.example.ru`), поменяйте `WEB_PORT=8080` в `.env` и поставьте перед ним **Caddy** (`apt install caddy`) с конфигом из 3 строк:

```caddyfile
parts.example.ru {
    reverse_proxy 127.0.0.1:8080
}
```

Caddy автоматически выпустит и будет продлевать SSL-сертификат Let's Encrypt.
