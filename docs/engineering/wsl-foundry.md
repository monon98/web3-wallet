# 子项目：Agent 通过 WSL 调用 Linux 侧 Foundry

本文说明 **AI Agent（DSH / OpenCode 等）如何在 Windows 主机上调用 WSL 里的 Foundry**，编译与测试本仓 `packages/contracts`。

适用范围：本仓库 `packages/contracts` 的 Solidity 编译 / 测试 / 本地链；不涉及 CI（CI 见 [../runbook/ci-contracts.md](../runbook/ci-contracts.md)）。

---

## 1. 前提：为什么走 WSL

本机 Foundry 安装在 **WSL（Ubuntu）** 内，而非 Windows：

| 项 | 值 |
|---|---|
| 发行版 | `Ubuntu`（WSL2） |
| Linux 用户 / HOME | `lwj` / `/home/lwj` |
| Foundry 安装目录 | `/home/lwj/.foundry/bin`（`forge` / `cast` / `anvil` / `chisel` / `solar`） |
| 实际版本目录 | `/home/lwj/.foundry/versions/foundry-rs/foundry/v1.8.6/` |
| 实测版本 | Foundry **1.8.6**（`forge` / `cast` / `anvil` 同版本） |
| 仓库在 WSL 中的路径 | `/mnt/d/Code/web3-wallet`（D 盘经 `drvfs` 挂载） |
| 合约包路径 | `/mnt/d/Code/web3-wallet/packages/contracts` |

Windows 侧**没有** Foundry，因此 Agent 执行 `forge build` / `forge test` 必须经由 WSL。

## 2. 前置：WSL 侧的 Foundry PATH 配置

Foundry 的可执行文件不在默认 `PATH` 中，需在 `~/.bashrc` 里导出。

**关键**：Ubuntu 默认 `~/.bashrc` 顶部有「非交互 shell 提前返回」的 guard：

```bash
case $- in
    *i*) ;;
      *) return;;
esac
```

该 guard **之后**的内容在非交互 shell 中不会执行。因此 export 必须写在 **guard 之前（文件首行）**，否则只有交互式终端能用 `forge`，而 Agent 的非交互调用会 `command not found`。

已生效的配置（`~/.bashrc` 第 1 行）：

```bash
export PATH="$HOME/.foundry/bin:$PATH"  # Foundry
```

验证：

```bash
grep -n foundry ~/.bashrc          # 应输出：1:export PATH="$HOME/.foundry/bin:$PATH"  # Foundry
bash -lc 'command -v forge'        # 应输出：/home/lwj/.foundry/bin/forge
```

> 交互式终端需 `source ~/.bashrc` 或重开窗口才会生效；Agent 用 `bash -lc` / `bash --login` 调用则自动生效。

## 3. Agent 调用方式

### 3.1 推荐：DSH 的 `wsl` 工具（直连发行版）

`wsl` 工具**直连指定发行版**，不经过 Windows PowerShell，也就不受 PowerShell 引号转义与代理变量影响：

```bash
# 在 wsl 工具中执行，distro 指定 Ubuntu
bash -lc 'cd /mnt/d/Code/web3-wallet/packages/contracts && forge build'
```

或分步执行（每步都用登录 shell）：

```bash
bash -lc 'cd /mnt/d/Code/web3-wallet/packages/contracts && forge test'
```

要点：

- **必须用登录 shell**：`bash -lc '…'` 或 `bash --login -c '…'`。非交互 shell 不读 `~/.bashrc`，`forge` 会 `command not found`。
- **路径用 WSL 形式**：`/mnt/d/Code/web3-wallet/...`，不是 `D:\Code\web3-wallet`。
- **需要指定发行版**：本机默认发行版为 `docker-desktop`（仅 Docker 用），不指定会落到错误的发行版。

### 3.2 备选：从 PowerShell 调 `wsl.exe`

当需要在 Windows 侧脚本里串联时使用：

```powershell
# 先清除代理变量：WSL 为 NAT 模式，不支持 localhost 代理
Get-ChildItem env: | Where-Object Name -match 'proxy' |
  ForEach-Object { Remove-Item -Path "env:$($_.Name)" -ErrorAction SilentlyContinue }

& "$env:SystemRoot\System32\wsl.exe" -d Ubuntu -- bash -lc 'cd /mnt/d/Code/web3-wallet/packages/contracts && forge build'
```

坑位：

| 现象 | 原因 | 处理 |
|---|---|---|
| `wsl: 检测到 localhost 代理配置，但未镜像到 WSL` | Windows 侧设了 localhost 代理，WSL NAT 模式不支持 | 调用前 `Remove-Item env:*proxy*`（如上） |
| 输出被截断 / 命令报语法错误 | PowerShell → `wsl.exe` → bash 的**多层引号**转义 | 复杂命令写成 `.sh` 脚本再 `bash <script>`；或改用 `wsl` 工具 |
| `Wsl/E_ACCESSDENIED` | 宿主以 **Low Integrity** 令牌运行（受限沙箱），WSL 命名管道需中等完整性 | 以更高权限运行该调用 |

