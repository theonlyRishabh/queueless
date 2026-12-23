import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const repoRoot = resolve(here, '../../..');

function parseEnvFile(path: string): Record<string, string> {
  if (!existsSync(path)) return {};
  const result: Record<string, string> = {};
  for (const rawLine of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf('=');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    let value = line.slice(idx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

function withDatabase(url: string, dbName: string): string {
  return url.replace(/\/(queueless_[a-z_]+)(\?|$)/, `/${dbName}$2`);
}

export function buildTestEnv(): Record<string, string> {
  const fileEnv = parseEnvFile(resolve(repoRoot, '.env'));
  const runtimeUrl = process.env.TEST_DATABASE_URL ?? withDatabase(fileEnv.DATABASE_URL ?? '', 'queueless_test');
  const directUrl = process.env.TEST_DIRECT_URL ?? withDatabase(fileEnv.DIRECT_URL ?? fileEnv.DATABASE_URL ?? '', 'queueless_test');
  return {
    ...fileEnv,
    NODE_ENV: 'test',
    API_PORT: process.env.TEST_API_PORT ?? '4100',
    DATABASE_URL: runtimeUrl,
    DIRECT_URL: directUrl,
    WEB_APP_URL: 'http://localhost:3000',
    NOTIFICATION_LINK_BASE_URL: 'http://localhost:3000',
    DISABLE_THROTTLE: 'true',
    OUTBOX_POLL_INTERVAL_MS: '100',
    PAYMENTS_TEST_MODE: 'true',
    REDIS_URL: '',
    COOKIE_SECURE: 'false',
  };
}

export function applyTestEnv(): void {
  const env = buildTestEnv();
  for (const [key, value] of Object.entries(env)) {
    process.env[key] = value;
  }
}
