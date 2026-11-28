# 安全自检（P4-2 / P4-5 / P2-1 / P2-2 / P2-3 / P2-4 / P2-5 / P2-6 / P4-3 / P4-4）

> **状态**：2026-10-22 完成首轮自检与 P4-5 会话改造；2026-10-23 补充 P2-2 扩展解锁态与 P2-3 自定义 RPC 链；2026-10-25 补充 P2-6 已连接站点导出边界、P4-3 安装 / 升级引导与商店隐私文案，以及 P4-4 指标端点鉴权 / 标签边界；2026-10-29 补充 P2-1 多钱包档案隔离与切换清空解锁、P2-4 TRON DApp 注入 / 签名边界；2026-10-31 补充 P2-5 BTC 账户持有与 PSBT 本地签名边界；**2026-11-28 补充服务端代码审阅结论：RPC 转发端点可匿名广播、广播端点无限流、广播 / 转发路径缺少测试护栏**（详见 §2「限流」行与 §4）。覆盖当前已实现的扩展 / Web / 服务端边界。
>
> **适用范围**：`apps/extension`、`apps/web`、`apps/server` 与根依赖锁定。接口语义以 [TECHNICAL-SOLUTION.md](./TECHNICAL-SOLUTION.md) §5 为准。

## 1. 信任边界

| 层         | 持有 / 不持有                                                                                                        | 说明                                                                                                            |
| ---------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 扩展       | **唯一**可解密助记词 / 私钥并签名的端；解密账户仅在 background 内存按 TTL 缓存（**TVM / BTC 不缓存，逐次口令解密**） | 敏感能力经 background / vault 收敛；解锁态不落盘、不进入 content script / 网页；桥接响应不返回私钥 / 助记词明文 |
| Web        | 不持有私钥、助记词；会话 token 在 **HttpOnly Cookie**，页面只保留 CSRF token                                         | 只提交公开地址与已签名 raw tx；不接触扩展本地密钥                                                               |
| 服务端     | 不持有用户私钥 / 助记词；只保存 challenge、公开地址、会话与链上公开数据                                              | 不接收签名原文以外的密钥材料，不把 raw tx / token 写入日志                                                      |
| 第三方数据 | Etherscan / TronGrid / Esplora 只接收公开地址与查询参数，不接收会话或密钥材料                                        | API Key 仅经服务端环境变量或请求头使用                                                                          |
| 自定义 RPC | 用户显式配置的 RPC URL 存于 `chrome.storage.local`；节点可见公开地址与广播交易                                       | 不接收助记词 / 私钥；DApp 不能自动添加；仅 HTTPS / localhost HTTP；日志不记录 URL                               |

## 2. 检查清单

