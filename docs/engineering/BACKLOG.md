# 待实现事项（执行清单）

> **状态**：`[ ]` 待办 · `[~]` 进行中 · `[x]` 已完成 · `[!]` 阻塞（需产品 / 技术决策）
>
> **维护规则**：完成一项后，同步更新本文件、[TECHNICAL-SOLUTION.md](./TECHNICAL-SOLUTION.md) §0 修订记录与对应子项目文档；不要只改本文件。
>
> **事实来源**：[TECHNICAL-SOLUTION.md](./TECHNICAL-SOLUTION.md) §5 / §8 / §9 / §10、各 `docs/product/prd-*.md`。
>
> **最后更新**：2026-11-28

## 执行顺序

`P0（已完成）→ P1（已完成）→ P2 → P3 → P4`

P0 已打通「钱包登录 → 签名 → 服务端广播」的最小业务闭环；P1 已把余额查询从联调能力升级为统一 API + 按链独立页面；P4-2 已完成首轮安全自检（CORS 白名单、auth 限流、日志脱敏、运行时依赖审计清零）；P4-5 已完成 HttpOnly Cookie + CSRF + 文件持久化；**P4-6 已于 2026-11-28 完成：RPC 转发改为只读、广播双维度限流、广播 / 转发与 EVM 构造模块直接测试补齐**（明细见 [apps/server/README.md](../../apps/server/README.md)）；P2-2 已完成会话级解锁 / 自动锁定；P2-3 已完成自定义 RPC 链；P2-6 已完成已连接站点搜索 / 分组 / 导出；P4-3 已完成安装 / 升级安全引导与商店物料，实际商店提交待发布账号；P4-4 已完成 Prometheus 指标与上游可用性 / 限流观测，多实例共享限流 / 缓存 / 会话仍待 Redis / DB；P4-1 已完成 Web 关键路径 E2E（Playwright + 真实 Fastify + 假上游），扩展 E2E 已恢复并完成 E2E-1～E2E-4（加载构建产物、加密导入、DApp 连接、personal_sign / eth_signTransaction 本地签名），CI（xvfb）与手工回归仍待补；P2 / P3 其余项仍依赖产品范围与合约主线决策。

---

## P0：登录与交易主闭环（已完成 MVP）

| ID   | 事项                                                     | 状态 | 验收口径                                                                                                                                                |
| ---- | -------------------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P0-1 | 服务端 Auth：challenge / verify / me / logout + 会话存储 | [x]  | `POST /api/v1/auth/challenge`、`POST /api/v1/auth/verify`、`GET /api/v1/auth/me`、`POST /api/v1/auth/logout` 可用；签名校验失败返回 401；会话带过期时间 |
| P0-2 | 服务端交易广播：`POST /api/v1/tx/broadcast`              | [x]  | 仅接收已签名 raw tx；校验登录会话、发送方地址、tx chainId 与 `SERVER_RPC_URL` 链一致；返回 tx hash                                                      |
| P0-3 | Web 登录 + 广播联调页（`/account`）                      | [x]  | 连接扩展 → 获取 challenge → `personal_sign` → 建立会话 → `eth_signTransaction` → 服务端广播 → 展示 hash / 错误                                          |

> **本轮执行记录（2026-10-20）**：P0-1 / P0-2 / P0-3 已落地。验证方式：server / web `typecheck` + `lint`；`next build`；浏览器联调 `/account`（连接、challenge、签名失败提示、会话恢复、签名交易、广播错误提示）；服务端 `personal_sign` 校验与 tx 广播成功路径用本地 mock RPC 测试。真实链上广播仍需有余额的测试账户与匹配的 `SERVER_RPC_URL`。

说明：

- 会话已按 P4-5 改为 **HttpOnly Cookie + CSRF**（Web 不再使用 `sessionStorage`）；无 Origin 的 API 客户端仍可拿 Bearer token。
- 会话默认文件持久化（`SERVER_SESSION_STORE=file`，生产默认）；challenge 仍为进程内存；多实例共享需 Redis / DB（后续）。
- 交易广播当前只支持 **EVM**；Tron / BTC 广播需单独设计（见 P2 / 待拍板）。

