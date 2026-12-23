import { execSync } from 'node:child_process';
import { buildTestEnv, repoRoot } from './test-env';

export default async function globalSetup(): Promise<void> {
  const env = { ...process.env, ...buildTestEnv() };
  execSync('pnpm --filter @queueless/database migrate:deploy', {
    cwd: repoRoot,
    env,
    stdio: 'pipe',
  });
}
