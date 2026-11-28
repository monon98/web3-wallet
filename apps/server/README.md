# 服务端功能分析（`apps/server`）

> **性质**：本文是 `apps/server` 的**当前实现快照与代码审阅结论**，记录「已有什么 / 缺什么 / 风险在哪」。
> **权威来源分层**：
>
> - 接口语义、环境变量、安全模型 → [TECHNICAL-SOLUTION.md](../../docs/engineering/TECHNICAL-SOLUTION.md) §5 / §5.4
> - Zod 契约 → `packages/shared/src/http/`
> - 工程实现线索 → [docs/engineering/server.md](../../docs/engineering/server.md)
> - 产品视角 → [docs/product/prd-server.md](../../docs/product/prd-server.md)
>
> 本文与上述文档冲突时，**以本文记录的「当前代码实际行为」为准**（审阅日期 2026-11-28），并应在同一任务内回修上游文档。

---

## 1. 定位

Fastify 多链 HTTP 网关：**为 Web 提供链上只读数据与「已签名交易」的广播能力**。

**关键认知**：本模块**不是** AGENTS.md 早期描述的「骨架阶段」。截至本次审阅，服务端已具备 Auth、统一多链余额查询、交易广播、三链网关与 Prometheus 指标共 **20 个 HTTP 端点**，安全设计密度显著高于常规 MVP。

**架构红线（不可突破）**：服务端**不持有用户私钥 / 助记词**，只接收**已签名 raw tx**。签名在浏览器扩展内完成。

---

## 2. HTTP 接口全景

| 分组          | 路由                                                                                                                                                                                                                                             | 实现位置                                                           |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| **认证**      | `POST /api/v1/auth/challenge` · `POST /api/v1/auth/verify` · `GET /api/v1/auth/me` · `POST /api/v1/auth/logout`                                                                                                                                  | `src/routes/auth.ts`                                               |
| **统一余额**  | `POST /api/v1/balances/query` · `GET /api/v1/balances/status`                                                                                                                                                                                    | `src/routes/balances.ts`                                           |
| **交易广播**  | `POST /api/v1/tx/broadcast`                                                                                                                                                                                                                      | `src/routes/tx.ts`                                                 |
| **EVM 网关**  | `GET /api/v1/evm/explorer/native-balance` · `POST .../native-balances` · `POST .../address-token-balances` · `POST /api/v1/evm/balance-reader/query` · `POST /api/v1/evm/batch-sender/build` · `POST /api/v1/evm/rpc` · `GET /api/v1/evm/status` | `src/routes/evmGateway.ts`                                         |
| **Tron 网关** | `GET /api/v1/tron/explorer/account` · `POST .../accounts` · `GET /api/v1/tron/status`                                                                                                                                                            | `src/routes/tronGateway.ts`                                        |
| **BTC 网关**  | `GET /api/v1/btc/explorer/address` · `POST .../addresses` · `GET /api/v1/btc/status`                                                                                                                                                             | `src/routes/btcGateway.ts`                                         |
| **运维**      | `GET /metrics` · `GET /health` · `GET /api/v1/meta` · `GET /documentation[/json]`（仅非 production）                                                                                                                                             | `src/routes/metrics.ts`、`src/app.ts`、`src/swagger/devSwagger.ts` |

请求体契约统一由 `packages/shared/src/http/` 的 Zod schema 定义，路由内 `safeParse` 后再进入业务层。

---

## 3. 分层结构

```
src/
├─ index.ts          进程入口：加载 .env → 建 logger → listen（默认 127.0.0.1:8787）
├─ app.ts            Fastify 组装：安全头 / CORS / 路由注册 / access log
├─ loadEnv.ts        cwd .env → 仓库根 .env（process.loadEnvFile，已存在变量优先）
├─ routes/           HTTP 边界：解析、校验、错误码映射
├─ balances/         统一余额编排 + TTL 缓存 + 限额配置
│  ├─ queryBalances.ts   多链并行编排、部分失败语义
│  ├─ balanceCache.ts    短缓存 + stale-if-error 回退
│  └─ memoryTtlCache.ts  进程内 TTL 缓存实现
├─ evm/              RPC 优先 / Etherscan 兜底、广播、calldata 构造
├─ tron/ btc/        链适配器（串行 + 节流）
├─ auth/             challenge、会话存储、CSRF、Cookie
├─ security/         固定窗口限流（进程内）
├─ config/           chain / cors / logger / metrics 配置
├─ observability/    指标登记 + Prometheus 文本渲染
└─ swagger/          开发态 OpenAPI 与路由 schema
```

