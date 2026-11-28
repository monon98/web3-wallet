# 四端区块链项目 — 技术方案（长期文档）

## 0. 文档治理

- **文档性质**：本仓库四端系统的**架构与技术事实来源**（Architecture / Technical Specification）。
- **维护方式**：架构或边界变更时**同步更新本文**；重大变更通过 PR 说明影响面。
- **与代码的对应**：接口类型以 `packages/shared`（或等价路径）为准；本文描述语义与约束。
- **规范副本位置**：**本文档**（`docs/engineering/TECHNICAL-SOLUTION.md`）为 Git 中的规范正文；若使用 OpenCode / Cursor 等工具另有计划副本，以 PR 合并后的本文为准。
- **文档目录**：全库文档索引见 [docs/README.md](../README.md)。
- **产品文档**：整体与能力域 [PRODUCT-OVERVIEW.md](../product/PRODUCT-OVERVIEW.md)；索引与子项目分册
  [PRODUCT-FEATURES.md](../product/PRODUCT-FEATURES.md)（`prd-*.md`）。

### 修订记录（人工维护）

- **0.70** · 2026-11-28
  服务端 P4-6 加固：通用 `POST /api/v1/evm/rpc` 白名单移除 `eth_sendRawTransaction`，单笔 / 批量写方法均在本地拒绝；`POST /api/v1/tx/broadcast` 新增会话地址 + IP 双维度限流（`SERVER_TX_RATE_LIMIT_PER_MINUTE`，默认 10 次/分钟）、429 响应 schema 与 `tx_broadcast` 限流指标。新增广播 / 白名单与批量 calldata / `BalanceBatchReader` 直接测试，服务端共 **39 项测试通过**，typecheck / lint / build 通过。§5.2、§5.4、§10 与 [BACKLOG.md](./BACKLOG.md)、[server.md](./server.md)、[security.md](./security.md)、[apps/server/README.md](../../apps/server/README.md) 同步。

- **0.43** · 2026-10-19  
  AI 编码配置由 Cursor 迁移至 OpenCode：全仓规则 `.opencode/rules/*.md`（[opencode.json](../../opencode.json) 的 `instructions` 加载）、子项目规则为嵌套 `AGENTS.md`（`apps/extension/`、`packages/ui/`、`apps/extension/src/extension/utils/bridge/`）；`.cursorignore` 检索排除改为 `watcher.ignore`；[OPENCODE-SETUP.md](./opencode/OPENCODE-SETUP.md) 与各文档引用同步

- **0.44** · 2026-10-19  
  文档：产品 / 工程文档与代码现状同步——扩展 **TVM 账户管理**、**交易类 EIP-1193**（四类审批互斥与 `evmTxSubmitMode`）、**多链地址生成器**（EVM/TVM/BTC，CSV / JSON 导出）；Web 联调页（`wallet-demo` → `/wallet`、`/gateway`）；服务端 `batch-sender/build`、`status`、`meta`；`@plugin/shared` 契约与错误码清单；§4.1「当前代码基线」、§10 与 [extension.md](./extension.md)、[shared.md](./shared.md) 等同步

- **0.45** · 2026-10-19  
  服务端：**Tron 网关骨架**（数据源 **TronGrid**）——`GET /api/v1/tron/status`、`GET /api/v1/tron/explorer/account`、`POST /api/v1/tron/explorer/accounts`（按地址**串行**请求 + `SERVER_TRON_MIN_INTERVAL_MS` 节流，单次 ≤ 20 地址）；`SERVER_TRON_API_URL` / `SERVER_TRON_API_KEY`；`@plugin/shared` 新增 `http/tronExplorer`；§5.2、§5.4、§10 与 [server.md](./server.md)、[prd-server.md](../product/prd-server.md)、[shared.md](./shared.md) 同步

- **0.46** · 2026-10-20  
  Web：`/gateway` 联调页接入服务端 **Tron 网关**——单地址 / 批量查询 **TRX** 与 **TRC-20 原始数量**（每批 ≤ 20；表格预览上限 20 条，原始 JSON 保留全量）；批量中单地址失败按条目提示、不中断整批；[web.md](./web.md)、[prd-web.md](../product/prd-web.md)、§10 同步

- **0.47** · 2026-10-20  
  服务端：**BTC 网关骨架**（数据源 **Esplora**，默认 Blockstream 公共实例）——`GET /api/v1/btc/status`、`GET /api/v1/btc/explorer/address`、`POST /api/v1/btc/explorer/addresses`（按地址**串行** + `SERVER_BTC_MIN_INTERVAL_MS` 节流，单次 ≤ 20；主网地址校验 P2PKH / P2SH / SegWit v0 / Taproot）；`SERVER_BTC_API_URL`；`@plugin/shared` 新增 `http/btcExplorer`；§5.2、§5.4、§9、§10 与 [server.md](./server.md)、[prd-server.md](../product/prd-server.md)、[shared.md](./shared.md)、[prd-shared.md](../product/prd-shared.md) 同步

- **0.48** · 2026-10-20  
  Web：`/gateway` 增加 **BTC 面板**（数据源 **Esplora**）——单地址 / 批量地址余额（已确认 / 内存池净变化 / 交易数，单次 ≤ 20；批量按服务端串行）；页面按 **EVM / Tron / BTC** 拆分为 `src/components/gateway/*` 并改为分段切换（保留已查结果）；统一错误提示（从 JSON 错误体提取 message）与原始 JSON 折叠展示；修复 Web **UnoCSS 未扫描 `@plugin/ui`** 导致共享组件样式缺失；[web.md](./web.md)、[prd-web.md](../product/prd-web.md)、[ui.md](./ui.md)、§10 同步

- **0.49** · 2026-10-20  
  服务端：启动时按 **cwd `.env` → 仓库根 `.env`** 加载环境变量（Node `process.loadEnvFile`，已存在的进程变量优先）；EVM **原生余额**在配置 `SERVER_RPC_URL` 时优先走 RPC（`eth_chainId` 校验链一致），RPC 不可用再回退 Etherscan，响应新增 `source: "rpc" | "etherscan"`；Etherscan 网络失败后 60s 冷却，ERC-20 持仓返回 `etherscan_unreachable`；Web 显示 RPC 兜底来源与可读错误提示；§5.2、§5.4、[server.md](./server.md)、[prd-server.md](../product/prd-server.md)、[web.md](./web.md)、[server-evm-etherscan.md](../runbook/server-evm-etherscan.md) 同步

- **0.50** · 2026-10-20  
  Web：将 `/gateway` 页面名称由「服务端网关联调」改为 **多链余额查询**（EVM / Tron / BTC；路由保持不变），状态项「RPC 代理」改为「服务端 RPC」；文档术语统一为 **JSON-RPC 转发**，避免与网络代理混淆；[web.md](./web.md)、[prd-web.md](../product/prd-web.md)、[server.md](./server.md)、[prd-server.md](../product/prd-server.md)、[PRODUCT-OVERVIEW.md](../product/PRODUCT-OVERVIEW.md)、[evm-batch-balances.md](./evm-batch-balances.md)、[server-evm-etherscan.md](../runbook/server-evm-etherscan.md) 同步

- **0.51** · 2026-10-20  
  Web：多链余额查询页路由由 `/gateway` 改为 **`/balances`**（[`src/app/balances/page.tsx`](../../apps/web/src/app/balances/page.tsx)）；首页入口与文档链接同步；旧 `/gateway` 通过 [next.config.ts](../../apps/web/next.config.ts) 308 重定向到 `/balances`

- **0.52** · 2026-10-20  
  服务端 / Web：打通 **钱包登录 → 签名 → 服务端广播** MVP——新增 `POST /api/v1/auth/challenge`、`POST /api/v1/auth/verify`、`GET /api/v1/auth/me`、`POST /api/v1/auth/logout`（一次性 challenge 5 分钟、Bearer 会话 24 小时、进程内存存储）；新增 `POST /api/v1/tx/broadcast`（Bearer 会话 + raw tx 发送方 / chainId / RPC 链校验，当前仅 EVM）；Web 新增 `/account` 联调页（EIP-6963 / `window.ethereum` → challenge → `personal_sign` → 会话 → `eth_signTransaction` → 服务端广播）；`@plugin/shared` 补齐 auth / tx 请求与响应 schema；新增 [BACKLOG.md](./BACKLOG.md) 记录 P0–P4 待实现事项；§5.2、§5.4、§6、§10 与 [server.md](./server.md)、[web.md](./web.md)、[shared.md](./shared.md)、[prd-server.md](../product/prd-server.md)、[prd-web.md](../product/prd-web.md)、[PRODUCT-OVERVIEW.md](../product/PRODUCT-OVERVIEW.md) 同步

- **0.53** · 2026-10-22  
  P1 余额查询产品化：新增 **`POST /api/v1/balances/query`**（EVM / Tron / BTC 统一编排，每组 ≤ 20 地址，三组并行，按链 / 按地址返回部分失败）与 **`GET /api/v1/balances/status`**；可选 Bearer 鉴权，匿名 / 登录分别限流（默认 30 / 120 次/分钟），结果缓存默认 15s、stale 保留 5min。ERC-20 在 **Etherscan-only** 前提下增加 token 缓存（新鲜 60s / stale 30min）、`ETHERSCAN_API_URL` 代理入口与冷却提示；Etherscan 不可达时不再中断原生余额，行内返回 `etherscan_unreachable`。Web `/balances` 作为**链选择入口**，新增 `/balances/evm`、`/balances/tron`、`/balances/btc` **独立查询页**：每页只提交当前链一个 group，保留地址去重 / 校验、请求取消、分页、CSV 导出、空态 / 错误态与原始 JSON 调试，避免三组表单和结果挤在同一页。新增可重复服务端集成测试（`pnpm --filter @plugin/server test`）并接入 CI。§5.2、§5.4、§9、§10 与 [BACKLOG.md](./BACKLOG.md)、[server.md](./server.md)、[web.md](./web.md)、[shared.md](./shared.md)、PRD 同步；D-4 默认策略已拍板。

- **0.54** · 2026-10-22
  P4-2 安全自检：CORS 改为 **`SERVER_CORS_ORIGINS` 白名单**（开发默认 localhost:3000；生产未配置不放行；auth challenge / verify 对非白名单 Origin 返回 403）；auth challenge / verify 新增按 IP 限流（`SERVER_AUTH_RATE_LIMIT_PER_MINUTE`，默认 20 次/分钟）；所有 API 响应补安全头，auth 响应 `cache-control: no-store`；access log 改记路由模板，Pino redaction 扩展；`x-request-id` 白名单校验；`SERVER_TRUST_PROXY` 默认关闭。依赖升级 Next **16.4.2**、Fastify **5.12.7**、`@fastify/cors` **11.3.1**、`@fastify/swagger` **9.9.2**、`@fastify/swagger-ui` **6.1.2**、tronweb **6.5.1**，并用 `pnpm.overrides` 锁定 axios / fast-uri / ws / follow-redirects / sass / @parcel/watcher 等修复版本；**`pnpm audit --prod` 0 漏洞**，Plasmo 移至扩展 devDependencies。新增 `authSecurity.test.ts` 与 [security.md](./security.md)，服务端测试 14 项通过。§5.4、§6、§10 与 [BACKLOG.md](./BACKLOG.md)、[server.md](./server.md)、[security.md](./security.md) 同步；Cookie / CSRF / 持久化仍归 P4-5。

- **0.55** · 2026-10-22
  P4-5 会话安全生产化：浏览器 `POST /api/v1/auth/verify` 改为写入 **HttpOnly `wallet_session` Cookie**（默认 `SameSite=Lax`、生产 `Secure`），响应返回 `csrfToken` 且不再下发 sessionToken；`GET /api/v1/auth/me` 对 Cookie 会话返回 CSRF token；`POST /api/v1/tx/broadcast` 与 `POST /api/v1/auth/logout` 校验 `x-csrf-token`（HMAC(SESSION_SECRET, sessionToken)）。无 Origin 的 API 客户端保留 Bearer。会话新增 **`SERVER_SESSION_STORE=file`** 原子文件持久化（生产默认，`SERVER_SESSION_FILE` 默认 `logs/sessions.json`），`SESSION_SECRET` 生产必填；CORS 改为 `credentials=true` 并放行 `x-csrf-token`。Web `/account`、`/balances` 移除 `sessionStorage`，CSRF token 只存页面内存；新增 `@fastify/cookie`、`sessionCookie.ts` / `sessionAuth.ts` / `csrf.ts` / `sessionStore.ts` 与 `sessionStore.test.ts`，服务端测试 17 项通过。§5.2、§5.4、§6、§9、§10 与 [BACKLOG.md](./BACKLOG.md)、[server.md](./server.md)、[web.md](./web.md)、[security.md](./security.md)、[.env.example](../../.env.example) 同步；多实例共享会话与 Web CSP 仍待后续。

- **0.56** · 2026-10-23
  P2-2 会话级解锁 / 自动锁定：解密后的 viem 账户仅缓存在 **background 内存**（[unlockSession.ts](../../apps/extension/src/extension/utils/vault/unlockSession.ts)），按签名地址隔离，不写 `chrome.storage`、不进入 content script / 网页；默认空闲 **15 分钟**，侧栏「DApp 全局设置 → 账户解锁」可配 **1–120 分钟**（[unlockSettings.ts](../../apps/extension/src/extension/utils/vault/unlockSettings.ts)），成功签名 / 广播后重新计时，并支持手动「立即锁定全部」。EVM 的 `personal_sign` / `eth_sign`、EIP-712、`eth_sendTransaction` / `eth_signTransaction` 在解锁态免重复口令，但每个审批弹窗仍须确认；账户已从 vault 删除、TTL 过期、手动锁定或 Service Worker 休眠后必须重新输入口令。新增 `RUNTIME_MSG_GET_UNLOCK_STATUS` / `RUNTIME_MSG_LOCK_UNLOCKED_ACCOUNTS`、[useSignerUnlockStatus.ts](../../apps/extension/src/extension/hooks/useSignerUnlockStatus.ts) 与侧栏 [unlockSessionSection.tsx](../../apps/extension/src/extension/ui/wallet/sections/unlockSessionSection.tsx)。§4.1、§9、§10 与 [BACKLOG.md](./BACKLOG.md)、[extension.md](./extension.md)、[security.md](./security.md)、[prd-extension.md](../product/prd-extension.md)、[PRODUCT-OVERVIEW.md](../product/PRODUCT-OVERVIEW.md) 同步。