---

## P1：余额查询产品化与批量能力

| ID   | 事项                                                               | 状态 | 验收口径                                                                                                                                                                                                                          |
| ---- | ------------------------------------------------------------------ | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1-1 | ERC-20 数据源健壮性（Etherscan-only → 代理 / 备用索引 / 明确降级） | [x]  | 保留 Etherscan-only 但增加 `ETHERSCAN_API_URL` 代理入口、token 缓存（新鲜 60s / stale 30min）与 60s 冷却；不可达时原生余额不受影响，行内 `etherscan_unreachable` + 可操作提示                                                     |
| P1-2 | 统一多链批量查询 API + 鉴权 / 限流 / QPS / 缓存                    | [x]  | `POST /api/v1/balances/query` + `GET /api/v1/balances/status`；每链 ≤20、三组并行；匿名 30 / 登录 120 次/分钟、缓存 15s / stale 5min；Tron / BTC 串行节流沿用                                                                     |
| P1-3 | `/balances` 升级为链选择入口 + 三链独立查询页                      | [x]  | `/balances` 为链选择卡片；`/balances/evm`、`/balances/tron`、`/balances/btc` 各自只展示当前链表单 / 结果并只提交一个 group；地址去重 / 校验、每链 20 条限制、请求取消、分页 / CSV 导出、空态 / 部分失败提示；原始 JSON 收进调试区 |
| P1-4 | 余额查询 E2E 与回归                                                | [x]  | `pnpm --filter @plugin/server test` 覆盖 EVM 原生 / ERC-20、Tron、BTC 成功 / 部分失败 / 全链不可达、非法地址、鉴权、限流、ERC-20 stale；CI 已增加 Test server                                                                     |

> **本轮执行记录（2026-10-22）**：P1-1 ~ P1-4 已落地。验证方式：`@plugin/shared` 重建；server `typecheck` / `lint` / `test`（9 项集成测试）；web `typecheck` / `lint` / `next build`；浏览器手工验证 `/balances` 入口及 `/balances/evm`、`/balances/tron`、`/balances/btc` 三张独立页（单链查询、取消、分页、CSV、空态 / 部分失败与 ERC-20 不可达提示；本地 Etherscan 网络不可达时 EVM 原生余额仍正常返回）。
>
> **仍存边界**：ERC-20 仍**只依赖 Etherscan**，无备用索引器；缓存 / 限流为**进程内存**，多实例需 Redis 等共享实现；Web 端 E2E 已由 P4-1 Web 阶段落地（`packages/e2e`），扩展 E2E 阶段 1 已恢复（E2E-1～E2E-4 通过），真实链上大批量回归仍归 P4-1 / 后续。

---

## P2：插件多链与钱包能力

| ID   | 事项                                                   | 状态 | 验收口径                                                                                  |
| ---- | ------------------------------------------------------ | ---- | ----------------------------------------------------------------------------------------- |
| P2-1 | 多钱包档案（创建 / 切换 / 删除，按档案隔离账户与站点） | [x]  | 逻辑隔离，切换清空解锁；站点会话与默认账户按档案隔离；手工回归待 P4-1                     |
| P2-2 | 会话级解锁 / 自动锁定                                  | [x]  | 解锁态有 TTL；签名不再每次输入口令；锁定后敏感操作重新验证                                |
| P2-3 | 自定义 RPC 链                                          | [x]  | 可添加 / 编辑 / 删除链；只读 RPC 与切链校验；不破坏内置链                                 |
| P2-4 | Tron DApp：`tronweb` + TronLink 风格注入与签名         | [x]  | 注入目标与 TIP-1193 / TronLink 约定一致；账户请求、消息 / 交易签名可联调                  |
| P2-5 | BTC 钱包与签名                                         | [~]  | 主网 P2WPKH 持有 / 导入 / 生成与 PSBT 本地签名已完成；DApp 交互与广播 / 代广播受 D-3 阻塞 |
| P2-6 | 已连接站点搜索 / 分组 / 导出                           | [x]  | 站点多时可用；不泄露密钥材料                                                              |
| P2-7 | 生产级 DApp 全量验收                                   | [ ]  | 主流 DApp 连接、签名、交易、切链路径回归                                                  |