### 3.1 核心机制：优雅降级链

原生余额查询的降级顺序（`src/evm/nativeBalances.ts`）：

```
SERVER_RPC_URL 已配置 → RPC（校验 eth_chainId 与请求 chainId 一致）
        ↓ 失败（且非 400 参数错误）
Etherscan V2 批量接口（最多 20 地址）
        ↓ 失败
抛出错误 → 上层用 stale 缓存回退 → 标记 partial
```

**冷却机制的精确边界**：`markEtherscanUnavailable()` 设置 60s 冷却，但短路判断 `isEtherscanCoolingDown()` **只出现在 token 持仓路径**（`src/evm/etherscanV2.ts:387`）。原生余额路径不检查冷却，因此 ERC-20 不可达**不会**拖垮原生余额。此切分是正确设计。

### 3.2 部分失败语义

`POST /api/v1/balances/query` 一次可编排 EVM / Tron / BTC 三组（每组 1–20 地址），三组**并行**执行：

- **按链失败**：整组失败 → 写入 `errors[]`，不影响其它组
- **按地址失败**：组内单地址失败 → 保留在行内的 `error` 字段，其余地址正常返回
- **顶层 `partial` 标志**：任一组失败、任一数据为 stale、或存在行内错误时置 `true`

调用方（Web）据此展示「部分成功」而非空白页。

---

## 4. 安全设计评估

### 4.1 做得好的部分

| 项                   | 位置                              | 说明                                                                                                             |
| -------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| **密钥边界**         | 全链路                            | 无私钥 / 助记词；会话只存 SHA-256 摘要                                                                           |
| **日志脱敏**         | `src/config/logger.ts:59-85`      | Pino `redact` 覆盖 `privateKey` / `mnemonic` / `signature` / `rawTransaction` / `*.token` / `*.url` 等 20 条路径 |
| **CSRF**             | `src/auth/csrf.ts`                | `HMAC(SESSION_SECRET, sessionToken)`，常量时间比较，仅 Cookie 会话生效，Bearer 豁免                              |
| **防重放**           | `src/auth/authService.ts:169-173` | challenge 一次性，**无论成功失败都删除**                                                                         |
| **广播三重校验**     | `src/evm/txBroadcast.ts:84-118`   | raw tx 的 chainId → 签名者地址 → RPC 实际 `eth_chainId`，防跨链与冒用                                            |
| **CORS 白名单**      | `src/config/cors.ts`              | 显式配置才放行；`*` 被主动忽略；生产未配置时不返回放行头                                                         |
| **Origin 拒绝**      | `src/routes/auth.ts:62-72`        | 非白名单 Origin 的 challenge / verify 直接 403                                                                   |
| **日志不含地址**     | `src/app.ts:99-119`               | access log 与指标均用**路由模板**而非原始 URL                                                                    |
| **默认本机绑定**     | `src/index.ts:8`                  | `127.0.0.1`，避免意外暴露到局域网                                                                                |
| **指标端点默认关闭** | `src/routes/metrics.ts`           | 未配 `SERVER_METRICS_TOKEN` 时返回 404                                                                           |
| **代理头可信控制**   | `src/app.ts:70-72`                | 仅 `SERVER_TRUST_PROXY=1/true` 时信任 `X-Forwarded-For`，防伪造 IP 绕过限流                                      |
| **请求 ID 白名单**   | `src/app.ts:52-60`                | `x-request-id` 仅接受 `[A-Za-z0-9._-]{1,64}`，否则重新生成                                                       |
| **启动期配置校验**   | `src/app.ts:81-83`                | 生产缺 `SESSION_SECRET`、Cookie 组合非法、会话目录不可写 → **启动直接失败**，而非运行中才发现                    |

### 4.2 🔴 P0 — 需要优先处理

#### 缺口 1：`POST /api/v1/evm/rpc` 无鉴权，可匿名广播交易

