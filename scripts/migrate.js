import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadConfig } from '../src/config.js';
import { connect } from '../src/db.js';
import { migrate } from '../src/migrations.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

let sql;
try {
  const config = loadConfig(process.env);
  sql = connect(config.databaseUrl, { max: 1 });
  const applied = await migrate(sql, join(root, 'migrations'));
  console.log(applied.length > 0 ? `migrate: applied ${applied.join(', ')}` : 'migrate: up to date');
} catch (err) {
  // Сообщение драйвера может нести строку подключения — печатается только имя и код ошибки.
  console.error(`migrate: failed (${err?.name ?? 'Error'}${err?.code ? ` ${err.code}` : ''}): ${err?.name === 'ConfigError' || err?.name === 'PostgresError' ? err.message : 'see database logs'}`);
  process.exitCode = 1;
} finally {
  await sql?.end({ timeout: 5 });
}