> **P2-2 执行记录（2026-10-23）**：解密后的 viem 账户仅缓存在 background 内存（`vault/unlockSession.ts`），按签名地址隔离；空闲 TTL 默认 **15 分钟**，可在侧栏「DApp 全局设置 → 账户解锁」调整为 **1–120 分钟**，成功签名 / 广播后重新计时；支持「立即锁定全部」。EVM 的 `personal_sign` / `eth_sign`、EIP-712、`eth_sendTransaction` / `eth_signTransaction` 在解锁态下免重复输入口令，仍保留每个审批弹窗的确认；锁定、TTL 过期、账户已从 vault 删除或 Service Worker 休眠后，下一次签名必须重新输入口令。解锁态不写 `chrome.storage`，不进入 content script / 网页。验证：扩展 `typecheck` / `lint` / `plasmo build`；浏览器手工回归待 P4-1。
>
> **P2-3 执行记录（2026-10-23）**：侧栏「DApp 全局设置 → 网络与自定义 RPC」支持切换内置链、新增 / 编辑 / 删除最多 **20** 个本地自定义 EVM 网络（存储键 `web3_wallet_custom_evm_chains_v1`）。保存时校验 Chain ID 不与内置链 / 已有自定义链重复；新增网络或修改 RPC URL 时调用 `eth_chainId` 确认链一致；RPC URL 仅允许 HTTPS 或 `localhost` / `127.0.0.1` 的 HTTP，拒绝内嵌凭据与 fragment。自定义链进入 `eth_getBalance` / `eth_blockNumber` / `eth_sendRawTransaction` 与 `eth_sendTransaction` / `eth_signTransaction` 的当前链路径；`wallet_switchEthereumChain` 可切换到已配置自定义链，`wallet_addEthereumChain` **不自动添加**未知链（DApp 传入的 `rpcUrls` 不作为信任来源，返回 4902）。RPC URL 不写日志，侧栏仅显示 host。验证：扩展 `typecheck` / `lint` / `plasmo build`；浏览器手工回归待 P4-1。
>
> **P2-6 执行记录（2026-10-25）**：侧栏「DApp 全局设置 → 已连接网站」新增搜索、分组与 CSV 导出。搜索不区分大小写，支持 origin / 公开地址及空格分隔组合词；分组可选不分组、按暴露地址、按授权范围（持久 / 定时 / 仅当前标签）。导出仅针对当前筛选结果，字段限定为站点 origin、公开 EVM 地址、授权范围、标签页 ID 与 ISO 过期时间，并做 CSV 公式注入防护与 UTF-8 BOM；不读取或输出私钥、助记词、口令、RPC URL 等其他配置。视图逻辑集中在 `connectedSitesView.ts`，侧栏只负责交互与展示。验证：扩展 `typecheck` / `lint` / `plasmo build`；临时 Node 脚本覆盖筛选、分组、范围文案与 CSV 内容；浏览器手工回归待 P4-1。
>
> **P2-4 执行记录（2026-10-29，Stage 1）**：新增 MAIN 世界 `contents/inpageTron.ts`，注入 TIP-1193 `window.tron`、TronLink 兼容 `window.tronLink` 与只做签名的 `window.tronWeb`；请求经独立桥接方法 `tron_request`（`{ method, params }`）进入 background，不复用 `eip1193_request`。Stage 1 **仅 TRON 主网**（`0x2b6653dc`），支持 `eth_chainId` / `eth_accounts` / `eth_requestAccounts` / `tron_requestAccounts`（TronLink `{ code: 200 | 4000 | 4001 }`）/ `tron_signMessage`（TIP-191）/ `tron_signMessageV1`（旧式头）/ `tron_signTransaction` / `tron_disconnect`。连接、消息、交易共用 `chrome.storage.session['web3_wallet_pending_tron_v1']` 与 `tabs/tronApproval.tsx`；与四类 EVM 挂起五者互斥。TRON 站点授权独立存 `web3_wallet_tron_site_sessions_v1`，按 `profileId` 隔离并在删除档案 / 关闭标签时修剪，侧栏单独展示 / 撤销。交易签名前强制 `txCheck`（`raw_data` 必须重序列化为同一 `raw_data_hex` 且哈希等于 `txID`），审批预览只取 `raw_data_hex` 反解；拒绝已签名、非 0 `Permission_id`、`auths`、多合约、owner 不匹配、过期与 9 类之外合约。TVM **不新增解锁缓存**，每次审批输入口令。**未做**：测试网 / 网络切换、`tron_signTypedData`、TronLink 其余旧式方法。验证：扩展 `typecheck` / `lint` / `plasmo build`；TronWeb `txCheck` / `deserializeTransaction` 用 9 类合约及篡改、追加合约、类型不匹配用例跑通；浏览器手工回归待 P4-1。
>
> **P2-5 执行记录（2026-10-31，Stage 1）**：新增 `chrome.storage.local['web3_wallet_btc_accounts_bundle_v1']`（`BtcAccountsBundleV1`，记录带 `profileId`，旧记录归入默认档案），仅支持**主网 P2WPKH**（`bc1q…`）；支持压缩 WIF / 64 位十六进制私钥导入与本地生成，生成的 WIF 只在扩展页内存中一次性展示，确认备份后清空、不落盘。新增 `tabs/btcAccounts.tsx`：账户列表（重命名 / 删除 / 排序 / 清空，重复地址检查仅限当前档案）、导入 / 生成、PSBT 预览与签名。PSBT 校验要求全部输入属于所选账户、每个输入带 `witnessUtxo`、无既有签名 / redeem / witness script、仅 `SIGHASH_ALL`、手续费为正、输入 / 输出各 ≤100；手续费超过输入 10% 或 0.01 BTC 时提示复核但不阻断。签名经 `RUNTIME_MSG_BTC_SIGN_PSBT` 在 background 逐次口令解密，返回已 finalize 的 PSBT / raw tx / txid，**不广播**；不做 BTC 解锁缓存，也不接入 DApp 注入。删除档案同时清理其 BTC 账户。验证：扩展 `typecheck` / `lint` / `format:check` / `plasmo build`（产物含 `tabs/btcAccounts.html` 与 background `sign_btc_psbt`）；PSBT finalize / txid 用 bitcoinjs-lib v7 + `@bitcoinerlab/secp256k1` 在 Node 侧验证。**剩余**：DApp 交互与广播 / 代广播受 **D-3** 阻塞；浏览器手工回归待 P4-1。