**位置**：`src/routes/evmGateway.ts:321-371`

方法白名单 `RPC_ALLOWED_METHODS`（`src/evm/rpcAllowlist.ts:21`）包含 `eth_sendRawTransaction`。该端点**不需要登录态、不需要 CSRF、不限流**，且 `RPC_MAX_BATCH = 10` 支持批量提交。

**风险分析**：攻击者需自备私钥，链上损失是自己的，因此**不是资金盗用**。但实际后果是：

1. 你的 RPC 额度被免费消耗，可被用作放大器；
2. 可绕过 `/tx/broadcast` 精心设计的 chainId 与签名者校验；
3. 与 `/tx/broadcast` 语义重叠，两条路径的校验强度不一致。

**建议**：把 `eth_sendRawTransaction` 移出通用转发白名单，强制走 `/tx/broadcast`；若需保留，至少补会话校验 + 限流。

#### 缺口 2：`POST /api/v1/tx/broadcast` 无限流

**位置**：`src/routes/tx.ts`（全文无 `consumeRateLimit` 调用）

对比 `src/routes/balances.ts:77` 与 `src/routes/auth.ts:47` 均有按 IP / 会话限流，而广播端点没有。每个请求触发 `eth_chainId` + `eth_sendRawTransaction` 两次上游往返，成本高于只读查询。

**建议**：复用 `consumeRateLimit`，按「会话地址 + IP」双维度限流。

> **根因关联**：两个缺口都指向同一个结构性原因——**安全护栏与测试只覆盖了「余额查询」主路径，未覆盖「广播 / RPC 转发」这两条最敏感路径**。见 §6。

### 4.3 架构性瓶颈（非安全，属扩展性）

| #   | 问题                         | 位置                                                                                                                                   | 影响                                                                                                                                |
| --- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **单实例假设贯穿全栈**       | `src/security/rateLimit.ts:26`、`src/balances/balanceCache.ts:26`、`src/auth/sessionStore.ts:31`、`src/observability/metrics.ts:77-82` | 限流桶、TTL 缓存、会话、指标全在进程内存。多实例下限流被绕过 N 倍、缓存命中率降至 1/N、会话只落单机。代码注释已承认，属**已知债务** |
| 2   | **缓存键粒度过粗**           | `src/balances/queryBalances.ts:112`                                                                                                    | 键为整个地址集合，组合爆炸使 2000 条缓存实际命中率低。改**按地址逐个缓存**再聚合，可提升一个数量级                                  |
| 3   | **串行节流导致延迟线性增长** | `src/tron/tronGrid.ts:194-208`、`src/btc/esplora.ts:163-183`、`src/evm/etherscanV2.ts:520-551`                                         | 20 地址时 Tron ≈ 5s、BTC ≈ 5s、Etherscan ≈ 11s。三组虽并行，单请求仍可能 10s+。建议改并发 + 令牌桶                                  |

---

## 5. 运维与可观测性

- **指标端点**：`GET /metrics`，Prometheus text format v0.0.4。需 `SERVER_METRICS_TOKEN` + `Authorization: Bearer`，常量时间比较；未配置时 404。
- **标签边界**：只含路由模板、方法、状态码、上游名——**不含地址、URL、API Key、请求体**。
- **覆盖范围**：HTTP 请求 / 4xx / 5xx / 耗时；本地 auth / balances 限流拒绝；RPC / Etherscan / TronGrid / Esplora 的成功 / 失败 / 错误分类 / 上游限流 / 最近成败时间戳 / Etherscan 冷却剩余。
- **采集点**：`src/app.ts` 的 `onResponse`（HTTP）+ `withUpstreamMetrics()` 包装（上游）。

常用查询：

```promql
# 5xx 比例
sum(rate(web3_wallet_http_errors_total{status_class="5xx"}[5m])) / sum(rate(web3_wallet_http_requests_total[5m]))
# 上游限流
sum by (provider) (rate(web3_wallet_upstream_rate_limited_total[5m]))
# 上游最近成功（秒）
time() - web3_wallet_upstream_last_success_timestamp_seconds
```

---

## 6. 测试覆盖现状

### 6.1 验证结果（2026-11-28 实跑）

