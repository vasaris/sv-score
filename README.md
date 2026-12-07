# sv-score

Агрегатор итоговых списков года: фильмы и сериалы по версии изданий и критиков, сведённые
в Streamingverse Score. Проект канала [@streamingverse](https://t.me/streamingverse).

- Методика: [docs/methodology.md](docs/methodology.md)
- Движок подсчёта: `src/scoring/`
- Схема базы: `migrations/`

## Тесты

```
npm test
```

## Миграции

```
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/0001_init.sql
```