## P2-1 多钱包档案（已拍板 2026-10-29）

> **拍板结论**：采用**逻辑隔离**（沿用现有逐账户加密记录，不做独立 vault / seed 表）；**切换档案时清空 background 解锁缓存**；**站点会话严格按 `profileId` 隔离**。P2-1 同时覆盖 **EVM + TVM 账户分组**（TVM 仅分组，签名仍未实现）。
>
> **现状**：单一扁平 EVM vault（`web3_wallet_accounts_bundle_v1`）、默认账户 = 列表首项、站点会话按 origin 存一个地址、解锁缓存按地址。

| 决策点    | 已确认口径                                                                                                                                                      | 备注                            |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| 隔离模型  | 逻辑隔离：新增 `profiles` 索引；账户、TVM 账户、站点会话、默认账户、解锁缓存按 `profileId` 过滤；链 / 自定义 RPC / 工具栏模式 / 解锁 TTL / 站点授权策略保持全局 | 不做独立 vault / 仅 UI 分组     |
| 创建恢复  | P2-1 先支持**创建空档案 + 切换**，账户继续由现有 EVM / TVM 管理页导入；引导式助记词创建 / 恢复后续补                                                            | 不引入 seed 表                  |
| 密钥模型  | 沿用现有逐账户加密记录；档案内可含多个助记词来源与私钥账户；新增 HD 账户仍走现有导入流程                                                                        | 记录增加可选 `profileId`        |
| 命名上限  | 档案名 1–32 字符、不区分大小写唯一；最多 10 个档案；每档案最多 50 个账户；账户名沿用 1–48                                                                       | 常量集中在 `walletLimits.ts`    |
| 默认账户  | 每个档案列表首项为默认；连接审批默认选中该地址；列表顺序仅在该档案内生效                                                                                        | 显式 `defaultAccountId`（后续） |
| 切换行为  | 只切换 `activeProfileId`；旧档案站点会话保留但不可见；新档案未连接站点 `eth_accounts` 返回 `[]`；切换时**清空解锁缓存**                                         | 由 Service Worker 统一执行      |
| DApp 通知 | P2-1 **不新增** `accountsChanged` 事件通道；切换后 DApp 需重新调用 `eth_accounts` 或刷新页面                                                                    | 事件广播留待 P2-7               |
| 站点会话  | `SiteAuthSession` 增加 `profileId`；已连接站点页只展示当前档案；删除档案时清理其会话                                                                            | 不跨档案共享                    |
| 删除策略  | 有账户的档案删除需输入档案名确认；删除活动档案后切到最近使用的其他档案；**至少保留一个档案**；提示先备份助记词                                                  | 软删除（暂不做）                |
| 迁移      | 旧数据缺少 `profileId` 时按**稳定的默认档案 ID**读取；不要求口令、不改写原密文；下次写入时补字段                                                                | 幂等，失败保留原数据            |
| 链范围    | P2-1 覆盖 EVM + TVM 账户分组；TVM 签名仍不实现；BTC 钱包后续复用同一模型                                                                                        | 已确认包含 TVM 分组             |
| 暂不做    | 档案级独立密码 / 密钥包装、档案导出、跨档案共享授权、每档案独立链配置、引导式建钱包流程                                                                         | 后续评估                        |