- **0.57** · 2026-10-23
  P2-3 自定义 RPC 链：侧栏「DApp 全局设置 → 网络与自定义 RPC」支持切换内置链和新增 / 编辑 / 删除最多 **20** 个本地自定义 EVM 网络（[customEvmChainsSection.tsx](../../apps/extension/src/extension/ui/wallet/sections/customEvmChainsSection.tsx)）。配置存于 `chrome.storage.local['web3_wallet_custom_evm_chains_v1']`（[customEvmChains.ts](../../apps/extension/src/extension/utils/walletUi/customEvmChains.ts)）；保存时校验 Chain ID 不与内置链 / 已有自定义链重复；新增网络或修改 RPC URL 时调用 `eth_chainId` 确认一致。RPC URL 仅允许 HTTPS 或 `localhost` / `127.0.0.1` HTTP，拒绝内嵌凭据与 fragment；URL 不写日志。只读 RPC / 广播与 `eth_sendTransaction` / `eth_signTransaction` 的链解析改为异步支持内置 + 自定义 RPC（[readonlyEvmRpc.ts](../../apps/extension/src/extension/utils/walletUi/readonlyEvmRpc.ts)）；`wallet_switchEthereumChain` 可切到已配置自定义链，`wallet_addEthereumChain` 不自动添加未知链（DApp 的 `rpcUrls` 不作为信任来源，返回 4902）。§4.1、§9、§10 与 [BACKLOG.md](./BACKLOG.md)、[extension.md](./extension.md)、[security.md](./security.md)、[prd-extension.md](../product/prd-extension.md)、[PRODUCT-OVERVIEW.md](../product/PRODUCT-OVERVIEW.md) 同步。

- **0.58** · 2026-10-25
  P2-6 已连接站点搜索 / 分组 / 导出：侧栏「DApp 全局设置 → 已连接网站」新增 origin / 公开地址搜索、按暴露地址或授权范围分组，以及当前筛选结果的 CSV 导出（[connectedSitesSection.tsx](../../apps/extension/src/extension/ui/wallet/sections/connectedSitesSection.tsx)）。筛选、分组、范围文案与 CSV 生成集中在 [connectedSitesView.ts](../../apps/extension/src/extension/utils/walletUi/connectedSitesView.ts)；导出仅包含站点 origin、公开 EVM 地址、授权范围、标签页 ID 与 ISO 过期时间，带 UTF-8 BOM 并防 CSV 公式注入，不读取或输出私钥、助记词、口令、RPC URL 等敏感配置。§4.1、§9、§10 与 [BACKLOG.md](./BACKLOG.md)、[extension.md](./extension.md)、[security.md](./security.md)、[prd-extension.md](../product/prd-extension.md)、[PRODUCT-OVERVIEW.md](../product/PRODUCT-OVERVIEW.md) 同步。

- **0.59** · 2026-10-25
  P4-3 商店物料与首次运行引导：新增扩展页 [welcome.tsx](../../apps/extension/src/tabs/welcome.tsx) 与后台辅助 [onboarding.ts](../../apps/extension/src/extension/utils/extension/onboarding.ts)。`chrome.runtime.onInstalled` 在**首次安装或版本变化**时打开「安全与使用指南」（安装前台 / 升级后台，同版本去重；状态键 `web3_wallet_onboarding_launch_v1` 只存最近版本号），侧栏概览保留常驻入口。页面覆盖离线备份、逐笔签名核对、本地口令解密、自定义 RPC 信任边界、隐私说明与 manifest 权限用途。新增 [extension-store-listing.md](../product/extension-store-listing.md)（商品文案、截图脚本、隐私实践与发布清单）与 [extension-privacy-policy.md](../product/extension-privacy-policy.md)；`package.json` 更新商店名称与简短描述。§4.1、§9、§10 与 [BACKLOG.md](./BACKLOG.md)、[extension.md](./extension.md)、[security.md](./security.md)、[prd-extension.md](../product/prd-extension.md)、[PRODUCT-OVERVIEW.md](../product/PRODUCT-OVERVIEW.md) 同步。

- **0.60** · 2026-10-25
  P4-4 监控与运维：新增 **`GET /metrics`**（Prometheus text format，参见 [metrics.ts](../../apps/server/src/observability/metrics.ts) / [prometheusText.ts](../../apps/server/src/observability/prometheusText.ts)）。仅在配置 `SERVER_METRICS_TOKEN` 时启用，要求 `Authorization: Bearer <token>`（常量时间比较）；未配置返回 404，避免默认暴露内部计数。指标覆盖 HTTP 请求 / 4xx / 5xx / 耗时（按路由模板）、本地 auth / 余额限流拒绝，以及 RPC / Etherscan / TronGrid / Esplora 的成功 / 失败 / 上游限流 / 最近成败时间戳 / Etherscan 冷却剩余时间；标签不含地址、URL、API Key 或请求体。HTTP 采集在 Fastify `onResponse`，上游封装覆盖 `rpcForward` / `etherscanV2` / `tronGrid` / `esplora` / `balanceReaderQuery`；新增 `metrics.test.ts`，服务端测试 23 项通过。指标为进程内存、单实例，多实例需按 Prometheus `instance` 聚合，共享限流 / 缓存 / 会话仍待 Redis / DB。§5.4、§8、§9、§10 与 [BACKLOG.md](./BACKLOG.md)、[server.md](./server.md)、[security.md](./security.md)、[.env.example](../../.env.example) 同步。

- **0.61** · 2026-10-25
  扩展工具栏入口修正：Service Worker 启动时显式调用 `sidePanel.setPanelBehavior({ openPanelOnActionClick: false })` 重置旧版本的 `true` 状态，恢复 `action.default_popup` 点击打开弹窗；侧栏继续通过网页右键菜单「打开侧边栏」进入。同步 [welcome.tsx](../../apps/extension/src/tabs/welcome.tsx) 引导文案与 [extension.md](./extension.md)。§4.1、§10 同步。

- **0.62** · 2026-10-28
  扩展工具栏打开方式可配置：侧栏 / 弹窗「DApp 全局设置 → 工具栏打开方式」支持在 **弹窗模式**（默认，`action.setPopup('popup.html')`）与 **侧边栏模式**（清空动态 action popup + `sidePanel.setPanelBehavior({ openPanelOnActionClick: true })`）之间切换。设置存于 `chrome.storage.local['web3_wallet_interface_mode_v1']`，由 [interfaceMode.ts](../../apps/extension/src/extension/utils/walletUi/interfaceMode.ts) 读写并应用；Service Worker 启动 / 安装 / 升级及存储变更时重新应用，网页右键菜单「打开侧边栏」始终可用。同步 [extension.md](./extension.md)、[welcome.tsx](../../apps/extension/src/tabs/welcome.tsx)、[prd-extension.md](../product/prd-extension.md)、[PRODUCT-OVERVIEW.md](../product/PRODUCT-OVERVIEW.md)、[extension-privacy-policy.md](../product/extension-privacy-policy.md) 与 [extension-store-listing.md](../product/extension-store-listing.md)。§4.1、§10 同步。

- **0.63** · 2026-10-28
  P4-1 Web E2E 阶段：新增 `packages/e2e`（`@plugin/e2e`），Playwright 在 `127.0.0.1:3100` 启动 Next dev、`8788` 启动真实 Fastify、`8799` 启动假上游（EVM JSON-RPC / Etherscan / TronGrid / Esplora）。EIP-6963 mock provider 只在页面转发请求，签名由 Node 侧 viem + 公开 Hardhat 测试账户完成；覆盖 `/account` 登录 / `personal_sign` / `eth_signTransaction` / 广播 / Cookie 会话刷新，以及 EVM / Tron / BTC 余额查询。根命令 `pnpm test:e2e`，CI 新增独立 `e2e` job（Chromium + `--with-deps`）。§9、§10 与 [web.md](./web.md)、[BACKLOG.md](./BACKLOG.md)、[README.md](../../README.md)、[docs/README.md](../README.md) 同步；扩展 E2E 与服务端多实例共享仍待补。

- **0.64** · 2026-10-28
  CI 工具链修正：`pnpm/action-setup@v4` 不再在 workflow 中重复指定 `version: 9`，统一读取根 `package.json` 的 `packageManager: pnpm@9.15.4`，修复 `Multiple versions of pnpm specified` / `ERR_PNPM_BAD_PM_VERSION`；[ci.yml](../../.github/workflows/ci.yml) 与 [extension-store-submit.yml](../../.github/workflows/extension-store-submit.yml) 同步。§10 与 [toolchain-and-repo.md](../runbook/toolchain-and-repo.md) 同步。

- **0.69** · 2026-11-28  
  服务端代码审阅与文档同步：新增 [apps/server/README.md](../../apps/server/README.md) 作为**代码侧分析文档**（当前实现快照、20 个 HTTP 端点全景、分层结构、优雅降级链与部分失败语义、安全评估、测试覆盖矩阵与处置优先级）。修正此前「服务端仍是骨架阶段」的过时表述：`AGENTS.md` 表格、`apps/server/package.json` `description`、`docs/engineering/server.md` 与本文件 §5.2 的 EVM / Tron / BTC 网关均改为「已实现」。§5.2 标注两处**已知安全缺口**：`POST /api/v1/evm/rpc` 的方法白名单含 `eth_sendRawTransaction` 且该端点**无鉴权 / 无 CSRF / 无限流**（需自备私钥，**非资金盗用**，但会消耗 RPC 额度并绕过 `/tx/broadcast` 的 chainId 与签名者校验）；`POST /api/v1/tx/broadcast` **无限流**（余额查询与 auth 路由均有本地限流）。同时记录测试覆盖缺口：`evm/txBroadcast.ts`、`evm/rpcForward.ts` / `rpcAllowlist.ts`、`evm/batchSenderBuild.ts`、`evm/balanceReaderQuery.ts` 及 Tron / BTC 适配器**无直接测试**（现有 23 项集中于余额查询与认证主路径）。验证：server `typecheck` exit 0、`test` 23 pass / 0 fail。§5.2、§10 与 [server.md](./server.md)、[prd-server.md](../product/prd-server.md)、[security.md](./security.md) 同步。

- **0.68** · 2026-11-02
  P4-1 扩展 E2E 阶段 1：新增 [`packages/e2e/playwright.extension.config.ts`](../../packages/e2e/playwright.extension.config.ts) 与 `tests-extension/`，Playwright 以 `launchPersistentContext` + `--load-extension` 加载 [`apps/extension/build/chrome-mv3-prod`](../../apps/extension/build/chrome-mv3-prod)（扩展仅在 **headed** Chromium 加载；每个用例独立临时用户目录，扩展 ID 从 Service Worker URL 读取）。全局 setup [buildExtension.ts](../../packages/e2e/support/buildExtension.ts) 先构建 `@plugin/shared` 与扩展，可用 `E2E_EXTENSION_SKIP_BUILD=1` 复用产物。覆盖安装引导（E2E-1）、公开 Hardhat 测试私钥导入 / 加密存储 / 刷新持久化（E2E-2）、本地 `127.0.0.1` DApp 连接（E2E-3）、`personal_sign` 与 `eth_signTransaction` 审批（E2E-4）；`personal_sign` 用 viem `verifyMessage` 验证，`eth_signTransaction` 用 viem 解析已签名 RLP 并恢复签名地址，**不广播、不访问真实链 / 第三方 API**。根命令 `pnpm test:e2e:extension`，3 项通过。**未做**：Linux CI xvfb 集成（E2E-5）与扩展手工回归清单（E2E-6）；服务端广播仍由 Web E2E 覆盖。§8、§10 与 [BACKLOG.md](./BACKLOG.md)、[extension.md](./extension.md)、[web.md](./web.md)、[security.md](./security.md)、[README.md](../../README.md) 及 runbook 同步。

- **0.67** · 2026-10-31
  P2-5 BTC 钱包与本地 PSBT 签名（Stage 1）：新增 `chrome.storage.local['web3_wallet_btc_accounts_bundle_v1']`，仅支持**主网 P2WPKH**（`bc1q…`），支持压缩 WIF / 64 位十六进制私钥导入与本地生成（生成的 WIF 只在内存中一次性展示）。新增 [types/btc.ts](../../apps/extension/src/extension/types/btc.ts)、[btcWallet.ts](../../apps/extension/src/extension/web3/btc/btcWallet.ts) / [btcPsbt.ts](../../apps/extension/src/extension/web3/btc/btcPsbt.ts)、[btcRecord.ts](../../apps/extension/src/extension/utils/vault/btcRecord.ts) / [btcSigning.ts](../../apps/extension/src/extension/utils/vault/btcSigning.ts)、[btcPsbtSigning.ts](../../apps/extension/src/extension/utils/btc/btcPsbtSigning.ts) 与 [btcAccounts.tsx](../../apps/extension/src/tabs/btcAccounts.tsx)。PSBT 预览与签名要求全部输入属于所选账户、每个输入带 `witnessUtxo`、无既有签名 / redeem / witness script、仅 `SIGHASH_ALL`、手续费为正且输入 / 输出各 ≤100；手续费超过输入 10% 或 0.01 BTC 时提示复核但不阻断。签名经 `RUNTIME_MSG_BTC_SIGN_PSBT` 在 background **逐次口令解密**，返回已 finalize 的 PSBT / raw tx / txid，**不广播、不做 DApp 注入、不做 BTC 解锁缓存**。删除档案同时清理其 BTC 账户。§4.1、§6、§9、§10 与 [BACKLOG.md](./BACKLOG.md)、[extension.md](./extension.md)、[security.md](./security.md)、[prd-extension.md](../product/prd-extension.md)、[PRODUCT-OVERVIEW.md](../product/PRODUCT-OVERVIEW.md) 及商店物料同步。

