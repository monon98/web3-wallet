# 四端区块链 Monorepo

架构、信任边界与接口契约以 [docs/engineering/TECHNICAL-SOLUTION.md](docs/engineering/TECHNICAL-SOLUTION.md) 为准；文档分层索引见 [docs/README.md](docs/README.md)。

## 布局

| 路径                                       | 说明                                                                |
| ------------------------------------------ | ------------------------------------------------------------------- |
| [apps/extension/](apps/extension/)         | 浏览器扩展（Plasmo MV3），pnpm 包名 `web3-wallet`                   |
| [packages/shared/](packages/shared/)       | Bridge / HTTP 的 Zod 与 TS 类型                                     |
| [packages/contracts/](packages/contracts/) | Foundry 合约（`forge build` / `forge test`）                        |
| [apps/web/](apps/web/)                     | Web（Next.js App Router、viem、TanStack Query），包名 `@plugin/web` |
| [apps/server/](apps/server/)               | 服务端（Fastify），包名 `@plugin/server`                            |

## 要求

- Node.js 20+（**服务端** `apps/server` 的 `engines` 建议 22+，与 CI 一致）
- [pnpm](https://pnpm.io/) 9（根目录 `packageManager` 为唯一版本来源；CI workflow 不再单独指定 `version`）
- 合约开发需安装 [Foundry](https://book.getfoundry.sh/)

## 常用命令

```bash
pnpm install
pnpm build
pnpm typecheck
pnpm lint
pnpm dev:extension
pnpm dev:web
pnpm dev:server
pnpm test:e2e
pnpm test:e2e:extension
```

Web E2E（Playwright）首次运行需安装 Chromium：`pnpm --filter @plugin/e2e exec playwright install chromium`。`pnpm test:e2e` 自动启动 Next dev、真实 Fastify 与本地假上游，不访问真实链或第三方 API；`pnpm test:e2e:extension` 加载真实 MV3 构建产物，覆盖安装引导、公开测试私钥导入、本地 DApp 连接与 `personal_sign` / `eth_signTransaction` 本地签名（扩展仅能在 headed Chromium 加载，Linux CI 需 xvfb）。详见 [BACKLOG](docs/engineering/BACKLOG.md) P4-1 与 [extension.md](docs/engineering/extension.md)「扩展 E2E」。

合约（在已安装 Foundry 的前提下）：

```bash
cd packages/contracts
forge install --no-commit foundry-rs/forge-std@v1.17.0
forge test
```

首次克隆后若 `packages/contracts/lib` 为空，需执行上面的 `forge install` 拉取 `forge-std`。
版本号须与 [packages/contracts/foundry.lock](packages/contracts/foundry.lock) 一致——`forge install` **不带版本号**时会忽略 lock、拉取最新 tag 并改写 lock，导致锁定失效。

> **Windows + WSL**：本机 Foundry 安装在 WSL（Ubuntu）内，Windows 侧无 `forge`；经 WSL 调用请使用登录 shell
> （`bash -lc`）与 WSL 路径。详见 [docs/engineering/wsl-foundry.md](docs/engineering/wsl-foundry.md)。

## 环境变量

参见根目录 [.env.example](.env.example)。