> **实施记录（2026-10-29）**：新增 `web3_wallet_profiles_v1`（档案索引）与 `utils/vault/profiles.ts`；EVM / TVM 账户记录增加可选 `profileId`，读取时缺省归入默认档案；账户列表、增删改、排序、清空、按地址解密均只作用于当前档案。站点会话增加 `profileId`，`loadWalletUiState` 对 UI 只返回当前档案并只修剪当前档案会话。解锁缓存 key 改为 `profileId:address`，切换 / 删除档案由 Service Worker 执行并调用 `lockAllUnlockedAccounts()`。侧栏「DApp 全局设置 → 钱包档案」提供切换、创建、重命名与删除（删除需输入档案名确认）。**未做**：DApp `accountsChanged` 广播、引导式助记词创建、档案级独立口令。验证：扩展 `typecheck` / `lint` / `plasmo build`；浏览器手工回归待 P4-1。

---

## P3：合约与业务主线

| ID   | 事项                                                     | 状态 | 验收口径                                                   |
| ---- | -------------------------------------------------------- | ---- | ---------------------------------------------------------- |
| P3-1 | 业务主线合约（Token / NFT / 质押等至少一条清晰用户故事） | [ ]  | 合约行为、测试与产品验收口径一致；先定主线再做实现         |
| P3-2 | 部署与地址登记流程（脚本 → 地址表 → shared / 配置）      | [ ]  | 可重复部署；地址按 chainId / 环境注入；服务端与 Web 可消费 |
| P3-3 | Tron TVM 合约                                            | [!]  | 另立项；需先确认 Tron 业务范围与资源模型                   |

---

## P4：质量、安全与发布