| 项目             | 结论             | 实现 / 证据                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 密钥边界         | 通过             | 扩展 vault 负责本地加密存储与解密签名；Web / 服务端路由不出现私钥 / 助记词字段；桥接响应不包含明文密钥材料                                                                                                                                                                                                                                                                                                                                                      |
| 扩展解锁态       | 通过             | P2-2：解密后的 viem 账户仅存 background 内存，按 `profileId:address` 隔离；默认空闲 15 分钟、可配 1–120 分钟，支持手动全部锁定；不写 `chrome.storage`；每次签名仍须审批弹窗确认；Service Worker 休眠 / 浏览器重启即失效                                                                                                                                                                                                                                         |
| 多钱包档案       | 通过             | P2-1：档案元数据与 `activeProfileId` 存 `web3_wallet_profiles_v1`，不含密钥；EVM / TVM 账户与站点会话按 `profileId` 逻辑隔离；切换 / 删除在 Service Worker 执行并清空解锁缓存；删除档案同时清理其账户与会话，至少保留一个档案                                                                                                                                                                                                                                   |
| TRON DApp 签名   | 通过             | P2-4：MAIN 世界只注入 provider，不持有密钥；`tron_request` 与 EVM 分轨且与四类 EVM 挂起五者互斥；TRON 站点授权独立存 `web3_wallet_tron_site_sessions_v1`；交易签名前强制 `txCheck`（`raw_data` ↔ `raw_data_hex` ↔ `txID`）并从 `raw_data_hex` 反解预览，拒绝已签名 / 非 0 权限 / `auths` / 多合约 / owner 不匹配 / 过期 / 未知合约；TVM 逐次口令解密，不缓存明文账户                                                                                            |
| BTC 本地 PSBT    | 通过             | P2-5：仅主网 P2WPKH；账户密文存 `web3_wallet_btc_accounts_bundle_v1`，按 `profileId` 隔离；预览与签名均要求全部输入属于所选账户、每个输入带 `witnessUtxo`、无既有签名 / redeem / witness script、仅 `SIGHASH_ALL`、手续费为正、输入 / 输出各 ≤100；签名前再次校验并核对派生地址，逐次口令解密、不缓存；生成的 WIF 只在页面内存一次性展示，不落盘 / 不写日志；签名结果不广播                                                                                     |
| 自定义 RPC 链    | 通过             | P2-3：用户显式添加，最多 20 条；Chain ID 不可与内置链重复；RPC URL 仅 HTTPS 或 localhost / 127.0.0.1 HTTP；新增 / 修改 RPC 时校验 `eth_chainId`；DApp 的 `wallet_addEthereumChain` 不自动落库，未知链返回 4902；RPC URL 不写日志                                                                                                                                                                                                                                |
| 站点列表导出     | 通过             | P2-6：搜索 / 分组只读 `siteAuthSessions`；CSV 仅含 origin、公开 EVM 地址、授权范围、标签页 ID 与 ISO 过期时间，带 UTF-8 BOM 并防公式注入；不导出私钥、助记词、口令、RPC URL 或其他钱包配置                                                                                                                                                                                                                                                                      |
| 发布引导 / 隐私  | 通过（仓库侧）   | P4-3：安装 / 升级自动打开安全与使用指南，同版本去重；`web3_wallet_onboarding_launch_v1` 只存版本号，页面不读取账户、不要求输入密钥材料；[隐私政策](../product/extension-privacy-policy.md)披露本地存储、RPC / DApp 通信、权限与删除方式。实际商店提交待公开 URL 与截图                                                                                                                                                                                          |
| 日志脱敏         | 通过             | Pino `redact` 覆盖 authorization、cookie、`x-csrf-token`、token / csrfToken、privateKey、mnemonic、signature、raw / signed transaction 与 `*.url`；access log 只记录**路由模板**，不记录地址查询串                                                                                                                                                                                                                                                              |
| CORS             | 通过             | `SERVER_CORS_ORIGINS` 白名单；开发默认仅 `http://localhost:3000` / `127.0.0.1:3000`；生产未配置时不放行跨域；auth challenge / verify 对非白名单 `Origin` 直接 403；测试覆盖                                                                                                                                                                                                                                                                                     |
| CSRF             | 通过             | 浏览器会话改为 HttpOnly Cookie；写接口（tx / logout）要求 `x-csrf-token` = HMAC(SESSION_SECRET, sessionToken)，常量时间比较；`SameSite` 可配（默认 Lax），跨站需 None + Secure；CORS 显式白名单且 `credentials=true`                                                                                                                                                                                                                                            |
| 会话安全         | 通过             | challenge 一次性 5 分钟；session token 为 32 字节随机值，服务端只存 SHA-256 摘要，24 小时过期；Cookie `HttpOnly` + `SameSite` + 生产 `Secure`；会话可文件持久化，重启不丢；token 不进 Web 存储                                                                                                                                                                                                                                                                  |
| 限流             | **部分通过**     | 余额查询匿名 30 / 登录 120 次/分钟；auth challenge / verify 默认 20 次/分钟/IP；固定 60s 窗口、桶数量上限；多实例需 Redis（后续）。⚠️ **缺口**：`POST /api/v1/tx/broadcast` 当前**无限流**；`POST /api/v1/evm/rpc` 亦无鉴权 / 无 CSRF / 无限流且方法白名单含 `eth_sendRawTransaction`（需自备私钥，**非资金盗用**，但会消耗 RPC 额度并绕过 `/tx/broadcast` 的 chainId 与签名者校验）。处置建议见 [apps/server/README.md](../../apps/server/README.md) §4.2 / §7 |
| 安全响应头       | 通过             | 所有 API 响应补 `x-content-type-options: nosniff`、`x-frame-options: DENY`、`referrer-policy: no-referrer`、`permissions-policy`；auth 响应 `cache-control: no-store`                                                                                                                                                                                                                                                                                           |
| 运维指标         | 通过             | P4-4：`GET /metrics` 仅在配置 `SERVER_METRICS_TOKEN` 后开放，Bearer 常量时间比较；未配置返回 404；标签只含路由模板 / 方法 / 状态码 / 上游名，不含地址、URL、API Key 或请求体；指标进程内存、单实例                                                                                                                                                                                                                                                              |
| 代理与客户端 IP  | 通过（默认安全） | 默认 `trustProxy=false`；仅在 `SERVER_TRUST_PROXY=1` 且位于可信反向代理后，才使用 `X-Forwarded-For` 作为限流 IP                                                                                                                                                                                                                                                                                                                                                 |
| 请求 ID          | 通过             | 客户端 `x-request-id` 仅接受 `[A-Za-z0-9._-]{1,64}`，否则生成 UUID，避免日志注入 / 超长字段                                                                                                                                                                                                                                                                                                                                                                     |
| 依赖审计         | 通过（运行时）   | `pnpm audit --prod` **0 漏洞**；Next **16.4.2**、Fastify **5.12.7**、`@fastify/*` 已升级；`axios` / `fast-uri` / `ws` / `follow-redirects` / `sass` / `@parcel/watcher` 等通过 `pnpm.overrides` 锁定到修复版本；Plasmo 归入扩展 devDependencies                                                                                                                                                                                                                 |
| 依赖审计（全量） | 有残余           | `pnpm audit` 仍会报告 Plasmo / 构建链的 devDependency 告警（`brace-expansion`、`vite`、`js-yaml`、`sharp` 等），不进入扩展运行时产物；见 §4                                                                                                                                                                                                                                                                                                                     |

