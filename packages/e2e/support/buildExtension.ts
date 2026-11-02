import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * 扩展 E2E 全局准备：先构建 `@plugin/shared`，再构建扩展产物。
 *
 * 断言对象是真实打包产物（manifest、background、tabs 入口），复用旧构建会掩盖
 * Plasmo 打包 / 路径别名问题。本地调试可用 `E2E_EXTENSION_SKIP_BUILD=1` 复用现有产物。
 */
export default function buildExtension(): void {
  if (process.env.E2E_EXTENSION_SKIP_BUILD === '1') {
    return;
  }
  const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
  execSync('pnpm build:shared && pnpm --filter web3-wallet build', {
    cwd: repoRoot,
    stdio: 'inherit',
    env: { ...process.env, PLASMO_TELEMETRY_DISABLED: '1' }
  });
}