| ID   | 事项                                              | 状态 | 验收口径                                                                                                                                                    |
| ---- | ------------------------------------------------- | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P4-1 | Web / 扩展 E2E                                    | [~]  | 覆盖登录、签名、广播、余额查询关键路径；CI 可运行（Web 阶段已完成；扩展 E2E-1～4 已通过，CI 与手工回归待补）                                                |
| P4-2 | 安全自检清单                                      | [x]  | 密钥边界、日志脱敏、CORS、CSRF、会话 / 限流、依赖审计逐项通过；清单见 [security.md](./security.md)                                                          |
| P4-3 | 商店物料与首次运行引导                            | [x]  | 商店页、隐私说明、备份与安全提示、安装 / 升级引导（仓库侧完成；实际提交待发布账号）                                                                         |
| P4-4 | 监控与运维                                        | [x]  | 错误率、上游限流、RPC / Etherscan / TronGrid / Esplora 可用性可观测（进程内指标；多实例共享待后续）                                                         |
| P4-5 | 会话安全生产化（HttpOnly Cookie / CSRF / 持久化） | [x]  | 不依赖 `sessionStorage`；跨站部署安全策略明确                                                                                                               |
| P4-6 | 服务端广播 / RPC 转发路径加固与测试补齐           | [x]  | `eth_sendRawTransaction` 移出通用 RPC 白名单；`/tx/broadcast` 有限流；`txBroadcast` / `rpcAllowlist` / `batchSenderBuild` / `balanceReaderQuery` 有直接测试 |

