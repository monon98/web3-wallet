# Runbook：工具链与仓库

本文档由团队在排障后**按需追加**；描述中勿包含真实 API Key、私钥或助记词。

**索引**：[issues-and-solutions.md](./issues-and-solutions.md)

---

## AI 编码配置迁移（Cursor → OpenCode）

- **现象**：仓库早期规则与忽略配置面向 Cursor（`.cursor/rules/*.mdc`、`.cursorignore`），OpenCode 不会自动加载。
- **处理**：已迁移为 OpenCode 配置——全仓规则在 [`.opencode/rules/`](../../.opencode/rules/)（由根目录 [opencode.json](../../opencode.json) 的 `instructions` 加载）；子项目规则改为嵌套 `AGENTS.md`（`apps/extension/`、`packages/ui/`、`.../utils/bridge/`）；检索排除改为 `opencode.json` 的 `watcher.ignore`。说明见 [OpenCode 配置](../engineering/opencode/OPENCODE-SETUP.md)。

## 扩展包名与路径不一致

- **现象**：根目录脚本使用 `pnpm --filter web3-wallet`，而物理路径为 `apps/extension`。
- **处理**：以 `apps/extension/package.json` 的 `name` 为准；文档见 [工程文档 · 扩展](../engineering/extension.md)。

## Windows：仓库改名 / 移动后 node_modules 工具链失效（Junction 指向旧路径）

- **现象**：重命名或移动仓库目录后，`pnpm typecheck` / `lint` / `prettier` 等全部报 `Cannot find module ...\node_modules\<包>\...`（如 `apps/server/node_modules/typescript`），即使 `D:\Code\<旧目录>` 已不存在或已改名。
- **根因**：pnpm 在 Windows 以**绝对路径**创建 Junction（`node_modules` 顶层包链接与各 workspace 包内链接），目录改名后链接不随移动更新；`Get-Item <链接> | Format-List LinkType,Target` 可见 Target 仍是旧绝对路径。
- **处理**：在仓库根执行 `$env:CI='true'; pnpm install --frozen-lockfile` 重新链接（store 缺包时会重新下载）。**勿省略 `CI=true`**：pnpm 检测到模块目录不一致时会弹出 “modules directories will be removed and reinstalled from scratch. Proceed?” 交互确认，后台 / 自动化执行会被卡住或中止。

## Web 引用 `@plugin/ui` 时共享组件样式缺失（UnoCSS 未扫描 packages/ui）

- **现象**：`/balances`（原 `/gateway`）等引用 `@plugin/ui` 的 Web 页面中，`PanelSection` 没有内边距、`SelectField` / `TextArea` 没有边框、`UiButton` 只剩文字；DevTools 中元素 class 正常，但 computed `padding` 为 `0`。
- **根因**：扫描路径写在 `apps/web/postcss.config.mjs` 的 `@unocss/postcss` 插件选项 `content` 中；当前 `@unocss/postcss@66.6.7` 只读取 `apps/web/uno.config.ts` 的 `content.filesystem`，**插件选项被忽略**。`apps/web/src` 自身的类仍能生成，而 `../../packages/ui/src` 的类从未进入 CSS，表现为只有共享组件缺样式。
- **处理**：
  1. 在 `apps/web/uno.config.ts` 增加 `content.filesystem`（`./src/**/*.{html,js,ts,jsx,tsx}` 与 `../../packages/ui/src/**/*.{ts,tsx}`），并移除 postcss 插件里的 `content`。
  2. 重启 `pnpm dev:web`（或触发 Turbopack 重新生成 CSS）并刷新页面。
  - 扩展侧一直使用 `apps/extension/uno.config.ts` 的 `content.filesystem`，不受影响。
- **验证**：DevTools 中 `.p-4` / `.block` 等规则存在；`PanelSection` computed padding 为 `16px`，输入框有边框、`UiButton` 有配色。

## Playwright E2E：Next.js hydration 竞态导致余额表单输入丢失

- **现象**：`pnpm test:e2e` 的余额用例偶发失败；失败快照中 textarea 同时包含默认地址与测试地址，提交后提示「地址格式无效」，或点击「查询余额」后没有结果。单跑某条用例可能通过，整套运行更容易复现。
- **根因**：Playwright 在 Next dev 页面 **hydration 完成前**执行 `fill` / `click`；受控 textarea 的 React state 尚未接管，输入被 SSR 默认值覆盖或拼接。
- **处理**：输入前先等待一个**只在客户端渲染**的信号。余额页等待 TanStack Query 的「服务状态」出现（如 `每链最多 20 个地址`），再 `fill` 并断言 `toHaveValue`，最后点击查询；复用 [balances.spec.ts](../../packages/e2e/tests/balances.spec.ts) 的 `queryBalance` 辅助函数。
- **验证**：`pnpm test:e2e` 连续两次 4 项通过。

## E2E 假 Etherscan 的 `TokenDivisor` 语义

- **现象**：ERC-20 用例期望展示 `2.5`，页面实际显示 `416666.666666`。
- **根因**：本仓契约中的 `TokenDivisor` 是**除数原值**（Web 使用 `tokenAmountDisplay(quantity, divisor)`），假上游错填为小数位数 `6`；`2500000 / 6` 得到错误展示。
- **处理**：固定假数据使用 `TokenQuantity: '2500000'`、`TokenDivisor: '1000000'`；新增 E2E 假数据时保持同一语义。

## GitHub Actions：pnpm 版本重复导致 ERR_PNPM_BAD_PM_VERSION

- **现象**：CI 在 `pnpm/action-setup@v4` 步骤失败：`Multiple versions of pnpm specified`，同时列出 action 的 `version: 9` 与 `package.json` 的 `packageManager: pnpm@9.15.4`。
- **根因**：仓库用 `packageManager` 固定 pnpm 版本，而 workflow 又通过 `with.version` 指定了另一个版本；action-setup v4 将两者视为冲突。
- **处理**：删除 `pnpm/action-setup` 的 `with.version`，只保留 `uses: pnpm/action-setup@v4`，由 `packageManager` 决定版本；升级 pnpm 时只改根 `package.json` 的 `packageManager` 并更新 `pnpm-lock.yaml`。`ci.yml` 与 `extension-store-submit.yml` 均需保持一致。
- **验证**：GitHub Actions 的 `js` / `e2e` job 能通过 pnpm 安装步骤。

## GitHub Actions：Node 22 / 24 的 Prettier 导入排序不一致

- **现象**：本地 Node 24 执行 `pnpm lint` 通过，GitHub Actions 的 Node 22 却在服务端测试文件报 `prettier/prettier`，要求把 `fastify` 移到 `node:test` 前；在 CI 执行 `--fix` 后又会导致本地失败。
- **根因**：`@ianvs/prettier-plugin-sort-imports` 在加载时通过当前 Node 的 `module.builtinModules` 构造 `<BUILTIN_MODULES>` 正则。Node 22 的列表没有 `node:test`，于是把它误归为第三方模块；Node 24 已列出，两个版本因此生成相反顺序。
- **处理**：根目录与扩展的 `.prettierrc.mjs` 使用 `builtinModules` 加显式 `node:test`、`node:test/reporters` 生成稳定正则，并直接放进 `importOrder`，不再依赖会随 Node 版本变化的 `<BUILTIN_MODULES>` 展开结果；全仓配置引用的排序插件也在根 `devDependencies` 中显式声明。
- **验证**：分别用 Node 22 与 Node 24 执行 Prettier 检查均通过，再运行 `pnpm lint` 和服务端测试。