- **0.66** · 2026-10-29
  P2-4 Tron DApp（Stage 1）：新增 MAIN 世界 [inpageTron.ts](../../apps/extension/src/contents/inpageTron.ts)，暴露 TIP-1193 `window.tron`（`request` / `on` / `removeListener` / `tronWeb`）、TronLink 兼容入口 `window.tronLink` 与只做签名的 `window.tronWeb` 门面；全部请求经隔离脚本以**独立桥接方法 `tron_request`**（`{ method, params }` 嵌套）进入 background，不复用 `eip1193_request`。Stage 1 仅 **TRON 主网**（`0x2b6653dc`），支持 `eth_chainId` / `eth_accounts` / `eth_requestAccounts` / `tron_requestAccounts` / `tron_signMessage`（TIP-191）/ `tron_signMessageV1`（旧式头）/ `tron_signTransaction` / `tron_disconnect`。连接、消息、交易共用一个 `chrome.storage.session` 挂起槽 `web3_wallet_pending_tron_v1` 与 [tronApproval.tsx](../../apps/extension/src/tabs/tronApproval.tsx) 审批页，并与四类 EVM 挂起**五者互斥**。TRON 站点授权独立存 `chrome.storage.local['web3_wallet_tron_site_sessions_v1']`（按 `profileId` 隔离，删除档案 / 关闭标签时修剪），不复用 EVM `SiteAuthSession`。交易签名前强制 `txCheck`（`raw_data` 必须重序列化为同一 `raw_data_hex`，且哈希等于 `txID`），审批预览只取 `raw_data_hex` 反解结果；拒绝已签名、非 0 `Permission_id`、`auths`、多合约、owner 不匹配、已过期与 9 种之外合约类型。TVM 每次审批都要求 vault 口令（**不新增 TVM 解锁缓存**）。侧栏「已连接网站」增加 TRON 列表与单独撤销。**未做**：测试网 / 网络切换、`tron_signTypedData`、TVM 解锁缓存、TronLink 其余旧式方法。§4.1、§5.1、§9、§10 与 [BACKLOG.md](./BACKLOG.md)、[extension.md](./extension.md)、[security.md](./security.md)、[prd-extension.md](../product/prd-extension.md)、[PRODUCT-OVERVIEW.md](../product/PRODUCT-OVERVIEW.md) 同步。

- **0.65** · 2026-10-29
  P2-1 多钱包档案（逻辑隔离）：新增 `chrome.storage.local['web3_wallet_profiles_v1']`（[profiles.ts](../../apps/extension/src/extension/utils/vault/profiles.ts)），EVM / TVM 账户记录增加可选 `profileId`，旧记录缺省归入稳定的默认档案（`default`）；账户列表、增删改、排序、清空与按地址解密均只作用于当前档案。[walletUiState.ts](../../apps/extension/src/extension/utils/walletUi/walletUiState.ts) 的站点会话增加 `profileId`，UI 只读取当前档案并只修剪当前档案会话；解锁缓存 key 改为 `profileId:address`。切换 / 删除档案经 `RUNTIME_MSG_SWITCH_WALLET_PROFILE` / `RUNTIME_MSG_DELETE_WALLET_PROFILE` 在 Service Worker 执行，切换时调用 `lockAllUnlockedAccounts()`；删除活动档案时切到最近使用的其他档案并清理其账户与会话，且至少保留一个档案。侧栏「DApp 全局设置 → 钱包档案」提供切换、创建、重命名与输入名称确认删除。**未做**：DApp `accountsChanged` 广播、引导式助记词创建 / 恢复、档案级独立口令。§4.1、§9、§10 与 [BACKLOG.md](./BACKLOG.md)、[extension.md](./extension.md)、[security.md](./security.md)、[prd-extension.md](../product/prd-extension.md)、[PRODUCT-OVERVIEW.md](../product/PRODUCT-OVERVIEW.md) 同步。

- **0.42** · 2026-04-23  
  扩展：DApp **bridge** 按功能分子目录（`siteConnect` / `personalSign` / `typedData` / `transaction`），入口仍 **`handleBridgeMessage.ts`** + **`constants.ts`**；桥接类型迁至 **`extension/types/bridge/`**（`~/types/bridge`）；[bridge/README.md](../../apps/extension/src/extension/utils/bridge/README.md)、[bridge/AGENTS.md](../../apps/extension/src/extension/utils/bridge/AGENTS.md)、[apps/extension/AGENTS.md](../../apps/extension/AGENTS.md) 同步
- **0.41** · 2026-04-23  
  扩展：**EIP-1193** 增补 **`eth_sign`**（转挂起路径同 `personal_sign`）、**`eth_signTransaction`**（仅返回已签名 RLP）、**`eth_sendRawTransaction`**（内置 RPC 广播已签名交易）；**`eth_sendTransaction`** 与全局 **`evmTxSubmitMode`**（侧栏「DApp 交易提交方式」）已在代码中完备；顶层 bridge **`signTransaction`** / **`sendTransaction`** 映射至上述 EIP 方法；§4.1 / §10、[extension.md](./extension.md)「EIP-1193 当前能力」同步
- **0.40** · 2026-04-20  
  扩展：链上 HD / 批量地址派生自 **`utils/vault`** 迁至 **`extension/web3/`**（`base/hd/derive`、`evm/addressGenerator`、`tvm/tvmAddressGenerator`、`btc/*`）；数量上限集中在 **`extension/constants/walletLimits.ts`**（`~/constants`）；**`vault`** 仅保留加密存储与解密签名（`record`、`tvmRecord`、`crypto`、`signing`）；TVM 持久化类型并入 **`types/vault.ts`**；[extension.md](./extension.md) 增补「vault 与 web3 目录边界」
- **0.39** · 2026-04-15  
  扩展：**`apps/extension/src` 下源码与类型文件**统一为 **camelCase** 命名（含 `contents/`、`tabs/`、`extension/**`）；`asserts` 目录更名为 **`assets`**；`extension-log` → **`extensionLog`**、`wallet-ui` 包路径 → **`walletUi`**；ESLint `unicorn/filename-case` 覆盖 `src/**/*`（见 `apps/extension/AGENTS.md`）；文档路径同步
- **0.38** · 2026-04-15  
  扩展：业务源码收拢至 **`src/extension/`**（`hooks/`、`ui/`、`types/`、`utils/`、`web3/`、`background/`）；Plasmo 入口仍在 **`src/`** 根；`tsconfig` 别名 `~lib/*`、`~/components/*`、`~/hooks/*`、`~/types`、`~web3`；[extension.md](./extension.md) 同步
- **0.37** · 2026-04-15  
  扩展：内容脚本 **`matches`** 从 `<all_urls>` 改为 **白名单**（[`contentScriptWhitelist.ts`](../../apps/extension/src/extension/utils/extension/contentScriptWhitelist.ts) 与 `manifest.web_accessible_resources` 同步）；[extension.md](./extension.md)「内容脚本与 DApp 桥接」同步
- **0.36** · 2026-04-08  
  `BalanceBatchReader`（[`evm/BalanceBatchReader.sol`](../../packages/contracts/src/evm/BalanceBatchReader.sol)）：**原子化** `getNativeBalances` / `getErc20Balances` / `getAllowances`；保留 `getBalances`；服务端 ABI 同步。[evm-batch-balances.md](./evm-batch-balances.md) §5
- **0.35** · 2026-04-08  
  **待办**：调研 **ERC-4337**（UserOperation、Bundler、智能账户）在**资金分散 / 归集**路径上的可行性；记入 §9
- **0.34** · 2026-04-07  
  服务端：开发态 **OpenAPI JSON**（`GET /documentation/json`）+ **Swagger UI**（`GET /documentation`），`NODE_ENV === 'production'` 不注册；可选 **`SERVER_SWAGGER=0`** 本地关闭。§5.4、[server.md](./server.md) 同步
- **0.33** · 2026-04-07  
  合约：新增 [`BatchCollector`](../../packages/contracts/src/evm/BatchCollector.sol)（ERC-20 多地址 `transferFrom` 归集至同一地址；原生 ETH 多 EOA 无签名批量拉取不可行，见合约 NatSpec）；[contracts.md](./contracts.md) 同步
- **0.32** · 2026-04-07  
  极简 API：撤销 `tokenBalanceFailureData` / `failureDataHex` / `failureReason`；`getBalances` 与 `POST /api/v1/evm/balance-reader/query` 的 `tokens[]` 仅保留 `ok` + `balanceRaw`。§5.2、[evm-batch-balances.md](./evm-batch-balances.md) §5
- **0.30** · 2026-04-07  
  合约：新增 [`BatchSender`](../../packages/contracts/src/evm/BatchSender.sol)（批量发送 ETH / ERC-20 `transferFrom`）；服务端新增 `POST /api/v1/evm/batch-sender/build`（构造 calldata + valueWei）；新增环境变量 `EVM_BATCH_SENDER_ADDRESSES_JSON`。§5.2、§5.4 同步
- **0.29** · 2026-04-06  
  扩展：**开发态调试日志**分组索引入 §4.1「开发态可观测性」；`@plugin/shared` `bridge/envelope` 与 [extension.md](./extension.md) 交叉引用技术方案
- **0.28** · 2026-04-06  
  `balance-reader` 请求：**代币地址 ≤10**；**仅原生**地址 **≤300**；**带代币**地址阶梯 **≤ min(200, ⌊1000/代币数⌋)**。合约 NatSpec 明确 `nativeBalances` 为 `address.balance`（链原生币 wei）。§5.2、[evm-batch-balances.md](./evm-batch-balances.md) §5
- **0.27** · 2026-04-06  
  合约：新增 [`BalanceBatchReader`](../../packages/contracts/src/evm/BalanceBatchReader.sol)（多地址原生 + 已知 ERC-20 一次 `eth_call`）；服务端 `POST /api/v1/evm/balance-reader/query` + `EVM_BALANCE_READER_ADDRESSES_JSON`；`GET /api/v1/evm/status` 增加 `balanceReaderConfigured`。§5.2、§5.4、[evm-batch-balances.md](./evm-batch-balances.md) §5 同步
- **0.26** · 2026-04-06  
  扩展：**EIP-712** `eth_signTypedData` / `eth_signTypedData_v3` / `eth_signTypedData_v4`（[`signTypedData`](../../apps/extension/src/tabs/signTypedData.tsx) 审批弹窗 + viem `signTypedData`）；与 **连接挂起**、**`personal_sign` 挂起** **三方互斥**。§4.1「当前代码基线」、§10、[extension.md](./extension.md) 同步
- **0.25** · 2026-04-06
  - **Tron DApp（插件、分期实现）**：链上编解码与 RPC 交互选型 **`tronweb`（npm `tronweb`）**；页面注入目标与 **TronLink / TIP-1193 风格 `request`** 互操作（**非** `window.ethereum`）。§1.3、§4.1、§9、§10 同步
  - 服务端：默认监听 `127.0.0.1`；`disableRequestLogging` + `onResponse` 单行 access；Pino 双写控制台与 `logs/server.log`；§5.4 增补 `SERVER_*` / `LOG_*`
- **0.24** · 2026-04-05  
  扩展：钱包 UI 状态**仅**读写 **`web3_wallet_ui_v1`**，**不**再读取或迁移旧键 `web3_wallet_demo_v1`
- **0.23** · 2026-04-05  
  扩展：移除**内置演示地址**（Anvil 默认地址等）；`chrome.storage.local` 钱包 UI 状态键为 **`web3_wallet_ui_v1`**；站点会话与无本地账户/已删账户对齐的**清理**；连接与 EIP-1193 须**至少一个加密账户**；侧栏监听 **`WALLET_UI_STATE_STORAGE_KEY`**
- **0.22** · 2026-04-05  
  `@plugin/shared`：新增 `evm/builtin-demo-chains`（`packages/shared/src/evm/builtin-demo-chains.ts`；后更名 `builtinEvmChains.ts`）（扩展内置链 ID/名称/主币符号，与 Web `wallet-demo` 共用）；扩展 EIP-1193 增加只读 **`eth_blockNumber`**；`wallet_*` / 只读 RPC 校验链 ID 改用 `isDemoWalletBuiltinEvmChainIdHex`
- **0.21** · 2026-04-05  
  工程文档与规则：[ui.md](./ui.md) 补充 `@plugin/ui` **组件清单**与开发约定；新增 [packages/ui/AGENTS.md](../../packages/ui/AGENTS.md)、[.opencode/rules/docs-maintenance.md](../../.opencode/rules/docs-maintenance.md)，约定 UI 包导出变更须**同任务**更新 `ui.md`、**不必**向用户确认是否写文档
- **0.20** · 2026-04-05  
  扩展：侧栏 **「已连接的网站」** 管理（列表、`revokeSiteSessionOrigin` / `revokeAllSiteAuthSessions`）；钱包 UI 状态存储键（后随 0.23 更名为 `WALLET_UI_STATE_STORAGE_KEY`）供侧栏监听 `chrome.storage.local`
- **0.19** · 2026-04-05  
  扩展：**EIP-1193** 补充 `wallet_switchEthereumChain` / `wallet_addEthereumChain`（仅 [内置公共 RPC 链表](../../apps/extension/src/extension/utils/walletUi/readonlyEvmRpc.ts)，自定义链未接）、`personal_sign`（[`signPersonal`](../../apps/extension/src/tabs/signPersonal.tsx) 弹窗 + 口令解密签名，见 [`vault/signing.ts`](../../apps/extension/src/extension/utils/vault/signing.ts)）、已连接站点的 **`eth_getBalance`**；站点连接挂起与签名挂起 **互斥**（`chrome.storage.session` 分键）；链 ID 持久化见 [`walletUiState`](../../apps/extension/src/extension/utils/walletUi/walletUiState.ts)
- **0.18** · 2026-04-05  
  扩展：初始化阶段**不保留存储/ API 兼容**——移除旧版单账户保险库迁移、`authorizedOrigins` 演示状态迁移、`LoadedVault` 与相关 `@deprecated` API；类型仅由 `~/types` 出口，`lib` 不再 re-export
- **0.17** · 2026-04-05  
  扩展与 `@plugin/ui`：**React 19**（与 Web 对齐）；`packages/ui` 的 `peerDependencies` 为 `^19.0.0`
- **0.16** · 2026-04-05  
  扩展：`apps/extension/tsconfig.json` 移除 **`paths` 中 `@types` / `@types/*` 别名**（与 npm `@types/*` 及 Parcel 冲突，会导致 `plasmo build` 无法解析 `.plasmo/static`）；类型引用统一 `~/types`；见 [extension-mv3.md](../runbook/extension-mv3.md)
- **0.15** · 2026-04-05  
  工具链：根 `package.json` 去掉 **`engines.node`**（避免 Parcel 在 monorepo 下误解析 Plasmo `.plasmo/static`）；**`engines.node` 迁至 `apps/extension/package.json`**（与 `targets.browsers` 同包）；说明见 [extension-mv3.md](../runbook/extension-mv3.md)
- **0.14** · 2026-04-05  
  扩展：inpage 以 Plasmo **`world: "MAIN"`** 内容脚本（[`inpageEvm.ts`](../../apps/extension/src/contents/inpageEvm.ts)）交付，隔离桥接仍在 [`allUrls.ts`](../../apps/extension/src/contents/allUrls.ts)；工程说明见 [extension.md](./extension.md)，排障见 [extension-mv3.md](../runbook/extension-mv3.md)
- **0.13** · 2026-04-05  
  扩展：inpage 脚本路径改为 `src/contents/inpageEvm.ts`；根与 `apps/extension` 的 `package.json` 增加 Parcel `targets.default.engines.browsers`；排障记入 [runbook · extension-mv3.md](../runbook/extension-mv3.md)（索引见 [issues-and-solutions.md](../runbook/issues-and-solutions.md)）