> **P4-6 执行记录（2026-11-28）**：`eth_sendRawTransaction` 已移出通用 RPC 白名单，单笔 / 批量广播均被本地拒绝；`/tx/broadcast` 新增会话地址 + IP 双维度限流（`SERVER_TX_RATE_LIMIT_PER_MINUTE`，默认 10 次/分钟）、429 响应 schema 与 `tx_broadcast` 限流指标。新增 `txSecurity.test.ts` / `evmBuild.test.ts`，直接覆盖广播校验、RPC 白名单、批量交易构造与 `BalanceBatchReader` ABI 调用 / 映射。服务端测试由 23 项增至 **39 项**，全部通过；详见 [apps/server/README.md](../../apps/server/README.md) §4.2 / §6。
>
> **P4-5 执行记录（2026-10-22）**：浏览器 `verify` 写 `wallet_session` HttpOnly Cookie（默认 `SameSite=Lax`、生产 `Secure`）；`/auth/me` 返回 CSRF token，`/tx/broadcast` 与 `/auth/logout` 校验 `x-csrf-token`；无 Origin 的 API 客户端仍走 Bearer。会话支持 `SERVER_SESSION_STORE=file` 原子落盘（默认 `logs/sessions.json`），生产缺 `SESSION_SECRET` 启动失败。CORS 改为允许凭据并放行 `x-csrf-token`。Web `/account` 与 `/balances` 已移除 `sessionStorage`。验证：server 17 项测试、`pnpm typecheck` / `lint` / `build`。跨站部署需同时设置 `SERVER_COOKIE_SAMESITE=none`、`SERVER_COOKIE_SECURE=1` 与 HTTPS；多实例共享（会话 / 限流 / 缓存）仍待 Redis / DB（后续）。
>
> **P4-3 执行记录（2026-10-25）**：新增扩展页 `tabs/welcome.tsx` 与后台启动辅助 `utils/extension/onboarding.ts`。`chrome.runtime.onInstalled` 在**首次安装或版本变化**时打开「安全与使用指南」：安装前台打开、升级后台打开；同版本重载不重复弹页（状态键 `web3_wallet_onboarding_launch_v1`，仅存最近版本号）。引导页覆盖离线备份、逐笔签名核对、本地口令解密、自定义 RPC 信任边界、隐私说明与 manifest 权限用途；侧栏概览新增常驻入口。商店侧新增 [extension-store-listing.md](../product/extension-store-listing.md)（商品文案、截图脚本、隐私实践答复、发布检查清单）与 [extension-privacy-policy.md](../product/extension-privacy-policy.md)（本地数据、RPC / DApp 通信、保留与删除）；`package.json` 更新商店名称与简短描述。验证：扩展 `typecheck` / `lint` / `plasmo build`。**实际商店提交仍需**公开隐私政策 URL、支持链接、商店账号与 4–5 张无敏感数据的截图；当前 `host_permissions` 含 `https://*/*` 以支持自定义 RPC，后续可评估 optional host permissions。
>
> **P4-4 执行记录（2026-10-25）**：新增 `GET /metrics`（Prometheus text format），仅在配置 `SERVER_METRICS_TOKEN` 时启用，要求 `Authorization: Bearer <token>`（常量时间比较）；未配置返回 404。指标覆盖 HTTP 请求 / 4xx / 5xx / 耗时、本地 auth / 余额限流拒绝，以及 RPC / Etherscan / TronGrid / Esplora 的成功 / 失败 / 上游限流 / 最近成败时间戳 / Etherscan 冷却剩余时间；标签只含路由模板、方法、状态码与上游名，不含地址、URL、API Key 或请求体。实现见 `src/observability/metrics.ts`、`prometheusText.ts`、`src/routes/metrics.ts`；HTTP 采集在 `app.ts` 的 `onResponse`，上游封装覆盖 `rpcForward` / `etherscanV2` / `tronGrid` / `esplora` / `balanceReaderQuery`。验证：server `typecheck` / `lint` / `test`（23 项）。**边界**：指标为进程内存、单实例；多实例共享限流 / 缓存 / 会话仍需 Redis / DB，告警规则与仪表盘由部署侧配置。
>
> **P4-1 执行记录（2026-10-28，Web 阶段）**：新增 `packages/e2e`（`@plugin/e2e`），Playwright 启动三个本地进程——Next dev（`127.0.0.1:3100`）、真实 Fastify（`127.0.0.1:8788`）与假上游（`127.0.0.1:8799`，EVM JSON-RPC / Etherscan / TronGrid / Esplora）。`support/mockWallet.ts` 注入 EIP-6963 / EIP-1193 mock provider，页面只转发请求，签名在 Node 侧用公开 Hardhat 测试账户完成。用例覆盖 `/account` 连接 → challenge → `personal_sign` → HttpOnly Cookie 会话 → `eth_signTransaction` → 服务端广播 → 刷新恢复会话，以及 EVM 原生 + ERC-20、Tron TRX + TRC-20、BTC 已确认余额。余额用例先等待客户端「服务状态」探测完成再输入，规避 hydration 前填写受控 textarea 的竞态。根命令 `pnpm test:e2e`；CI 新增独立 `e2e` job（安装 Chromium 后执行）。验证：`@plugin/e2e` `typecheck` / `lint`、4 项 E2E 连续两次通过。
>
> **P4-1 执行记录（2026-11-02，扩展阶段 1）**：恢复扩展 E2E，新增独立配置 [`packages/e2e/playwright.extension.config.ts`](../../packages/e2e/playwright.extension.config.ts) 与 `tests-extension/`，Playwright 以 `launchPersistentContext` + `--load-extension` 加载 `apps/extension/build/chrome-mv3-prod`；每个用例独立临时用户目录，扩展 ID 从 Service Worker URL 获取。`support/buildExtension.ts` 在全局 setup 先构建 `@plugin/shared` 与扩展，本地调试可设 `E2E_EXTENSION_SKIP_BUILD=1` 复用产物。E2E-1 断言安装引导页自动打开；E2E-2 用公开 Hardhat 测试私钥导入账户，断言加密字段存在、明文私钥 / 口令不落盘且刷新后持久化；E2E-3 / E2E-4 用 `127.0.0.1` 本地 DApp 页完成连接审批、`personal_sign`（viem `verifyMessage`）与 `eth_signTransaction`（viem 解析已签名 RLP、校验 chainId / nonce / to / value / gas / gasPrice 并恢复签名地址），不访问真实链、不广播交易。根命令 `pnpm test:e2e:extension`；验证：`@plugin/e2e` `typecheck` / `lint`、3 项扩展 E2E 通过。**已知限制**：扩展仅在 **headed** Chromium 加载，Linux CI 需 xvfb；E2E-5 CI 集成与 E2E-6 手工回归仍待补。

