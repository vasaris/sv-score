# sv-score

Агрегатор итоговых списков года: фильмы и сериалы по версии изданий и критиков, сведённые
в Streamingverse Score. Проект канала [@streamingverse](https://t.me/streamingverse).

- Методика: [docs/methodology.md](docs/methodology.md)
- Движок подсчёта: `src/scoring/`
- Схема базы: `migrations/`

## Запуск

Нужны Node 22+ и Postgres. Переменные окружения:

| переменная | обязательна | смысл |
|---|---|---|
| `DATABASE_URL` | да | строка подключения `postgres://…` |
| `PORT` | нет (8080) | порт HTTP |
| `ANTHROPIC_API_KEY` | нет | ключ модели для разбора списков; без него импорт выключен |
| `EXTRACT_MODEL` | нет (`claude-sonnet-5-5`) | модель разбора |
| `TMDB_TOKEN` | нет | API Read Access Token TMDB; без него тайтлы сопоставляются вручную |

```
npm ci
npm start        # применяет миграции и поднимает сервер
```

`GET /health` отвечает 200 `{"ok":true,"migrations":N}` при живой базе и 503 при отказе.

## Пробный импорт

Разобрать список по адресу и посмотреть результат, ничего не записывая в базу:

```
node scripts/import-url.js <адрес> [файл с текстом материала]
```

Ключ берётся из переменной окружения `ANTHROPIC_API_KEY`. Если задан `TMDB_TOKEN`, каждая позиция
ещё и сопоставляется с произведением в TMDB.

## Тесты

```
npm test
```

## Миграции

Файлы `migrations/NNNN_имя.sql` применяются по порядку, каждый один раз (`npm run migrate`;
то же делает `npm start`). Учёт — в таблице `schema_migrations`.
