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

```
npm ci
npm start        # применяет миграции и поднимает сервер
```

`GET /health` отвечает 200 `{"ok":true,"migrations":N}` при живой базе и 503 при отказе.

## Тесты

```
npm test
```

## Миграции

Файлы `migrations/NNNN_имя.sql` применяются по порядку, каждый один раз (`npm run migrate`;
то же делает `npm start`). Учёт — в таблице `schema_migrations`.