## 3. 关键配置

| 变量                                        | 作用                                     | 默认 / 要求                                                                                                             |
| ------------------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `SERVER_CORS_ORIGINS`                       | Web 跨域白名单，逗号分隔的完整 Origin    | 开发默认 `http://localhost:3000,http://127.0.0.1:3000`；生产必须显式配置（同源反代部署也需列入实际 Origin）；不支持 `*` |
| `SERVER_TRUST_PROXY`                        | 是否信任反向代理的 `X-Forwarded-For`     | 默认关闭；仅可信代理后设为 `1`                                                                                          |
| `SERVER_METRICS_TOKEN`                      | `GET /metrics` Bearer 鉴权 token         | 非空才启用端点；未设置返回 404；使用长随机值，勿提交仓库                                                                |
| `SERVER_AUTH_RATE_LIMIT_PER_MINUTE`         | auth challenge / verify 每 IP 每分钟限额 | 默认 `20`                                                                                                               |
| `SESSION_SECRET`                            | CSRF token HMAC 密钥                     | 生产**必填**长随机值；缺失则启动失败，开发使用进程级随机 fallback                                                       |
| `SERVER_SESSION_STORE`                      | 会话存储模式                             | `memory` / `file`；开发默认 memory，生产默认 file                                                                       |
| `SERVER_SESSION_FILE`                       | 文件模式路径                             | 默认 `logs/sessions.json`（相对服务端运行目录）；文件权限尽量 0600                                                      |
| `SERVER_COOKIE_SAMESITE`                    | 会话 Cookie SameSite                     | 默认 `lax`；跨站部署设 `none`                                                                                           |
| `SERVER_COOKIE_SECURE`                      | 会话 Cookie Secure                       | 开发默认 `false`，生产默认 `true`；`SameSite=None` 时必须为 `true`                                                      |
| `SERVER_BALANCE_RATE_LIMIT_PER_MINUTE`      | 匿名余额查询每 IP 每分钟限额             | 默认 `30`                                                                                                               |
| `SERVER_BALANCE_AUTH_RATE_LIMIT_PER_MINUTE` | 登录余额查询每会话每分钟限额             | 默认 `120`                                                                                                              |