> **P4-1 后续 TODO（扩展 E2E）**：Web 阶段已交付，扩展阶段 1（E2E-1～E2E-4）已完成；剩余项按下列任务推进，完成一项勾选一项。
>
> - [x] **E2E-1 测试夹具**：用 Playwright `launchPersistentContext` 加载 `plasmo build` 产物，每个用例独立临时用户目录，从 Service Worker URL 读取扩展 ID 并断言就绪。
> - [x] **E2E-2 钱包初始化**：在全新 profile 中导入**公开 Hardhat 测试私钥**（扩展尚无引导式助记词创建流程），断言加密字段存在、明文私钥 / 口令不落盘且刷新后持久化。
> - [x] **E2E-3 DApp 连接**：页面由本地 `127.0.0.1` HTTP server 提供（未依赖 Web `/wallet`），触发 `eth_requestAccounts`，在扩展审批页完成连接并断言 `eth_accounts`。
> - [x] **E2E-4 签名与交易**：覆盖 `personal_sign` / `eth_signTransaction` 审批；签名结果在 Node 侧用 viem 验证，扩展 E2E **不广播**，服务端广播由 Web E2E 覆盖。
> - [ ] **E2E-5 CI 集成**：确定 Linux Chromium 加载 MV3 扩展的运行方式（**headed + xvfb**，headless 无法加载）、构建缓存、失败截图与 trace，并与 Web E2E 分 job 或分步执行。
> - [~] **E2E-6 文档与回归**：已更新 `extension.md`、`web.md`、`security.md`、根 `README`、`docs/README` 与 [runbook · extension-mv3.md](../runbook/extension-mv3.md)；**手工回归清单尚未执行**。

---

## 待拍板 / 调研

| ID  | 事项                                     | 状态 | 说明                                                                                                       |
| --- | ---------------------------------------- | ---- | ---------------------------------------------------------------------------------------------------------- |
| D-1 | EVM 目标链、测试网 / 主网、RPC 供应商    | [!]  | 影响 `SERVER_RPC_URL`、Web 默认链与合约地址表                                                              |
| D-2 | Tron 网络与 API Key 策略                 | [!]  | 主网 / 测试网、TronGrid 配额与限流                                                                         |
| D-3 | BTC 是否提供代广播及合规边界             | [!]  | 扩展已支持主网 P2WPKH 本地 PSBT 签名（不广播）；广播 / 代广播与合规边界待确认                              |
| D-4 | 批量查询限额 / QPS / 缓存 / 是否登录可见 | [x]  | 已拍板：每链 ≤20；匿名 30 / 登录 120 次/分钟；缓存 15s + stale 5min；匿名可用、登录限额更高（实现见 P1-2） |
| D-5 | ERC-4337 调研                            | [ ]  | UserOperation / Bundler / Paymaster 在资金分散 / 归集场景的可行性；结论前不绑定实现                        |

---

## 相关文档

- 技术与接口：[TECHNICAL-SOLUTION.md](./TECHNICAL-SOLUTION.md) §5.2 / §8 / §9 / §10
- 服务端：[server.md](./server.md)、[prd-server.md](../product/prd-server.md)
- Web：[web.md](./web.md)、[prd-web.md](../product/prd-web.md)
- 扩展：[extension.md](./extension.md)、[prd-extension.md](../product/prd-extension.md)
- 合约：[contracts.md](./contracts.md)、[prd-contracts.md](../product/prd-contracts.md)
- 排障：[runbook/issues-and-solutions.md](../runbook/issues-and-solutions.md)