```bash
pnpm --filter @plugin/server test      # 23 pass / 0 fail（exit 0）
pnpm --filter @plugin/server typecheck # exit 0
```

> **环境注记**：在受限沙箱内首次运行报 `spawn EPERM`（`tsx` / `esbuild` 派生子进程被拦截），提权重跑即通过。这是**环境限制，非代码缺陷**；CI 环境不受此影响。

### 6.2 覆盖矩阵

| 测试文件                    | 用例数 | 覆盖内容                                                                                                                                                         |
| --------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test/balances.test.ts`     | 9      | 统一查询成功、部分失败（Tron 429 + BTC 不可达）、非法地址、非法 Bearer 401、有效会话按登录限额、匿名限流 429、ERC-20 stale 回退、全链不可达不抛 5xx、status 接口 |
| `test/authSecurity.test.ts` | 8      | 安全响应头、CORS 白名单、非白名单 Origin 拒绝、challenge `no-store` + CORS 头、Cookie 登录 + CSRF 校验、Bearer 兼容免 CSRF、auth 按 IP 限流                      |
| `test/metrics.test.ts`      | 6      | 指标端点未配置时 404、Bearer 鉴权、路由模板标签 + 4xx 统计、上游成功时间戳、上游 429 分类与计数、本地余额限流单独计数                                            |
| `test/sessionStore.test.ts` | 1      | 文件会话存储加载 / 写入 / 删除                                                                                                                                   |

技术手法：Fastify `app.inject` + mock `globalThis.fetch`（`test/mockUpstreams.ts`），不启真实端口、不访问外网。

### 6.3 未覆盖模块（均为安全敏感路径）

| 模块                                                | 风险                                                   |
| --------------------------------------------------- | ------------------------------------------------------ |
| `src/evm/txBroadcast.ts`                            | **交易广播三重校验完全无测试**                         |
| `src/evm/rpcForward.ts` / `src/evm/rpcAllowlist.ts` | **方法白名单无测试**（白名单含写方法，见 §4.2 缺口 1） |
| `src/evm/batchSenderBuild.ts`                       | calldata 构造、金额校验无测试                          |
| `src/evm/balanceReaderQuery.ts`                     | ABI 调用与结果映射无测试                               |
| `src/evm/etherscanV2.ts`                            | 冷却逻辑、批量节流、stale 回退无直接单测               |
| `src/tron/tronGrid.ts`、`src/btc/esplora.ts`        | 链适配器仅经统一查询间接覆盖                           |
| `src/auth/csrf.ts`、`src/auth/authService.ts`       | challenge 重放、签名校验仅间接覆盖                     |
| `src/swagger/routeSchemas.ts`                       | 与 `@plugin/shared` 契约无一致性校验                   |

---

## 7. 建议优先级

| 优先级 | 事项                                                                                   | 依据        |
| ------ | -------------------------------------------------------------------------------------- | ----------- |
| **P0** | `eth_sendRawTransaction` 移出通用 RPC 白名单                                           | §4.2 缺口 1 |
| **P0** | `/api/v1/tx/broadcast` 增加限流                                                        | §4.2 缺口 2 |
| **P0** | 补 `txBroadcast.ts`（chainId 不符 / 签名者不符 / RPC 链不符）与 `rpcAllowlist.ts` 测试 | §6.3        |
| **P1** | 缓存键改按地址粒度，提升命中率                                                         | §4.3 #2     |
| **P1** | 批量查询改并发 + 令牌桶，降低端到端延迟                                                | §4.3 #3     |
| **P2** | 多实例部署前统一迁移 Redis / DB（限流 + 缓存 + 会话）                                  | §4.3 #1     |
| **P2** | 补 `batchSenderBuild` / `balanceReaderQuery` / 各链适配器单测                          | §6.3        |

---

## 8. 结论

这是一个**安全意识超前于实现成熟度**的服务端：安全边界设计（CSRF、摘要存储、重放防护、三重链校验、日志脱敏、启动期配置校验）质量很高，但**测试与安全护栏没有覆盖到广播和 RPC 转发这两条最敏感的路径**。

补齐 §7 的 P0 三项后，本模块可达到可上线水平。多实例部署前，需先完成 §4.3 #1 的 Redis / DB 迁移。