完整变量表见技术方案 **§5.4** 与 [.env.example](../../.env.example)。

## 4. 已知边界与后续

- **扩展解锁态生命周期受 MV3 限制**：P2-2 的解锁账户只存在 background 内存，Service Worker 被回收、浏览器重启、切换或删除档案后必须重新输入口令；当前不提供跨 Service Worker 的持久解锁，避免把明文账户或口令写入 `chrome.storage`。
- **解锁期间同扩展页面可发起签名**：解锁态只替代“重复输入口令”，不会跳过审批弹窗；但若扩展页面被 XSS 控制，攻击者可代用户点击确认。扩展页 CSP / 来源校验仍属于后续加固范围。
- **自定义 RPC 是用户信任决策**：P2-3 的 `eth_chainId` 校验只能发现 RPC 配置不一致，不能证明节点诚实；错误或恶意节点可能返回错误数据、拒绝服务或记录公开地址 / 广播交易。RPC URL 可能含 API key，保存在本机 `chrome.storage.local`，列表仅展示 host，日志不记录 URL。
- **站点导出是用户主动数据外带**：P2-6 的 CSV 只含站点来源、公开 EVM 地址、授权范围、标签页 ID 与过期时间，不含密钥材料或 RPC 配置；文件下载后脱离扩展保护，用户应自行保管。
- **TRON 不提供解锁缓存**：P2-4 Stage 1 的 TVM 签名在每次审批时用 vault 口令解密，明文私钥只在单次签名调用内存在；不会进入 content script / 网页，也不写 `chrome.storage`。代价是每次签名都要输入口令。
- **TRON 交易校验不是业务审计**：`txCheck` 只能证明 DApp 提供的 `raw_data` 与真正签名的 `raw_data_hex` / `txID` 一致；审批页只解释 9 类白名单合约的有限字段（收款方、金额、合约地址、资源等），`TriggerSmartContract` 的 calldata 业务语义仍可能超出展示范围。用户应逐笔核对，未知合约类型会被直接拒绝。
- **TRON 站点授权独立且会修剪**：授权记录只含 origin、公开 Base58 / hex 地址、`profileId` 与授权范围，不含密钥；关闭标签、会话过期、删除档案或手动撤销时清理。它不参与 EVM 站点的搜索 / 分组 / CSV 导出。
- **BTC 不提供解锁缓存且不广播**：P2-5 Stage 1 的 PSBT 签名在每次请求时用 vault 口令解密，明文私钥只在单次签名调用内存在，不进入 content script / 网页，也不写 `chrome.storage`。签名返回已 finalize 的 PSBT 与 raw tx，但扩展**不广播**；用户需自行通过可信节点或区块浏览器广播。DApp 注入与广播 / 代广播仍待 D-3。
- **BTC PSBT 校验不是业务审计**：校验只能证明输入属于当前账户、脚本类型与 `SIGHASH_ALL` 等结构约束，不能解释输出地址的业务含义或链下约定；高手续费提示（>10% 或 >0.01 BTC）也不阻断签名。用户必须逐项核对输入、输出、金额与手续费。
- **商店提交仍是外部动作**：P4-3 已在仓库内准备引导页、商品文案、隐私政策草稿与截图脚本；公开隐私政策 URL、支持链接、商店后台主体信息与截图仍须由发布者在提交前补齐，代码本身不能代替商店审核。
- **主机权限仍较宽**：扩展为支持用户配置任意 HTTPS RPC，`host_permissions` 仍含 `https://*/*`；内容脚本注入范围由 `CONTENT_SCRIPT_MATCH_PATTERNS` 限制在本地白名单。商店审核可能要求解释，后续可评估按自定义链申请 optional host permissions。
- **RPC 转发端点可匿名广播**：`POST /api/v1/evm/rpc` 的方法白名单含 `eth_sendRawTransaction`，该端点**无鉴权 / 无 CSRF / 无限流**。由于 raw tx 必须已签名，攻击者需自备私钥，**不构成资金盗用**；实际风险是 RPC 额度被免费消耗、可被用作放大器，并绕过 `POST /api/v1/tx/broadcast` 的 chainId 与签名者校验。建议将 `eth_sendRawTransaction` 移出通用转发白名单，强制走 `/tx/broadcast`。
- **广播端点无限流**：`POST /api/v1/tx/broadcast` 要求会话（Cookie + CSRF 或 Bearer）并做 chainId / 签名者 / RPC 链三重校验，但**没有本地限流**（余额查询与 auth 路由均有）。每个请求触发两次上游往返，建议按会话地址 + IP 双维度限流。
- **广播与转发路径缺少测试护栏**：现有 23 项服务端测试集中在余额查询与认证主路径，`evm/txBroadcast.ts`、`evm/rpcForward.ts` / `rpcAllowlist.ts`、`evm/batchSenderBuild.ts`、`evm/balanceReaderQuery.ts` 及 Tron / BTC 适配器**无直接测试**——上述两个缺口未被发现即源于此。明细与处置优先级见 [apps/server/README.md](../../apps/server/README.md) §6.3 / §7。
- **会话持久化仍是单实例文件**：`SERVER_SESSION_STORE=file` 解决重启失效，但多实例不能共用本地文件；横向扩展前需接 Redis / DB（后续）。
- **指标端点不是告警系统**：P4-4 的 `/metrics` 只提供进程内计数，需由 Prometheus 抓取并配置告警；多实例要按 `instance` 聚合。端点必须配置高熵 `SERVER_METRICS_TOKEN`，或只在内网 / 网关后暴露，避免运维信息外泄。
- **CORS 是浏览器读取边界**：非浏览器客户端不受 CORS 限制；敏感写接口仍依赖会话 + CSRF + 签名校验，不以 CORS 代替鉴权。
- **全量依赖审计残余**：`pnpm audit` 的高危项集中在 Plasmo / Parcel / 构建工具链；`pnpm audit --prod` 已清零。构建机仍应视为受控环境，升级 Plasmo 时复跑全量审计。
- **Web CSP / XSS**：当前未配置严格 CSP；Cookie 为 HttpOnly，XSS 不能直接读 token，但仍可代用户发起请求。Web 上线前应补 CSP 与依赖升级策略。
- **E2E 覆盖范围**：Web 关键路径已由 P4-1 Web 阶段覆盖（`packages/e2e`：登录 / 签名 / 广播 / 三链余额，真实 Fastify + 本地假上游 + 公开测试账户）。扩展 E2E 阶段 1 已恢复（`pnpm test:e2e:extension`）：加载真实 MV3 构建产物，覆盖安装引导、公开 Hardhat 测试私钥导入 / 加密存储 / 刷新持久化、本地 `127.0.0.1` DApp 连接、`personal_sign` 与 `eth_signTransaction` 本地签名验证；**不广播、不访问真实链 / 第三方 API**，测试账户为公开测试密钥。尚未覆盖 Linux CI（xvfb）、TRON / BTC 审批、真实站点域名注入与手工回归，见 [BACKLOG.md](./BACKLOG.md) P4-1 的 E2E-5 / E2E-6。

## 5. 复检命令

```powershell
pnpm audit --prod
pnpm --filter @plugin/server test
pnpm test:e2e
pnpm typecheck
pnpm lint
```

服务端安全回归测试位于 `apps/server/test/authSecurity.test.ts`，覆盖 CORS 凭据 / 放行 / 拒绝、非白名单 Origin 的 challenge 拒绝、HttpOnly Cookie 登录、CSRF 拒绝与注销、auth 限流、安全响应头与 `no-store`；`sessionStore.test.ts` 覆盖会话文件加载 / 写入 / 删除，另含 Bearer API 客户端兼容用例；`metrics.test.ts` 覆盖 token 鉴权、路由模板标签、4xx 统计、上游成功 / 429 与本地限流计数。当前服务端测试共 23 项。