### 3.3 复杂命令：写脚本再执行

多层引号是 PowerShell 路径最常见的失败点。推荐把逻辑写进 WSL 内的脚本：

```bash
# wsl 工具中执行
cat > /home/lwj/task.sh <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
cd /mnt/d/Code/web3-wallet/packages/contracts
forge build
EOF
bash -lc /home/lwj/task.sh
```

或用 `wsl-write` 直接写入脚本文件（需指定 `distro`），再 `bash` 执行。

## 4. 常见故障速查

| 现象 | 根因 | 处理 |
|---|---|---|
| `forge: command not found` | 用的是非交互 shell，未读 `~/.bashrc` | 改用 `bash -lc` / `bash --login -c` |
| `forge: command not found`（已用登录 shell） | export 写在 `~/.bashrc` guard 之后 | 把 export 移到文件**首行** |
| `Wsl/E_ACCESSDENIED` | 宿主低完整性令牌 | 提升该次调用权限后重试 |
| `检测到 localhost 代理配置` | Windows 代理未镜像进 WSL | 调用前清除 `*proxy*` 环境变量 |
| PowerShell 中命令被截断 | 多层引号转义 | 改用脚本文件，或改用 `wsl` 工具 |
| `git submodule status` 在 PowerShell 无输出 | Git for Windows 会 fork `sh.exe`，受限环境下 fatal error（exit 66） | 在 WSL 侧执行（原生 git，无此问题） |

## 5. 编译产物与 Git 状态

- `forge build` 产物写入 `packages/contracts/out/`（已 `.gitignore` 忽略）。
- `packages/contracts/lib/` 同样被 `.gitignore` 忽略，其中 `forge-std` 为**未提交进 git 的本地依赖**：
  - 根目录 `.gitmodules` 声明了 `packages/contracts/lib/forge-std`，但该文件**未跟踪**（`git status` 显示 `?? .gitmodules`）。
  - 索引中没有 `mode 160000` 的 gitlink 条目，因此 `git submodule status` **遍历不到任何子模块 → 无输出且退出码 0**（不是失败）。
  - 这意味着 `git submodule update --init --recursive` 目前**无实际作用**；换机器克隆后应改用 `forge install --no-commit foundry-rs/forge-std@v1.17.0`（见根 [README.md](../../README.md) 与 [../runbook/ci-contracts.md](../runbook/ci-contracts.md)）。
- `packages/contracts/foundry.lock` **已提交**，记录 `forge-std` 的锁定版本（`v1.17.0`）。安装依赖时须**显式指定版本**：`forge install` 不带版本号时会忽略 lock、拉取最新 tag 并改写 lock，锁定即失效（详见 [../runbook/ci-contracts.md](../runbook/ci-contracts.md)）。

## 6. 已修复：`TokenPermit` `_S_MAX` 常量溢出（曾阻塞编译）

**历史现象**：`forge build` 失败——

```
Error (7407): Type int_const ... is not implicitly convertible to expected type uint256.
               Literal is too large to fit in uint256.
```

报错位置为 [`packages/contracts/src/eth/TokenPermit.sol`](../../packages/contracts/src/eth/TokenPermit.sol) 第 35 行的 `_S_MAX` 常量。

**根因**：该字面量写成 **65 位十六进制**（多了一个尾位 `E`），`uint256` 上限为 64 位，故 solc 拒绝编译。正确值为 secp256k1 曲线阶 `n` 的二分之一向下取整 `n / 2`，即 64 位（255 bit）字面量。

**处理**：删除多余尾位，改为

```solidity
uint256 private constant _S_MAX = 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0;
```

该常量用于 `permit` 的 ECDSA **签名可锻性**校验（仅接受 `s <= n / 2` 的低半区签名）。修复后 `forge build` 通过，`TokenPermit` 的 3 个测试（含真实签名路径 `test_PermitThenTransferFrom`）全部通过。

## 7. 速查命令

```bash
# 版本确认
forge --version && cast --version && anvil --version

# 编译 + 测试（本仓合约包）
cd /mnt/d/Code/web3-wallet/packages/contracts
forge build
forge test

# 本地链
anvil                      # 默认监听 127.0.0.1:8545
cast chain-id --rpc-url http://127.0.0.1:8545
```

> 从 **Windows 侧**访问 WSL 内 `anvil`：`anvil` 监听 `0.0.0.0` 时可用 `http://localhost:8545`；WSL2 NAT 模式下需确认端口转发，或改用 `wsl hostname -I` 拿到的 WSL IP 直连。