- **0.12** · 2026-04-05  
  文档：`docs/` 分层（product / engineering / runbook）；本文与 [§10](#10-附录现状基线仓库快照)、§4.1「当前代码基线」同步仓库快照；正文路径迁至 `docs/engineering/`
- **0.11** · 2026-04-05  
  服务端 EVM：Etherscan V2 **批量原生余额**（`POST .../native-balances`，最多 20 地址）与 **多地址 ERC-20 持仓**（`POST .../address-token-balances`，单地址 PRO 端点串行 + `ETHERSCAN_PRO_MIN_INTERVAL_MS`）；契约见 `packages/shared` `evmExplorer`
- **0.10** · 2026-04-04
  - 产品：插件**离线钱包**、**EIP-1193** 通用 DApp 调用、**多钱包档案**；[PRODUCT-FEATURES.md](../product/PRODUCT-FEATURES.md) 增 §A0；§1.1/§3.1/§4.1/§9 同步
  - 服务端 EVM：**托管 RPC 代理**（`POST /api/v1/evm/rpc`）+ **Etherscan API V2** 原生余额查询（`GET /api/v1/evm/explorer/native-balance`）；环境变量见 §5.4
- **0.9** · 2026-04-04  
  初始化 `apps/web`（Next 16 + viem + TanStack Query）、`apps/server`（Fastify 骨架）；合约包补充 README；根脚本与 CI 覆盖 web/server 构建
- **0.8** · 2026-04-04  
  产品扩展：批量地址查询、Tron、BTC（Web/服务端优先）；BTC 不纳入合约；插件 Tron/BTC 分期；§1.3/§4/§9 同步
- **0.7** · 2026-04-04  
  新增 [PRODUCT-FEATURES.md](../product/PRODUCT-FEATURES.md)，§0 增加产品文档索引
- **0.6** · 2026-04-04  
  浏览器插件栈在 §1.3 / §4.1 与 Web 端表格对齐固化（Plasmo、UnoCSS、bip39、工程化工具）
- **0.5** · 2026-04-04  
  服务端 / Web / 合约栈拍板：Fastify、Next.js App Router + viem + TanStack Query、Foundry
- **0.4** · 2026-04-04  
  合并 `documents/` 至 `docs/archive/`，新增 `docs/README.md`
- **0.3** · 2026-04-04  
  落地至仓库 `docs/TECHNICAL-SOLUTION.md`，链接改为相对路径
- **0.2** · —  
  拆分为正式技术方案结构，补充接口与安全细则
- **0.1** · —  
  初版四端计划与阶段划分

---

## 1. 背景与目标

### 1.1 业务目标

构建由四部分组成的区块链相关系统：

1. **浏览器插件**：作为**本地（离线）钱包扩展**，在终端内管理助记词/私钥、地址展示、消息与交易签名，作为**唯一持有解密后私钥**的组件；**不向服务端托管密钥**。
2. **Web 端**：基于插件提供的**公开信息**（如已连接地址、链 ID）做展示与业务流程；与服务端交互完成业务逻辑。
3. **服务端**：为 Web 提供业务 API；编排链上只读与**用户已签名交易**的广播；不托管用户私钥（默认模式）。
4. **智能合约**：链上逻辑与状态；供服务端与 Web（通过 ABI）解释与构造调用数据。

### 1.2 非目标（当前方案明确不做）

- 服务端代签用户资产相关交易（非托管前提下的「热钱包替用户转走资产」类能力）。
- Web 或服务端持久化明文私钥/助记词。
- 在未单独立项的情况下，将本方案扩展为合规托管、交易所级资金托管方案。
- **BTC 智能合约形态**：不在 `packages/contracts`（Foundry）范围内交付；BTC 需求通过 UTXO 查询/广播与 Web、服务端实现（见 [PRODUCT-OVERVIEW.md](../product/PRODUCT-OVERVIEW.md) §A6、§A8）。

### 1.3 技术前提

- **链类型与产品范围**
  - **EVM** 为插件与合约主线基线（`viem`、BIP44 `m/44'/60'/...`）。
  - 产品扩展要求 **Tron** 与 **BTC** 相关能力：**Web 与服务端**优先（含**批量地址信息查询**等，见 [PRODUCT-FEATURES.md](../product/PRODUCT-FEATURES.md)）。
  - **智能合约**仅面向可编程链（当前为 **EVM**；**Tron 合约**若需要另开 ADR），**不包含 BTC**。
  - **浏览器插件**对 **Tron / BTC** 的钱包与签名能力**后续阶段**落地，不与 EVM MVP 强绑定；**Tron DApp Stage 1（P2-4）**已实现连接、TIP-191 / 旧式消息签名与交易签名（仅主网），BTC 钱包仍待后续。
  - **Tron DApp 钱包形态（插件）**：链上构造、签名与广播相关能力以 **`tronweb`** 为**唯一指定** TypeScript/JavaScript SDK；向页面暴露 **`tronLink.request` 等生态约定注入面**（与 TronLink、TIP-1193 风格 provider 互操作），与 EVM 的 EIP-1193（`window.ethereum`）**分轨**实现。
- **浏览器插件栈（已定）**：**Plasmo**（**Chrome Manifest V3**）、**React 19**、**TypeScript**、**UnoCSS**、**viem**、**bip39**；代码风格与质量 **ESLint**、**Prettier**、**stylelint**（CSS）；路径别名 `~` → `src/`。实现以 [apps/extension/package.json](../../apps/extension/package.json) 为准，重大升级在 §0 留痕。
- **Web 栈（已定）**：**Next.js（App Router）+ TypeScript + React**；EVM 侧链交互以 **viem** 为主；**Tron / BTC** 数据以调用**服务端 API**为主，避免在浏览器分散持有各链密钥与 RPC 配置。服务端状态与缓存 **TanStack Query**。
- **服务端栈（已定）**：**Node.js + TypeScript + Fastify**（HTTP API、**多链 ChainGateway**、**批量地址查询 API**）；需要持久化时 **Drizzle** 或 **Prisma** 二选一，首版可无 DB。
- **智能合约栈（已定）**：**Foundry**；Solidity **0.8.x**（具体补丁版本在 `foundry.toml` 锁死）；**范围不含 BTC**。
- **仓库与包管理（已定）**：**pnpm** monorepo（见 §7）；Node **LTS 主版本**（如 22.x）在初始化 `apps/server` 时写入 `package.json` 的 `engines`。

---

## 2. 系统上下文与参与者

| 参与者     | 说明                                            |
| ---------- | ----------------------------------------------- |
| 终端用户   | 安装插件、访问 Web、在插件 UI 中确认签名        |
| 浏览器插件 | Vault、签名、与 Web / content script 通信       |
| Web 应用   | 展示、业务操作入口、调用服务端 API              |
| 服务端     | 会话、业务数据、链 RPC 网关、（可选）索引与任务 |
| 区块链节点 | JSON-RPC 或供应商 API                           |
| 智能合约   | 部署在目标链上的业务合约                        |

---

## 3. 逻辑架构

### 3.1 信任边界（必须遵守）

- **私钥与助记词**：仅存在于插件进程内存（解密后）及加密形态（存储中）；**不得**经 Web `postMessage`、HTTP、日志明文传出。**签名在本地完成**，插件即**离线钱包**能力载体（网络仅用于广播已签名交易或读取链数据，不经手明文私钥）。
- **Web 可信源**：仅与**白名单 origin** 的页面或自有 Web 通信；content script 注入须防止任意页面冒充（来源校验、challenge）。
- **服务端**：验证会话与业务权限；可存储**地址**、**已签名交易哈希**、业务实体；不存储用户私钥。

### 3.2 数据流（概览）

```mermaid
sequenceDiagram
  participant U as User
  participant W as WebApp
  participant E as Extension
  participant S as Server
  participant N as ChainRPC

  U->>W: 操作业务
  W->>S: API_cookie_or_JWT
  S->>N: eth_call_readonly
  W->>E: request_sign_via_bridge
  E->>U: approval_UI
  U->>E: confirm
  E-->>W: signature_or_rawTx
  W->>S: submit_signed_payload
  S->>N: eth_sendRawTransaction
```

### 3.3 组件关系图

```mermaid
flowchart TB
  subgraph client [UserDevice]
    EXT[Extension_Vault_Signer]
    WEB[Web_UI]
  end
  subgraph backend [Backend]
    API[HTTP_API]
    CHAIN[ChainGateway]
  end
  subgraph onchain [Blockchain]
    SC[SmartContracts]
  end
  WEB <-->|bridge_EIP1193_or_postMessage| EXT
  WEB -->|HTTPS| API
  API --> CHAIN
  CHAIN -->|JSON-RPC| SC
```

---

## 4. 四端职责与技术方案

### 4.1 浏览器插件（Extension）

#### 技术栈

**Plasmo**（MV3）、**React 19**、**TypeScript**、**UnoCSS**、**viem**、**bip39**；**ESLint** / **Prettier** / **stylelint**

#### 职责

密钥派生/导入、加密存储、**多钱包档案**切换、账户切换、签名（消息 / EIP-712 / EVM 交易 / TRON 消息与交易 / **BTC PSBT**）、连接授权

#### 产品定位

**离线扩展钱包**：密钥与签名在本地；不托管密钥到服务端。

#### DApp 兼容

**EVM**：**EIP-1193** provider（如 `window.ethereum`），JSON-RPC 风格；与自有域 **postMessage** 可并存。**Tron**（P2-4 Stage 1 已实现）：以 **`tronweb`** 为底层；MAIN 世界注入 **`window.tron`**（TIP-1193 `request` / `on` / `removeListener`）与 **`window.tronLink`** 兼容入口，另提供只做签名的 **`window.tronWeb`** 门面；**不**复用 `window.ethereum`。

#### 运行时

MV3：`background`（service worker）为消息枢纽；popup / side panel / tab / content script 仅通过统一 messaging

#### 存储

`chrome.storage.local` 存加密 vault；支持**多钱包档案**（P2-1：`web3_wallet_profiles_v1` 存档案索引与 `activeProfileId`，账户 / 站点会话按 `profileId` 逻辑隔离，不做独立 vault）。**TRON 站点授权独立存 `web3_wallet_tron_site_sessions_v1`**（P2-4，不复用 EVM `siteAuthSessions`）；TRON 审批挂起态存 `chrome.storage.session['web3_wallet_pending_tron_v1']`，只含交易 / 消息的待签字段与审批预览。**BTC 账户独立存 `web3_wallet_btc_accounts_bundle_v1`**（P2-5，`profileId` 隔离，只含公开地址与加密私钥密文）。可选密码派生密钥（PBKDF2/Argon2 等选型在实现阶段 ADR）。**解锁态仅存 background 进程内存**（不落盘），空闲 TTL 到期、手动锁定、**切换档案**、Service Worker 休眠或浏览器重启即清除；**TVM(Tron) 与 BTC 目前不做解锁缓存**，每次审批 / 签名都要求 vault 口令。

#### 密码学与链

**EVM**：`viem`（`mnemonicToAccount`、`signMessage`、`signTypedData`、交易序列化与签名）。**Tron**（P2-4 Stage 1）：**`tronweb`** 用于地址转换、TIP-191 / 旧式消息签名、交易签名与本地 `txCheck` / `deserializeTransaction`；扩展只签名、不代广播 Tron 交易。地址派生 BIP44 **`m/44'/195'/...`** 在 **`extension/web3`** 实现，与 **`vault`** 持久化解耦。**BTC**（P2-5 Stage 1）：**`bitcoinjs-lib`** + **`@bitcoinerlab/secp256k1`**，用于 P2WPKH 地址、WIF / 私钥解析、PSBT 校验 / 签名 / finalize；只返回 raw tx，**不广播**。

#### 多链（分期）

当前实现以 **EVM** 为主。**Tron**：DApp 连接、消息签名与交易签名 **Stage 1 已实现**（P2-4，仅主网；产品见 [PRODUCT-OVERVIEW.md](../product/PRODUCT-OVERVIEW.md) §A8），测试网 / 网络切换与更多 TronLink 旧式方法待后续。**BTC**：**P2-5 Stage 1 已实现**主网 P2WPKH 账户持有与本地 PSBT 签名（仅扩展页，不广播、无 DApp 注入）；广播 / 代广播与合规边界仍待 **D-3** 拍板。

#### 与 Web 集成

**路径 A（EVM）**：content script 注入 `window.ethereum`（EIP-1193）；**路径 A′（Tron）**：MAIN 世界注入 **`tron` / `tronLink` / `tronWeb` 生态约定**（与 Tron DApp 互操作，P2-4 Stage 1 已实现）。**路径 B**：自有域使用 `postMessage` + 扩展 ID 校验 + SDK；可并存

#### 当前代码基线

已有 **MV3 [background](../../apps/extension/src/background.ts)**（侧载 [serviceWorker.ts](../../apps/extension/src/extension/background/serviceWorker.ts)）；**隔离世界** [allUrls.ts](../../apps/extension/src/contents/allUrls.ts)、**MAIN 世界** [inpageEvm.ts](../../apps/extension/src/contents/inpageEvm.ts)（EIP-1193 / EIP-6963）与 [inpageTron.ts](../../apps/extension/src/contents/inpageTron.ts)（TIP-1193 / TronLink，P2-4）。

**bridge**：[handleBridgeMessage.ts](../../apps/extension/src/extension/utils/bridge/handleBridgeMessage.ts)；按功能分子目录 [`siteConnect/`](../../apps/extension/src/extension/utils/bridge/siteConnect/)、[`personalSign/`](../../apps/extension/src/extension/utils/bridge/personalSign/)、[`typedData/`](../../apps/extension/src/extension/utils/bridge/typedData/)、[`transaction/`](../../apps/extension/src/extension/utils/bridge/transaction/)、[`tron/`](../../apps/extension/src/extension/utils/bridge/tron/)（P2-4）。

**vault**：[utils/vault/](../../apps/extension/src/extension/utils/vault/)（加密账户包与 [signing.ts](../../apps/extension/src/extension/utils/vault/signing.ts)；**多钱包档案**索引 [profiles.ts](../../apps/extension/src/extension/utils/vault/profiles.ts) 与切换 / 删除编排 [profileLifecycle.ts](../../apps/extension/src/extension/utils/vault/profileLifecycle.ts)；会话级解锁 [unlockSession.ts](../../apps/extension/src/extension/utils/vault/unlockSession.ts) / TTL 设置 [unlockSettings.ts](../../apps/extension/src/extension/utils/vault/unlockSettings.ts)；**BTC 账户包与逐次解密签名** [btcRecord.ts](../../apps/extension/src/extension/utils/vault/btcRecord.ts) / [btcSigning.ts](../../apps/extension/src/extension/utils/vault/btcSigning.ts)）。

**web3**：[extension/web3/](../../apps/extension/src/extension/web3/)（HD 与 EVM/TVM/BTC 批量地址派生；TVM 交易校验 [tronTransaction.ts](../../apps/extension/src/extension/web3/tvm/tronTransaction.ts)、TronWeb 封装 [tronWeb.ts](../../apps/extension/src/extension/web3/tvm/tronWeb.ts)；BTC P2WPKH / WIF / PSBT [btcWallet.ts](../../apps/extension/src/extension/web3/btc/btcWallet.ts) / [btcPsbt.ts](../../apps/extension/src/extension/web3/btc/btcPsbt.ts)）。

**constants**：[extension/constants/](../../apps/extension/src/extension/constants/)（`~/constants`，批量上限等无依赖常量）。

**钱包 UI / 只读 RPC**：[walletUiState.ts](../../apps/extension/src/extension/utils/walletUi/walletUiState.ts)、[readonlyEvmRpc.ts](../../apps/extension/src/extension/utils/walletUi/readonlyEvmRpc.ts)、[customEvmChains.ts](../../apps/extension/src/extension/utils/walletUi/customEvmChains.ts)（自定义链存储 / URL 校验 / `eth_chainId` 探测）、[connectedSitesView.ts](../../apps/extension/src/extension/utils/walletUi/connectedSitesView.ts)（已连接站点搜索 / 分组 / CSV 导出）、[tronSiteSessions.ts](../../apps/extension/src/extension/utils/walletUi/tronSiteSessions.ts)（TRON 站点授权，P2-4）。

**弹窗 / 侧栏**：[popup.tsx](../../apps/extension/src/popup.tsx) 与 [sidepanel.tsx](../../apps/extension/src/sidepanel.tsx) 共用 [walletPanel.tsx](../../apps/extension/src/extension/ui/wallet/walletPanel.tsx)（含 [connectedSitesSection.tsx](../../apps/extension/src/extension/ui/wallet/sections/connectedSitesSection.tsx) 已连接网站搜索 / 分组 / 导出与断开，并单独展示 / 撤销 **TRON** 站点授权；全局设置 [globalSettingsView.tsx](../../apps/extension/src/extension/ui/wallet/views/globalSettingsView.tsx)：默认账户 / **工具栏打开方式** / **网络与自定义 RPC** / 交易提交方式 / 站点授权策略 / **账户解锁与自动锁定 TTL**；概览含「安全与使用指南」入口）。工具栏图标默认打开 **popup**；用户可在同一设置页切换为 **sidePanel** 模式（[interfaceMode.ts](../../apps/extension/src/extension/utils/walletUi/interfaceMode.ts)），Service Worker 启动时按当前设置同步动态 action popup 与 `sidePanel.setPanelBehavior`（侧栏模式需清空 popup）；网页右键菜单「打开侧边栏」始终可用。

**审批与账户 Tab**：[siteConnect](../../apps/extension/src/tabs/siteConnect.tsx)、[signPersonal](../../apps/extension/src/tabs/signPersonal.tsx)、[signTypedData](../../apps/extension/src/tabs/signTypedData.tsx)、[signSendTransaction](../../apps/extension/src/tabs/signSendTransaction.tsx)、[tronApproval](../../apps/extension/src/tabs/tronApproval.tsx)（TRON 连接 / 消息 / 交易共用，P2-4）；账户管理 [evmAccounts](../../apps/extension/src/tabs/evmAccounts.tsx)、[tvmAccounts](../../apps/extension/src/tabs/tvmAccounts.tsx)（TVM 生成 / 导入 / 列表，签名由 `tronApproval` 承接）、[btcAccounts](../../apps/extension/src/tabs/btcAccounts.tsx)（BTC 导入 / 生成 / 列表与 PSBT 本地签名，P2-5）；[generateAccounts](../../apps/extension/src/tabs/generateAccounts.tsx)（EVM / TVM / BTC 批量派生与导出）；[welcome](../../apps/extension/src/tabs/welcome.tsx)（首次安装 / 升级安全与使用指南）。

**安装 / 升级引导**：[onboarding.ts](../../apps/extension/src/extension/utils/extension/onboarding.ts) 在 `runtime.onInstalled` 的 `install` / `update` 事件打开引导页；同一版本只自动打开一次（`web3_wallet_onboarding_launch_v1` 只存版本号），安装前台、升级后台，侧栏可随时重开。

**EIP-1193（EVM）**：只读与账户类——`eth_chainId`、`net_version`、`eth_accounts`、`eth_requestAccounts`、`wallet_switchEthereumChain` / `wallet_addEthereumChain`（内置链 + 侧栏已配置自定义链；`wallet_addEthereumChain` 不自动落库未知链）、`eth_getBalance`、`eth_blockNumber`、`eth_sendRawTransaction`（后三者使用当前链 RPC）。

**消息 / 结构化签名**：**`personal_sign`**、**`eth_sign`**（内部等同 `personal_sign` 挂起路径）、**`eth_signTypedData` / `eth_signTypedData_v3` / `eth_signTypedData_v4`**（EIP-712）。账户处于 TTL 解锁态时，审批弹窗隐藏口令输入并复用 background 内存中的可签名账户；锁定 / 过期时恢复口令输入。

**交易**：**`eth_sendTransaction`**（口令或已解锁确认；返回哈希或已签名 RLP 由持久化 **`evmTxSubmitMode`** 决定）、**`eth_signTransaction`**（口令或已解锁确认；固定仅返回已签名 RLP）。

**BTC 本地签名（P2-5 Stage 1）**：[btcAccounts.tsx](../../apps/extension/src/tabs/btcAccounts.tsx) 支持压缩 WIF / 64 位十六进制私钥导入、本地生成主网 P2WPKH 账户与列表管理；生成的 WIF 只在内存中一次性展示。PSBT 预览由 [btcPsbt.ts](../../apps/extension/src/extension/web3/btc/btcPsbt.ts) 纯函数完成（不接触私钥），签名经 **`RUNTIME_MSG_BTC_SIGN_PSBT`** 交给 background，由 [btcSigning.ts](../../apps/extension/src/extension/utils/vault/btcSigning.ts) 逐次口令解密后调用 [btcPsbtSigning.ts](../../apps/extension/src/extension/utils/btc/btcPsbtSigning.ts)。校验要求：全部输入属于所选账户、每个输入带 `witnessUtxo`、无既有签名 / redeem / witness script、仅 `SIGHASH_ALL`、手续费为正、输入 / 输出各 ≤100；手续费 >10% 或 >0.01 BTC 时提示复核但不阻断。返回已 finalize 的 PSBT、raw tx 与 txid；**不广播**，也**不接入 DApp 注入**。

**TRON（P2-4 Stage 1）**：MAIN 世界 [inpageTron.ts](../../apps/extension/src/contents/inpageTron.ts) 暴露 `window.tron` / `window.tronLink` / `window.tronWeb`；请求经独立桥接方法 **`tron_request`**（`{ method, params }`）进入 background。支持 `eth_chainId`（固定 `0x2b6653dc`）、`eth_accounts`、`eth_requestAccounts`（返回 Base58 数组）、`tron_requestAccounts`（TronLink `{ code: 200 | 4000 | 4001 }`）、`tron_signMessage`（TIP-191）、`tron_signMessageV1`（旧式 `\x19TRON Signed Message:\n32` 头）、`tron_signTransaction`、`tron_disconnect`。连接 / 消息 / 交易共用 [tronApproval.tsx](../../apps/extension/src/tabs/tronApproval.tsx) 与 `chrome.storage.session['web3_wallet_pending_tron_v1']`。交易签名前由 [tronTransaction.ts](../../apps/extension/src/extension/web3/tvm/tronTransaction.ts) 校验 `raw_data` ↔ `raw_data_hex` ↔ `txID` 一致，审批预览只取 `raw_data_hex` 反解结果；仅支持单合约与 9 种白名单类型（转账 / 触发合约 / TRC-10 转账 / 冻结 / 解冻 / 代理 / 解代理 / 提取奖励 / 投票），拒绝附加签名、非 0 权限、`auths`、owner 不匹配、过期或未知类型。签名在 background 内按 `tvmSigning.ts` 逐次口令解密，**不缓存 TVM 明文账户**。

**挂起互斥**：EVM 连接、`personal_sign`/`eth_sign`、EIP-712、`eth_sendTransaction`/`eth_signTransaction` 与 **TRON 连接 / 消息 / 交易** **五类不得同时挂起**（见 [bridge/constants](../../apps/extension/src/extension/utils/bridge/constants.ts) 与 [tronBridge.ts](../../apps/extension/src/extension/utils/bridge/tron/tronBridge.ts)）。

**仍未实现或受限**：**TRON** 仅主网、无网络切换 / 测试网，无 `tron_signTypedData` 与 TVM 解锁缓存，TronLink 旧式方法只覆盖连接与三类签名；**BTC** Stage 1 仅主网 P2WPKH、仅扩展页 PSBT 签名（不广播、无 DApp 注入、无解锁缓存），其它脚本类型 / 测试网与广播 / 代广播需 **D-3** 拍板。**多钱包档案**已完成 P2-1 的逻辑隔离与侧栏管理，但**不含**引导式助记词创建 / 恢复、档案级独立口令与 DApp `accountsChanged` 广播。**自定义 RPC 链**已实现（P2-3），但仅限用户显式添加，DApp 不能自动新增。**会话解锁**已实现（P2-2），但只存在于 background 内存，切换档案、MV3 Service Worker 被回收或浏览器重启后即失效，不是跨会话持久解锁；**TVM 不适用该缓存**。**已连接站点搜索 / 分组 / 导出**已实现（P2-6），导出仅限公开站点元数据。**首次安装 / 升级引导与商店物料**已完成 P4-3（仓库侧；实际提交待公开链接与商店账号）。明细表见 [extension.md](./extension.md)「EIP-1193 当前能力」与「Tron DApp」。

#### 开发态可观测性（扩展日志索引）

实现入口：[extensionLog.ts](../../apps/extension/src/extension/utils/extensionLog.ts)（`extLogDebug` / `extLogInfo` / `extLogWarn`）。**生产构建**（`NODE_ENV === 'production'`）下静默。

安全边界（禁止记录口令、助记词、私钥、待签原文等）与 [web3-security.md](../../.opencode/rules/web3-security.md)、[extension.md](./extension.md) 一致。

| 控制台上下文                     | 如何打开                                                  |
| -------------------------------- | --------------------------------------------------------- |
| **Service Worker**（background） | `chrome://extensions` → 扩展 → **Service worker**         |
| **隔离内容脚本**                 | 页面 **DevTools** → 选扩展 **content script** 上下文      |
| **MAIN 世界 inpage**             | 页面 DevTools → 扩展 **inpage** / 对应 frame              |
| **扩展页 UI**（侧栏、popup 等）  | 扩展页 **右键检查** 或 `chrome-extension://…` 的 DevTools |

**Service Worker 典型前缀（节选）**（分号分隔便于检索）：

`bridge_in` / `bridge_out` / `bridge_dispatch` / `bridge_throw`；`bridge_handler_reject`；`site_connect_blocked` / `site_connect_deferred`；`personal_sign_blocked` / `typed_data_sign_blocked`；`personal_sign_deferred` / `typed_data_sign_deferred`；`send_transaction_deferred`（含 `pendingTxRpcMethod`）；

`runtime_*`（批准/拒绝挂起）；`sw_lifecycle`；`tab_sessions_revoked`；`side_panel_open` / `side_panel_open_failed`；`connect_approval_address`；`readonly_rpc_error`；`custom_chain_coerce`；`site_session`；`wallet_chain_set`；

`vault_bundle_coerce` / `btc_vault_bundle_coerce`；`wallet_ui_pruned`；`resolve_*` / `reject_*`（含 `tab_send_failed`）；`approval_popup_*` / `approval_popup_create_failed`

**隔离内容脚本**：`cs_bridge_*`（[`allUrls.ts`](../../apps/extension/src/contents/allUrls.ts)）

**MAIN 世界 inpage**：`inpage_bridge_*`（[`inpageEvm.ts`](../../apps/extension/src/contents/inpageEvm.ts)）

**扩展页 UI**：`panel_approve_site_connect` / `panel_reject_site_connect`；`panel_action`；`tab_*`（独立审批窗口）

完整字段与策略说明以源码注释及 [extension.md](./extension.md) 开发日志小节为准；上表与列表仅作**按上下文检索**的索引。

### 4.2 Web 端

| 维度           | 方案要点                                                                                                                                                                        |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 技术栈         | **Next.js（App Router）**、TypeScript、React、**viem**、**TanStack Query**                                                                                                      |
| 职责           | 展示插件提供的地址/链；拉取服务端业务与链上解释数据；发起需签名的操作并收集签名结果上送                                                                                         |
| 多链与批量查询 | 支持 **EVM / Tron / BTC** 相关视图（具体以服务端能力为准）；**批量地址信息查询**由 Web 提交列表、展示聚合结果（见 [PRODUCT-OVERVIEW.md](../product/PRODUCT-OVERVIEW.md) §A4）。 |
| 与插件         | 检测扩展、请求连接、订阅账户/链变更、调用签名方法（封装在 bridge SDK 中）                                                                                                       |
| 与服务端       | 以 **REST**（Fastify）为主；鉴权推荐 **SIWE 或自定义 challenge + `personal_sign`** 绑定地址后会话                                                                               |
| 状态           | **TanStack Query** 处理服务端状态；链上只读优先经服务端代理以降低 CORS 与密钥暴露                                                                                               |

### 4.3 服务端

| 维度   | 方案要点                                                                                                                                                                                                                            |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 技术栈 | **Node.js + TypeScript + Fastify**；需要持久化时 **Drizzle** 或 **Prisma** 二选一（首版可无 DB）                                                                                                                                    |
| 职责   | 用户会话、业务 CRUD、链上只读聚合、接收**已签名**交易并广播、（可选）监听事件更新业务状态                                                                                                                                           |
| 链访问 | 按 **chainFamily**（如 `evm` / `tron` / `btc`）路由：EVM 使用 JSON-RPC；**Tron** 使用 HTTP API（如 TronGrid）；**BTC** 使用 Esplora、自建节点等。实现 **ChainGateway** 扩展；提供**批量地址查询** API（限流、缓存、单次条数上限）。 |
| 安全   | 速率限制、认证、审计日志；**禁止**日志打印完整签名载荷中的敏感组合（按合规要求裁剪）                                                                                                                                                |
| 可选   | 消息队列 + worker 做确认数等待；索引器同步合约事件                                                                                                                                                                                  |

### 4.4 智能合约

| 维度   | 方案要点                                                                                                                       |
| ------ | ------------------------------------------------------------------------------------------------------------------------------ |
| 技术栈 | **Foundry**（`forge` / `anvil` / `cast`）；Solidity **0.8.x**，编译器补丁版本在 `foundry.toml` 锁死                            |
| 职责   | 链上状态机与权限（owner、role、pause 等按业务定）                                                                              |
| 工程化 | 单包 `packages/contracts`：源码、测试、部署脚本；构建产出 **ABI + 部署地址表**（按 `chainId`）                                 |
| 范围   | **可编程链**（当前以 **EVM** 为主）；**BTC 不纳入**；**Tron** 若上合约需单独 ADR 与目录/配置策略。                             |
| 消费方 | Web 用 ABI 编码调用数据（或由服务端返回 calldata）；插件侧主要关注交易字段与人类可读解析（可复用 `viem` `decodeFunctionData`） |

---

## 5. 接口与契约（概要规格）

以下为**语义级**约定；具体 TypeScript 类型放在 `packages/shared`。

### 5.1 扩展内部 / 扩展 ↔ Web（Bridge）

建议统一信封（示例字段名）：

- `id`：请求关联 ID
- `method`：如 `connect` | `disconnect` | `eth_accounts` | `signMessage` | `signTypedData` | `signTransaction` | `sendTransaction`（若走 EIP-1193）；TRON 使用独立方法 **`tron_request`**，其 `params` 为 `{ method, params }`（`method` 取 `eth_chainId` / `eth_accounts` / `eth_requestAccounts` / `tron_requestAccounts` / `tron_signMessage` / `tron_signMessageV1` / `tron_signTransaction` / `tron_disconnect`），**不**复用 `eip1193_request`
- `params`：方法参数（链 ID、raw 交易、typed data 等）
- `error`：`code` + `message`（与 EIP-1193 错误风格对齐便于 Web 处理）

**TRON 返回约定**：`eth_requestAccounts` 返回 Base58 `string[]`；`tron_requestAccounts` 返回 `{ code }`（`200` 已授权 / `4000` 并发挂起 / `4001` 拒绝）；消息签名返回 `{ signature }`；交易签名返回签名后的完整交易对象（含 `signature` 数组）。网页侧 `window.tronLink.request` 会为签名结果补 `{ code: 200 }`。

**约束**：响应中不得包含 `privateKey`、`mnemonic`；仅 `address`、`signature`、`rawTransaction` 等。

**可观测性（扩展）**：开发态 `extLog*` 消息前缀与控制台上下文对照见 **§4.1「开发态可观测性（扩展日志索引）」**；实现入口 `apps/extension/src/extension/utils/extensionLog.ts`。

### 5.2 Web ↔ 服务端（HTTP）

以下为资源语义；已实现路径以 `/api/v1/*` 为准，规划项单独标注。

- **Auth（MVP 已实现，P4-5 Cookie 化）**：
  - `POST /api/v1/auth/challenge` → 服务端生成一次性 SIWE 风格消息（5 分钟过期）。
  - `POST /api/v1/auth/verify` → 提交地址 + `personal_sign` 签名。带 `Origin` 的浏览器请求写入 **HttpOnly Cookie**（24 小时）并返回 `csrfToken`，不回传 sessionToken；无 `Origin` 的 API 客户端仍签发 **Bearer token**。
  - `GET /api/v1/auth/me` → 当前会话地址 / chainId / 过期时间；Cookie 会话额外返回 `csrfToken`。
  - `POST /api/v1/auth/logout` → 注销会话（幂等）；Cookie 会话要求 `x-csrf-token`。
  - challenge 存于进程内存；会话默认文件持久化（`SERVER_SESSION_STORE=file`，生产默认），服务重启不丢；Web 不再使用 `sessionStorage`。CORS 使用 `SERVER_CORS_ORIGINS` 白名单并允许凭据；challenge / verify 按 IP 限流。多实例会话共享与 Web CSP 仍待后续项。
- **交易广播（MVP 已实现，EVM only）**：
  - `POST /api/v1/tx/broadcast` → JSON `{ chainId, signedTransaction }`；要求 Cookie 会话 + `x-csrf-token`（或 Bearer 会话）；校验 raw tx 的 `chainId`、签名者地址与 `SERVER_RPC_URL` 的 `eth_chainId`，再调用 `eth_sendRawTransaction`。按会话地址 + 来源 IP 双维度限流（`SERVER_TX_RATE_LIMIT_PER_MINUTE`，默认 10 次/分钟），超限返回 429 / `retry-after` 并记录 `tx_broadcast` 指标。
- **统一多链余额查询（P1 已实现）**：
  - `POST /api/v1/balances/query` → JSON 可选 `evm`（`chainId` / `addresses` / `includeTokens`）、`tron`（`addresses` / `includeTokens`）、`btc`（`addresses`）三组，至少一组；每组 **1–20** 个地址。三组**并行**执行，单条链失败写入 `errors[]`，单地址失败保留在行内 `error`，不阻断其它结果；响应含 `requestId`、`partial`、`durationMs`、`auth` 与各链结果。Web 正式页按链拆分路由，每页只传当前链一个 group；统一 API 仍支持三组同时查询。
  - 鉴权**可选**：无会话为匿名；有效 Cookie / Bearer 会话标记 `auth: "session"`；无效 Bearer 返回 `401 unauthorized`，过期 Cookie 会被清除并按匿名继续。本接口只读，不要求 CSRF 头。默认限流 **匿名 30 次/分钟/IP、登录 120 次/分钟/会话**，响应带 `x-ratelimit-*`；超限返回 `429 rate_limited` 与 `retryAfterMs`。
  - 结果缓存键为「链 + 地址集合 + 选项」，默认**新鲜 15s、过期保留 5min**；上游失败时可回退 `stale` 并在 `meta.cached` / `meta.stale` / `meta.cacheAgeMs` 标记。
  - EVM 原生余额仍为 **RPC 优先、Etherscan 兜底**；ERC-20 仍为 **Etherscan-only**，服务端 token 缓存默认新鲜 60s / stale 30min，不可达时行内返回 `etherscan_unreachable`（含冷却提示），不中断原生余额。
  - `GET /api/v1/balances/status` → 返回每链地址上限、缓存 TTL、匿名 / 登录限额与上游配置（RPC / Etherscan / Tron Key / BTC 自定义端点，以及 Etherscan 冷却剩余时间）；不含密钥。
  - 原分链端点（`/api/v1/evm/explorer/*`、`/api/v1/tron/explorer/*`、`/api/v1/btc/explorer/*`）保留，用于单链调试与兼容。
- **运维指标（P4-4 已实现，非业务 API）**：`GET /metrics` 返回 Prometheus text（0.0.4）；仅 `SERVER_METRICS_TOKEN` 非空时启用，要求 `Authorization: Bearer <token>`，未配置返回 404。覆盖 HTTP 请求 / 4xx / 5xx / 耗时、本地限流拒绝，以及 RPC / Etherscan / TronGrid / Esplora 的成功 / 失败 / 上游限流 / 最近成败时间戳 / Etherscan 冷却；标签只含路由模板与上游名，不含地址、URL、API Key 或请求体。指标为进程内存、单实例，多实例按 Prometheus `instance` 聚合。
- 业务资源：`/api/v1/...` 按领域再分。
- **EVM 链网关（已实现）**：
  - `POST /api/v1/evm/rpc`：向 `SERVER_RPC_URL` 转发 JSON-RPC（**只读方法白名单**，批量请求最多 10 条）。`eth_sendRawTransaction` 已被白名单拒绝，单笔 / 批量均不消耗上游；已签名交易必须走 `/api/v1/tx/broadcast`。
  - `GET /api/v1/evm/explorer/native-balance?address=&chainId=`：单地址原生币余额。配置 `SERVER_RPC_URL` 时**优先**经 RPC `eth_getBalance`（先校验 `eth_chainId` 与请求一致）；否则 / RPC 不可用时回退 **Etherscan V2**（[balance](https://docs.etherscan.io/api-reference/endpoint/balance)）。响应含 `source: "rpc" | "etherscan"`。
  - `POST /api/v1/evm/explorer/native-balances`：JSON `{ chainId, addresses }`，最多 **20** 个地址；数据源选择同上（RPC 批量走单次 JSON-RPC batch，Etherscan 走逗号分隔 `balance`），响应含 `source`。
  - `POST /api/v1/evm/explorer/address-token-balances`：JSON `{ chainId, addresses, page?, offset? }`，每地址调用 [addresstokenbalance](https://docs.etherscan.io/api-reference/endpoint/addresstokenbalance)（**PRO**、供应商侧约 **2 次/秒**）；服务端**串行**并可用 `ETHERSCAN_PRO_MIN_INTERVAL_MS` 节流。该能力**仅依赖 Etherscan**；网络不可达时返回 `etherscan_unreachable`，并在 60s 内短路重试。统一查询会缓存 token 持仓（新鲜 60s / stale 30min）并支持在不可达时回退旧缓存；`ETHERSCAN_API_URL` 可指向自建 / 受控代理。
  - `POST /api/v1/evm/balance-reader/query`：JSON `{ chainId, addresses, tokenAddresses? }`，经 **`SERVER_RPC_URL`** 对已部署的 **`BalanceBatchReader.getBalances`** 做 **`eth_call`**。
    - 返回 **`nativeBalances`**：各地址 **`address.balance`**（链原生币 wei）。
    - **`tokenAddresses`**：ERC-20 列表（默认 `[]` 则仅返回原生）；代币格仅 **`ok` + `balanceRaw`**（失败时 `ok=false` 且 `balanceRaw` 为 `0`）。
    - Reader 地址：**`EVM_BALANCE_READER_ADDRESSES_JSON`**；**限额**：代币 **≤10**；仅原生时地址 **≤300**；带代币时地址 **≤ min(200, ⌊1000/代币数⌋)**（见 `@plugin/shared` `evmBalanceReaderQueryRequestSchema` 与常量）。
    - 合约另提供原子化 **`getNativeBalances` / `getErc20Balances` / `getAllowances(token,spender,holders)`**（当前 HTTP 未封装 allowance，可自行 `eth_call`）。
  - `POST /api/v1/evm/batch-sender/build`：JSON（`kind: 'eth' | 'erc20_transferFrom'`），返回 `{ to, data, valueWei }` 供扩展/前端签名并广播（非托管）。合约地址由 `EVM_BATCH_SENDER_ADDRESSES_JSON` 提供；ERC-20 模式下用户需先对合约 `approve` 足够额度，随后调用 `BatchSender.batchSendErc20TransferFrom`。
  - **链上**：[`BatchCollector`](../../packages/contracts/src/evm/BatchCollector.sol) 提供 **`collectErc20Batch`**（多源地址 `approve` 后归集 ERC-20 至同一 `to`）；**原生 ETH** 无法在一笔调用中从多个 EOA 无签名批量「拉取」，与 ERC-20 `transferFrom` 不同（见合约 NatSpec）。当前仓库**未**提供对应 HTTP `build` 路由，可按 `batch-sender` 方式扩展。
  - `GET /api/v1/evm/status`：是否已配置 RPC / Etherscan / **至少一条合法 balance reader 映射**（布尔字段 `balanceReaderConfigured`，不含密钥与具体地址）。
  - **Tron 链网关（已实现，数据源 TronGrid）**：
    - `GET /api/v1/tron/explorer/account?address=T...`：单地址 **TRX 余额（sun）** 与 **TRC-20 持仓（原始数量）**（[TronGrid accounts](https://developers.tron.network/reference/getaccount)）；服务端校验 **base58check** 地址。
    - `POST /api/v1/tron/explorer/accounts`：JSON `{ addresses }`，最多 **20** 个地址；服务端**按地址串行**调用 TronGrid 并以 `SERVER_TRON_MIN_INTERVAL_MS`（默认 250）节流；单地址上游失败（如公共额度 429）以条目内 `error` 返回（不中断整批）。
    - `GET /api/v1/tron/status`：Tron API Key 是否配置与批量串行间隔（`apiKeyConfigured`、`minIntervalMs`；不含密钥）。
  - **BTC 链网关（已实现，数据源 Esplora）**：
    - `GET /api/v1/btc/explorer/address?address=...`：单地址**已确认余额**（sat）、**内存池净变化**与已确认交易数（[Esplora API](https://github.com/Blockstream/esplora/blob/master/API.md)）；服务端校验**比特币主网地址**（P2PKH / P2SH / SegWit v0 / Taproot）。
    - `POST /api/v1/btc/explorer/addresses`：JSON `{ addresses }`，最多 **20** 个地址；服务端**按地址串行**调用 Esplora 并以 `SERVER_BTC_MIN_INTERVAL_MS`（默认 250）节流；单地址上游失败以条目内 `error` 返回（不中断整批）。
    - `GET /api/v1/btc/status`：自定义端点是否配置与批量串行间隔（`apiUrlConfigured`、`minIntervalMs`）。

### 5.3 服务端 ↔ 链

- **EVM**：标准 **JSON-RPC**（托管节点 URL，经服务端转发）；索引类查询（如按地址聚合、多链统一 key）可接 **[Etherscan API V2](https://docs.etherscan.io/introduction)** 等浏览器 API，与 RPC 互补。
- **Tron / BTC**：各用官方或托管 **HTTP API**（如 TronGrid、Esplora）；不引入额外专有协议除非有运维需求。

### 5.4 配置项（环境变量示例）

| 变量                                          | 用途                                                                                                                                                                               |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_CHAIN_ID`                        | Web 默认链                                                                                                                                                                         |
| `NEXT_PUBLIC_RPC_URL`                         | （可选）浏览器侧只读；慎用，多数只读走服务端                                                                                                                                       |
| `SERVER_PORT` / `SERVER_HOST`                 | Fastify 监听；默认 `8787`、`127.0.0.1`（仅本机）；需局域网监听时用 `0.0.0.0`                                                                                                       |
| `SERVER_SWAGGER`                              | （可选）`0` / `false` 时，**即使非 production** 也不注册 OpenAPI / Swagger UI；默认在非 production 启用 `GET /documentation`、`GET /documentation/json`                            |
| `LOG_FILE` / `LOG_TO_FILE`                    | 服务端文件日志（每行 JSON）；默认相对运行目录 `logs/server.log`；`LOG_TO_FILE=0` 关闭                                                                                              |
| `LOG_LEVEL` / `LOG_PRETTY`                    | Pino 级别；`LOG_PRETTY` 控制开发态控制台是否 pino-pretty                                                                                                                           |
| `SERVER_CORS_ORIGINS`                         | Web 跨域白名单（逗号分隔完整 Origin）；开发默认 `http://localhost:3000,http://127.0.0.1:3000`，生产必须显式配置；不支持 `*`                                                        |
| `SERVER_TRUST_PROXY`                          | `1` / `true` 时信任反向代理的 `X-Forwarded-For` 作为限流 IP；默认关闭，仅可信代理后开启                                                                                            |
| `SERVER_METRICS_TOKEN`                        | （可选）非空时启用 `GET /metrics`（Prometheus text）；请求需 `Authorization: Bearer <token>`；未配置返回 404；勿提交仓库                                                           |
| `SERVER_RPC_URL`                              | 服务端 EVM JSON-RPC（`POST /api/v1/evm/rpc` 上游）；配置后也作为**原生余额**首选数据源（`eth_chainId` 必须与请求链一致，否则回退 Etherscan）                                       |
| `ETHERSCAN_API_KEY`                           | [Etherscan API V2](https://docs.etherscan.io/introduction) 密钥（勿提交仓库；仅服务端使用）                                                                                        |
| `ETHERSCAN_API_URL`                           | （可选）V2 API 根地址，默认 `https://api.etherscan.io/v2/api`；网络不可达时可指向自建 / 受控代理                                                                                   |
| `ETHERSCAN_PRO_MIN_INTERVAL_MS`               | （可选）多地址 `addresstokenbalance` 串行间隔（毫秒），默认 `550`                                                                                                                  |
| `ETHERSCAN_TOKEN_CACHE_TTL_MS`                | （可选）ERC-20 持仓缓存新鲜期（毫秒），默认 `60000`                                                                                                                                |
| `ETHERSCAN_TOKEN_STALE_TTL_MS`                | （可选）ERC-20 持仓过期保留期（毫秒），默认 `1800000`；Etherscan 不可达时回退 stale                                                                                                |
| `EVM_BALANCE_READER_ADDRESSES_JSON`           | （可选）`BalanceBatchReader` 部署地址，JSON：`{"1":"0x...","11155111":"0x..."}`（键为十进制 `chainId`）；与 `POST /api/v1/evm/balance-reader/query` 及 `SERVER_RPC_URL` 目标链一致 |
| `EVM_BATCH_SENDER_ADDRESSES_JSON`             | （可选）`BatchSender` 部署地址，JSON：`{"1":"0x...","11155111":"0x..."}`（键为十进制 `chainId`）；与 `POST /api/v1/evm/batch-sender/build` 的 `chainId` 一致                       |
| `SERVER_TRON_API_URL` / `SERVER_TRON_API_KEY` | [TronGrid](https://developers.tron.network/) 根地址（默认 `https://api.trongrid.io`）与 API Key（勿提交仓库；仅服务端使用）                                                        |
| `SERVER_TRON_MIN_INTERVAL_MS`                 | （可选）Tron 批量地址查询的串行间隔（毫秒），默认 `250`                                                                                                                            |
| `SERVER_BTC_API_URL`                          | （可选）[Esplora](https://github.com/Blockstream/esplora/blob/master/API.md) API 根地址，默认 `https://blockstream.info/api`（只读；无需 Key）                                     |
| `SERVER_BTC_MIN_INTERVAL_MS`                  | （可选）BTC 批量地址查询的串行间隔（毫秒），默认 `250`                                                                                                                             |
| `SERVER_BALANCE_CACHE_TTL_MS`                 | （可选）统一余额查询结果新鲜期（毫秒），默认 `15000`                                                                                                                               |
| `SERVER_BALANCE_STALE_TTL_MS`                 | （可选）统一余额查询结果过期保留期（毫秒），默认 `300000`；上游失败时回退 stale                                                                                                    |
| `SERVER_BALANCE_RATE_LIMIT_PER_MINUTE`        | （可选）匿名查询限额（次/分钟/IP），默认 `30`                                                                                                                                      |
| `SERVER_BALANCE_AUTH_RATE_LIMIT_PER_MINUTE`   | （可选）登录会话查询限额（次/分钟/会话），默认 `120`                                                                                                                               |
| `SERVER_AUTH_RATE_LIMIT_PER_MINUTE`           | （可选）auth challenge / verify 每 IP 限额（次/分钟），默认 `20`                                                                                                                   |
| `SERVER_TX_RATE_LIMIT_PER_MINUTE`             | （可选）交易广播限额（次/分钟），会话地址与来源 IP 两个维度均适用，默认 `10`；未配置时使用默认值，无需新增必填配置                                                                 |
| `CONTRACT_ADDRESSES_JSON` 或分键              | 各 `chainId` 下合约地址                                                                                                                                                            |
| `SESSION_SECRET`                              | CSRF token HMAC 密钥；生产**必填**（缺失启动失败），开发使用进程级随机 fallback                                                                                                    |
| `SERVER_SESSION_STORE`                        | 会话存储：`memory` / `file`；开发默认 `memory`，生产默认 `file`                                                                                                                    |
| `SERVER_SESSION_FILE`                         | 文件模式路径，默认 `logs/sessions.json`（相对服务端运行目录）；多实例不可共用本地文件                                                                                              |
| `SERVER_COOKIE_SAMESITE`                      | 会话 Cookie `SameSite`：`lax`（默认）/ `strict` / `none`；跨站部署用 `none`                                                                                                        |
| `SERVER_COOKIE_SECURE`                        | 会话 Cookie `Secure`；开发默认 `false`，生产默认 `true`；`SameSite=None` 时必须开启                                                                                                |

服务端启动时自动加载 `.env`：优先当前工作目录，其次仓库根（`pnpm dev:server` 的 cwd 为 `apps/server`）；使用 Node 内置 `process.loadEnvFile`，**已存在的进程环境变量优先**，不覆盖 CI / 生产注入。`.env` 勿提交仓库。

---

## 6. 安全模型摘要

| 威胁                 | 缓解                                                                                                                                                                                                         |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 恶意网页冒充 bridge  | origin 白名单、扩展 ID 校验、challenge-nonce                                                                                                                                                                 |
| 恶意站点跨域读取 API | 服务端 `SERVER_CORS_ORIGINS` 白名单；auth 路由对非白名单 `Origin` 返回 403                                                                                                                                   |
| 日志泄露敏感数据     | Pino redaction；access log 只记录路由模板；不记录 raw tx / token / 地址查询串                                                                                                                                |
| 会话 token 泄露      | 32 字节随机 token，服务端仅存 SHA-256 摘要；浏览器写 HttpOnly Cookie；auth 响应 `no-store`                                                                                                                   |
| CSRF                 | Cookie 会话写操作要求 `x-csrf-token`（HMAC 绑定 sessionToken）；`SameSite` 默认 Lax；CORS 白名单                                                                                                             |
| 暴力 / 资源滥用      | 余额按 IP / 会话限流；auth challenge / verify 按 IP 限流；固定窗口 + 桶上限                                                                                                                                  |
| 代理伪造客户端 IP    | `SERVER_TRUST_PROXY` 默认关闭；仅可信反向代理后开启                                                                                                                                                          |
| XSS 窃取会话         | Cookie 为 HttpOnly，XSS 不能直接读 token；仍需补 Web CSP 并减少内联脚本                                                                                                                                      |
| 扩展权限过大         | `host_permissions` 最小化；按需申请                                                                                                                                                                          |
| 钓鱼签名             | 签名 UI 展示解码后的合约、函数、金额、收款地址；高危操作二次确认；TRON 交易以 `raw_data_hex` 反解预览并强制 `txCheck`                                                                                        |
| BTC PSBT 误签 / 高费 | 仅接受全部输入属于所选账户的 PSBT；强制 `witnessUtxo`、无既有签名、仅 `SIGHASH_ALL`、输入 / 输出各 ≤100 与正手续费；预览逐项展示输入 / 输出 / 手续费，高手续费提示复核；签名前再次校验，每次口令解密且不广播 |
| 服务端误用私钥       | 架构上服务端不持有用户私钥；代码审查与密钥管理仅针对服务账户                                                                                                                                                 |
| 依赖供应链漏洞       | Next / Fastify / `@fastify/*` 升级；`pnpm.overrides` 锁定修复版本；`pnpm audit --prod` 0 漏洞                                                                                                                |

> **当前登录会话（P4-5）**：Web 使用 HttpOnly Cookie，页面只在内存保存 `/auth/me` 返回的 CSRF token；同站跨端口联调默认 `SameSite=Lax`，跨站部署需 `SameSite=None` + `Secure` + HTTPS。服务端会话默认文件持久化，单实例重启不丢；多实例共享与 Web CSP 仍待后续项（见 [BACKLOG.md](./BACKLOG.md) 与 [security.md](./security.md)）。

---

## 7. 仓库与工程结构（目标态）

建议 **pnpm monorepo**（与现有扩展一致）：

- 浏览器插件目录为 `apps/extension/`（pnpm workspace 包名仍为 `web3-wallet`）
- `apps/web`
- `apps/server`
- `packages/contracts`
- `packages/shared`（Zod schema + TS 类型 + 错误码）
- `docs/engineering/TECHNICAL-SOLUTION.md`（本文件）

CI 最低集：`shared` / `web` / `server` typecheck + lint；`server` 集成测试；`contracts` test；`extension` `plasmo build`。

---

## 8. 实施路线图（阶段与交付物）

### 阶段 0：仓库与协作基础（约 1 周）

- 建立 workspace、`shared` 契约初稿、根 README 与 `.env.example`
- 技术方案正文：**以本文件为仓库规范副本**（已完成）

### 阶段 1：插件核心（约 2–4 周）

- 在 **Plasmo + React + viem** 栈上交付：Vault、background 消息总线、签名与审批 UI、EIP-1193 或 postMessage 桥接其一可演示 E2E

### 阶段 2：Web（约 2–3 周）

- 连接插件、登录绑定地址、调用服务端 API、完成一次「签名 → 服务端广播」闭环（MVP 已在 `/account` 落地；正式业务门户待迭代）

### 阶段 3：服务端（约 2–4 周）

- 基于 **Fastify** 实现 Auth、ChainGateway、业务 API 骨架；测试网配置（Auth + tx 广播 MVP、统一余额查询 / 进程内限流与缓存已落地；会话已支持文件持久化，多实例共享待补）

### 阶段 4：合约（持续）

- **Foundry** 工具链、测试、部署脚本；ABI / 地址注入 `shared`

### 阶段 5：质量与发布（持续）

- E2E（Web 关键路径已完成 P4-1 Web 阶段，扩展阶段 1 的 E2E-1～E2E-4 已通过；Linux CI / xvfb 与手工回归仍待补）、商店实际提交与运维监控；安全自检首轮已完成（[security.md](./security.md)），Cookie / CSRF / 文件持久化已由 P4-5 落地，安装 / 升级引导与商店物料已由 P4-3 落地（实际提交待发布账号），Prometheus 指标已由 P4-4 落地；Web CSP 与多实例共享限流 / 缓存 / 会话仍待补

**依赖顺序**：阶段 0 → 阶段 1 →（阶段 4 最小合约 + 阶段 3 读链可并行）→ 阶段 2 全链路 → 迭代扩展。

---

## 9. 开放决策（记入修订记录）

**已定栈**见 §1.3 与 §4.1–§4.4；变更时更新 §0 修订记录。

以下仍在实现前或联调前拍板，并在 §0 留痕：

- **Web 与插件桥接**：默认 **EIP-1193 与 postMessage 双轨并存**；若裁剪范围须在 §0 留痕
- **EVM 目标链**：`CHAIN_ID`、测试网/主网及 **RPC 供应商**（或自建节点）
- **自定义 RPC 链（P2-3，已定）**：仅允许用户在扩展侧栏显式添加（最多 20 个），内置链不可覆盖；新增 / 修改 RPC 时校验 `eth_chainId`；RPC URL 仅 HTTPS 或 `localhost` / `127.0.0.1` HTTP，禁止内嵌凭据 / fragment；配置只存扩展本机 `chrome.storage.local`。`wallet_switchEthereumChain` 可切到已配置自定义链；`wallet_addEthereumChain` 不自动落库未知链（DApp 的 `rpcUrls` 不作为信任来源，返回 4902）。自定义 RPC 可观察公开地址与广播交易，属用户信任决策，不能替代节点诚实性保证。
- **Tron（P2-4 Stage 1，已定）**：插件 DApp 链库固定 **`tronweb`**；注入面为 `window.tron`（TIP-1193）+ `window.tronLink` + 只签名 `window.tronWeb`，与 EVM 分轨。**Stage 1 仅主网**（`0x2b6653dc`），不提供测试网 / 网络切换；站点授权独立存 `chrome.storage.local['web3_wallet_tron_site_sessions_v1']`，审批挂起存 `chrome.storage.session['web3_wallet_pending_tron_v1']`。连接 / 消息 / 交易与四类 EVM 挂起五者互斥。消息支持 TIP-191 与旧式 `\x19TRON Signed Message:\n32`；交易只签本地校验通过的 9 种合约类型，审批预览以 `raw_data_hex` 反解为准。**TVM 不做解锁缓存**，每次审批都要求 vault 口令。网络 / API 供应商与 Key 策略（测试网、TronGrid 等）仍待后续联调拍板；`tron_signTypedData` 与 TronLink 其余旧式方法未做。
- **BTC（P2-5 Stage 1，已定）**：扩展持有**主网 P2WPKH**（`bc1q…`）账户，支持压缩 WIF / 64 位十六进制私钥导入与本地生成；账户密文存 `chrome.storage.local['web3_wallet_btc_accounts_bundle_v1']`，按 `profileId` 隔离。签名格式为 **PSBT**（base64），预览与签名均要求全部输入属于所选账户、每个输入带 `witnessUtxo`、无既有签名 / redeem / witness script、仅 `SIGHASH_ALL`、手续费为正、输入 / 输出各 ≤100；高手续费（>10% 或 >0.01 BTC）只提示不阻断。签名经 `RUNTIME_MSG_BTC_SIGN_PSBT` 在 background **逐次口令解密**，返回最终 PSBT / raw tx / txid；**不广播、不做 DApp 注入、不做 BTC 解锁缓存**。区块数据源仍为 **Esplora**（默认 Blockstream 公共实例，`SERVER_BTC_API_URL` 可切换自建 / 其它实例）；是否提供**代广播**及合规边界仍待 **D-3** 拍板。
- **Auth 会话**：P4-5 已完成 HttpOnly Cookie + CSRF + 单实例文件持久化；仍待决定 **Redis / DB 多实例共享**、Web CSP 与 cross-site Cookie 的最终部署拓扑（后续）。
- **扩展解锁态（P2-2，已定）**：解密后的可签名账户只放 **background 内存**；按 `profileId:address` 隔离；空闲 TTL 默认 15 分钟，可配 1–120 分钟；成功签名 / 广播后重新计时；支持手动锁定全部；**切换 / 删除档案时全部清除**；不持久化到 `chrome.storage` / `chrome.storage.session`。MV3 Service Worker 被回收、浏览器重启或扩展重载后需重新输入口令；后续若要求跨 Service Worker 存活，需单独评估非导出密钥封装方案，不能直接落盘明文/口令。
- **多钱包档案（P2-1，已定）**：逻辑隔离，不做独立 vault / seed 表。`web3_wallet_profiles_v1` 保存档案元数据与 `activeProfileId`（默认档案 ID 固定为 `default`，旧数据缺省归入）；EVM / TVM 账户与站点会话记录增加可选 `profileId`。档案名 1–32 字符且不区分大小写唯一，最多 10 个档案、每档案最多 50 个账户。切换只改活动档案并清空 background 解锁缓存；其他档案的站点会话保留但不可见，`eth_accounts` 只返回当前档案。删除档案同时删除其账户与会话；活动档案删除后切到最近使用的其他档案，且至少保留一个档案。P2-1 不提供引导式助记词创建 / 恢复、档案级独立口令或 `accountsChanged` 广播。
- **已连接站点搜索 / 分组 / 导出（P2-6，已定）**：视图数据仅来自 `siteAuthSessions`；搜索匹配 origin / 公开地址；分组支持暴露地址与授权范围。CSV 导出只包含 origin、公开 EVM 地址、授权范围、标签页 ID 与过期时间，不包含私钥、助记词、口令、RPC URL 等配置，并对公式起始字符做转义。
- **首次安装 / 升级引导（P4-3，已定）**：`runtime.onInstalled` 的 `install` / `update` 打开 `tabs/welcome.html`；同版本只自动打开一次，状态键 `web3_wallet_onboarding_launch_v1` 只存最近版本号，不接触账户或密钥。安装前台打开、升级后台打开，侧栏「安全与使用指南」常驻。商店隐私政策与支持链接必须在上架前替换为公开 HTTPS URL。
- **运维指标（P4-4，已定）**：`SERVER_METRICS_TOKEN` 非空时开放 `GET /metrics`（Prometheus text，Bearer 鉴权；未配置 404）；只采集 HTTP 路由模板 / 方法 / 状态码、本地限流拒绝，以及 RPC / Etherscan / TronGrid / Esplora 的成功 / 失败 / 上游限流 / 最近成败时间戳 / Etherscan 冷却，不采集地址、URL、API Key 或请求体。指标为进程内存、单实例；多实例按 Prometheus `instance` 聚合，共享限流 / 缓存 / 会话仍需 Redis / DB。
- **批量地址查询（已拍板，P1 默认策略）**：统一入口 `POST /api/v1/balances/query`；每链 1–20 个地址；匿名 30 次/分钟/IP、登录 120 次/分钟/会话；结果缓存 15s、过期保留 5min；匿名可用，登录提高限额。当前限流 / 缓存为**进程内存**，多实例部署需替换为 Redis 等共享实现（见待办）。
- **ERC-4337（账户抽象）— 待办调研**：评估 **UserOperation** / **Bundler** / **Paymaster** / 智能合约账户与 **EntryPoint** 在本项目中的适用场景。  
  重点：**资金分散与归集**（尤其原生币无法像 ERC-20 那样单合约 `transferFrom` 多源拉取的前提下，AA 能否改善批量体验、代付 gas、与插件/服务端托管边界如何划分）。  
  结论落地前不绑定实现；调研后更新 §0 与本条。

---

## 10. 附录：现状基线（仓库快照）

### 插件

[apps/extension](../../apps/extension/)：**background**；**隔离 + 两个 MAIN 内容脚本**（EIP-1193 / EIP-6963 与 TIP-1193 / TronLink）；**bridge**、**vault**、**内置链 + 自定义 RPC 链切换**与 **只读余额 / 当前链 RPC 广播**。

**EVM DApp**：[`personal_sign`](../../apps/extension/src/tabs/signPersonal.tsx) / **`eth_sign`**（同路径）、[**EIP-712** `eth_signTypedData*`](../../apps/extension/src/tabs/signTypedData.tsx)、[**`eth_sendTransaction` / `eth_signTransaction`**](../../apps/extension/src/tabs/signSendTransaction.tsx)、**`eth_sendRawTransaction`**（无口令，当前链 RPC 广播）、连接 [`siteConnect`](../../apps/extension/src/tabs/siteConnect.tsx)；全局 **`evmTxSubmitMode`**（[`walletUiState`](../../apps/extension/src/extension/utils/walletUi/walletUiState.ts)）。

**TRON DApp（P2-4 Stage 1）**：[`inpageTron.ts`](../../apps/extension/src/contents/inpageTron.ts) 注入 `window.tron` / `window.tronLink` / `window.tronWeb`；[`tronBridge.ts`](../../apps/extension/src/extension/utils/bridge/tron/tronBridge.ts) 校验站点授权、owner 与交易一致性后挂起，[`resolvePendingTron.ts`](../../apps/extension/src/extension/utils/bridge/tron/resolvePendingTron.ts) 在 background 内解密并签名；[`tronApproval.tsx`](../../apps/extension/src/tabs/tronApproval.tsx) 支持连接、消息与交易审批。支持主网 `eth_chainId` / `eth_accounts` / `eth_requestAccounts` / `tron_requestAccounts` / `tron_signMessage` / `tron_signMessageV1` / `tron_signTransaction` / `tron_disconnect`；TRON 站点授权独立存储并在侧栏单独撤销。

**BTC 本地签名（P2-5 Stage 1）**：[`btcAccounts.tsx`](../../apps/extension/src/tabs/btcAccounts.tsx) 提供主网 P2WPKH 账户导入 / 生成 / 列表与 PSBT 签名工具；[`btcRecord.ts`](../../apps/extension/src/extension/utils/vault/btcRecord.ts) 加密保存账户，[`btcSigning.ts`](../../apps/extension/src/extension/utils/vault/btcSigning.ts) 在 background 按口令解密，[`btcPsbt.ts`](../../apps/extension/src/extension/web3/btc/btcPsbt.ts) 完成校验、签名与 finalize。只返回已签名 PSBT / raw tx / txid，**不广播**；未接入 DApp 注入。

工具栏 **popup**（默认）与侧栏共用钱包面板：**已连接网站** 搜索 / 分组 / CSV 导出与断开、**DApp 全局设置**（默认账户、**工具栏打开方式（弹窗 / 侧边栏）**、**网络与自定义 RPC**、交易提交方式、站点授权策略、**账户解锁 / 自动锁定**）；工具栏可在设置页切换为侧边栏模式（同步动态 action popup 与 `setPanelBehavior`），网页右键菜单「打开侧边栏」始终可用；**EVM 账户管理**（[evmAccounts](../../apps/extension/src/tabs/evmAccounts.tsx)，助记词 / 私钥导入）、**TVM(Tron) 账户管理**（[tvmAccounts](../../apps/extension/src/tabs/tvmAccounts.tsx)，生成 / 私钥导入；签名由 [`tronApproval`](../../apps/extension/src/tabs/tronApproval.tsx) 承接）、**BTC 账户与 PSBT 签名**（[btcAccounts](../../apps/extension/src/tabs/btcAccounts.tsx)，WIF / 私钥导入、本地生成、逐次口令签名且不广播）、**多链地址生成器**（[generateAccounts](../../apps/extension/src/tabs/generateAccounts.tsx)，EVM/TVM/BTC，CSV / JSON 导出，不落盘）、**首次安装 / 升级引导**（[welcome](../../apps/extension/src/tabs/welcome.tsx)，备份 / 签名 / 隐私 / 权限说明）。

细节见 [extension.md](./extension.md)；**开发态 `extLog*` 索引**见 **§4.1「开发态可观测性」**。

**未完成**：通用 DApp 全量验收；**Tron DApp 已完成 P2-4 Stage 1**（主网连接 / 消息 / 交易签名；不含测试网、`tron_signTypedData` 与 TVM 解锁缓存）；**BTC 已完成 P2-5 Stage 1**（主网 P2WPKH 持有 / 导入 / 生成与扩展页 PSBT 本地签名；不含广播 / 代广播、DApp 注入、测试网 / 其它脚本类型与 BTC 解锁缓存，广播与合规待 D-3）。**多钱包档案已完成 P2-1**（逻辑隔离、切换清空解锁、站点会话隔离；不含引导式建钱包 / 档案级独立口令 / `accountsChanged` 广播）。**自定义 RPC 链已完成 P2-3**（用户显式添加、`eth_chainId` 校验、DApp 不自动落库）。**会话级解锁已完成 P2-2**（background 内存、TTL + 手动锁定；Service Worker 休眠后失效）。**已连接站点搜索 / 分组 / 导出已完成 P2-6**（导出仅公开站点元数据；TRON 会话单独列出 / 撤销）。**首次安装 / 升级引导与商店物料已完成 P4-3**（同版本去重；商店提交待公开链接与发布账号）。

### Web / 服务端

[apps/web](../../apps/web/)（Next App Router + viem + TanStack Query）：`/` 导航、[`/wallet`](../../apps/web/src/app/wallet/page.tsx) 钱包联调（EIP-6963 / EIP-1193）、[`/balances`](../../apps/web/src/app/balances/page.tsx) **多链余额查询入口**（链选择卡片），以及三张独立查询页 [`/balances/evm`](../../apps/web/src/app/balances/evm/page.tsx)、[`/balances/tron`](../../apps/web/src/app/balances/tron/page.tsx)、[`/balances/btc`](../../apps/web/src/app/balances/btc/page.tsx)（每页只提交当前链一个 group；地址去重 / 校验、取消、分页 / CSV 导出、空态 / 部分失败提示、原始 JSON 调试），[`/account`](../../apps/web/src/app/account/page.tsx) **登录与交易广播**（challenge → `personal_sign` → HttpOnly Cookie 会话 → `eth_signTransaction` → 服务端广播；CSRF token 仅存页面内存）。

[apps/server](../../apps/server/)（Fastify）：**Auth**（challenge / verify / me / logout，浏览器 HttpOnly Cookie + CSRF、API 客户端 Bearer、CORS 白名单与 auth 限流、会话文件持久化）、**统一余额查询**（`POST /api/v1/balances/query`、`GET /api/v1/balances/status`，可选鉴权、进程内限流 / 缓存、按链 / 按地址部分失败）、**EVM**（JSON-RPC 转发、原生余额 RPC / Etherscan、ERC-20 持仓与 stale 缓存、`balance-reader` 链上批量、`batch-sender` calldata 构造、`POST /api/v1/tx/broadcast`、`GET /api/v1/evm/status`）、**Tron**（TronGrid 账户余额单 / 批量、`GET /api/v1/tron/status`）、**BTC**（Esplora 地址余额单 / 批量、`GET /api/v1/btc/status`）与 **运维指标**（`GET /metrics`，`SERVER_METRICS_TOKEN` Bearer 鉴权，Prometheus text），见 §5.2。服务端 **39 项测试**覆盖余额 / Auth / 会话 / 指标，以及广播三重校验、RPC 只读白名单、广播双维度限流、批量 calldata 与 `BalanceBatchReader` ABI 调用 / 映射（`pnpm --filter @plugin/server test`）。通用 RPC 已禁止广播，专用广播接口按会话地址 + IP 限流；剩余覆盖缺口见 [apps/server/README.md](../../apps/server/README.md)。

**Auth 与 tx 广播已具备 MVP，统一余额查询已完成 P1 产品化，P4-2 安全自检、P4-5 会话安全生产化、P4-3 安装 / 升级引导及商店物料、P4-4 运维指标、P4-6 广播 / RPC 加固与直接测试已完成**（CORS 白名单、auth 限流、日志脱敏、运行时依赖审计 0 漏洞、HttpOnly Cookie + CSRF + 文件持久化、安全引导与上架文案、Prometheus 指标）；业务 API、多实例共享限流 / 缓存 / 会话、实际商店提交与 Web CSP 仍待迭代（见 [BACKLOG.md](./BACKLOG.md) P4-1 / P4-3 发布项 / 后续与 [security.md](./security.md)）。

**Web E2E（P4-1 Web 阶段）**：[`packages/e2e`](../../packages/e2e/)（`@plugin/e2e`）使用 Playwright 启动 Next dev（`127.0.0.1:3100`）、真实 Fastify（`8788`）与本地假上游（`8799`，EVM JSON-RPC / Etherscan / TronGrid / Esplora），覆盖 `/account` 登录 / 签名 / 广播与 `/balances/{evm,tron,btc}` 余额查询；mock 钱包只转发 EIP-1193 请求，签名在 Node 侧用公开测试账户完成，不访问真实链或第三方 API。根命令 `pnpm test:e2e`，CI 独立 `e2e` job。

**扩展 E2E（P4-1 扩展阶段 1）**：同一包内以 [playwright.extension.config.ts](../../packages/e2e/playwright.extension.config.ts) 加载 [`apps/extension/build/chrome-mv3-prod`](../../apps/extension/build/chrome-mv3-prod)，覆盖安装引导、公开 Hardhat 测试私钥导入 / 加密存储 / 刷新持久化、本地 `127.0.0.1` DApp 连接、`personal_sign` 与 `eth_signTransaction` 审批；签名由 Node 侧 viem 验证，**只签名不广播、不访问真实链 / 第三方 API**。根命令 `pnpm test:e2e:extension`，3 项通过。扩展仅在 **headed** Chromium 加载，Linux CI（xvfb）与手工回归仍待补（E2E-5 / E2E-6）。

### 合约

[packages/contracts](../../packages/contracts/) Foundry：`eth/`（`Token`、`TokenPermit`）与 `evm/`（`BalanceBatchReader`、`BatchSender`、`BatchCollector`）、`common/Err`；见 [contracts.md](./contracts.md)。

### 共享

[packages/shared](../../packages/shared/)：Bridge 信封、内置 EVM 链清单、HTTP 契约（`evmExplorer` / `evmBalanceReader` / `evmBatchSender` / `tronExplorer` / `btcExplorer` / `balances` / `auth` / `tx`，含请求与响应 schema）与错误码（`errors/`）。

### 根目录

[package.json](../../package.json) monorepo 根（pnpm workspace，`packageManager` 为 pnpm 版本唯一来源，CI workflow 不重复指定版本）；[`packages/e2e`](../../packages/e2e/)（`@plugin/e2e`）为 Web / 扩展关键路径 Playwright E2E。
