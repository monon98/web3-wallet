# Runbook：CI / 合约

本文档由团队在排障后**按需追加**；描述中勿包含真实 API Key、私钥或助记词。

**索引**：[issues-and-solutions.md](./issues-and-solutions.md)

---

## `forge-std` 缺失导致 `forge test` 失败

- **现象**：克隆后 `packages/contracts/lib` 为空。
- **处理**：在 `packages/contracts` 下执行 `forge install --no-commit foundry-rs/forge-std@v1.17.0`（版本与 [foundry.lock](../../packages/contracts/foundry.lock) 一致，见根 [README.md](../../README.md)）。

## `foundry.lock` 锁定失效：`forge install` 不带版本号会忽略 lock

- **现象**：`packages/contracts/foundry.lock` 记录了 `forge-std` 的版本（如 `v1.17.0`），但 CI 或本地执行 `forge install --no-commit foundry-rs/forge-std`（**不带版本号**）后，实际装到的是**最新 tag**，且 `foundry.lock` 被**改写**——锁定形同虚设，依赖版本随时间漂移。
- **根因**：实测（Foundry 1.8.6）——`forge install` 在**未显式指定版本**时**不读取** `foundry.lock`，直接取仓库最新 tag 并回写 lock。判别方法：把 lock 指向一个旧 tag（如 `v0.1.0`），再执行不带版本号的 `forge install`，实测装出的是 `v1.17.0` 且 lock 被覆盖。
- **处理**：
  1. **始终显式指定版本**：`forge install --no-commit foundry-rs/forge-std@v1.17.0`。实测该写法装出的 commit 与 lock 一致，且**不会改写** lock。
  2. **版本号需与 `packages/contracts/foundry.lock` 保持一致**——两处改动要同步，否则 CI 装到的版本与 lock 记录不符。
  3. CI 的 `contracts` job 已按此改为显式版本（见 [ci.yml](../../.github/workflows/ci.yml)）。
- **注意**：`forge install` 依赖 git 仓库与 submodule，在**空目录**中会报 `git submodule exited with code 128`；测试/复现时需先 `git init` 并配置 `user.name` / `user.email`。

## Agent 调用 WSL 内的 Foundry：`forge: command not found`

- **现象**：在 WSL 里执行 `forge build` 报 `forge: command not found`；或 `~/.bashrc` 里明明加了 PATH 却不生效。
- **根因**：Ubuntu 默认 `~/.bashrc` 顶部有「非交互 shell 提前返回」的 guard（`case $- in *i*) ;; *) return;; esac`），**guard 之后**的内容在非交互 shell 中不执行。Foundry 的 PATH 导出若追加在文件末尾，只有交互式终端有效，Agent 的脚本式调用（`bash -lc`、`bash script.sh`）读不到。
- **处理**：把导出语句放在 `~/.bashrc` **首行**（guard 之前）：
  ```bash
  export PATH="$HOME/.foundry/bin:$PATH"  # Foundry
  ```
  并用 `bash -lc 'command -v forge'` 验证应输出 `/home/<user>/.foundry/bin/forge`。
- **注意**：非交互 shell（`bash script.sh`）即使 `.bashrc` 配置正确也**不会**读 `.bashrc`，必须用 `bash -lc` / `bash --login -c` 调用。
- 完整调用方式与故障速查见 [engineering/wsl-foundry.md](../engineering/wsl-foundry.md)。

## WSL NAT 模式下的代理告警与 `Wsl/E_ACCESSDENIED`

- **现象**：从 PowerShell 调 `wsl.exe` 时输出 `wsl: 检测到 localhost 代理配置，但未镜像到 WSL`；在受限沙箱中调用则报 `Wsl/E_ACCESSDENIED`。
- **根因**：前者是 Windows 侧设置了 localhost 代理，而 WSL2 NAT 模式不支持把 localhost 代理镜像进来；后者是宿主进程以 **Low Integrity** 令牌运行，WSL 命名管道需要中等完整性级别。
- **处理**：调用 `wsl.exe` 前清除代理变量（`http_proxy` / `https_proxy` / `HTTP_PROXY` / `HTTPS_PROXY` / `all_proxy` / `ALL_PROXY` / `no_proxy` / `NO_PROXY`）；`E_ACCESSDENIED` 需以更高权限运行该次调用。优先改用直连发行版的 `wsl` 工具，可绕开 PowerShell 的多层引号转义问题。
- 详见 [engineering/wsl-foundry.md](../engineering/wsl-foundry.md) §3。

## `git submodule status` 在 PowerShell 中无输出

- **现象**：仓库根执行 `git submodule status` **没有任何输出**（看起来像"没反应"）。
- **根因**：两个叠加因素。① 本仓 `packages/contracts/lib/forge-std` 虽有完整源码与 `.git` 指针文件，但**未提交进 git**——根 `.gitmodules` 处于未跟踪状态（`git status` 显示 `?? .gitmodules`），索引中也没有 `mode 160000` 的 gitlink 条目；`git submodule status` 只遍历索引里的 gitlink，遍历不到即**无输出且退出码 0**（不是失败）。② Git for Windows 的 `git submodule` 会 fork `sh.exe`，在受限环境下直接 fatal error（`couldn't create signal pipe, Win32 error 5`，退出码 66），错误常被 PowerShell 吞掉。
- **处理**：当前仓库无需 `git submodule update --init --recursive`（索引中无 gitlink，命令无对象可更新）；换机器克隆后按 [ci-contracts.md](#forge-std-缺失导致-forge-test-失败) 用 `forge install --no-commit foundry-rs/forge-std` 拉取依赖。若要让子模块被正式跟踪，需先调整 `.gitignore` 中的 `packages/contracts/lib/` 忽略规则，再 `git submodule add` 并提交 `.gitmodules` 与 gitlink。
- **排查建议**：需要在 WSL 内查看 git 子模块状态时，用 WSL 原生 git（不经 `sh.exe`），如 `wsl -d Ubuntu -- bash -lc 'cd /mnt/d/Code/web3-wallet && git submodule status'`。

## `forge build` 报 `Literal is too large to fit in uint256`（TokenPermit `_S_MAX`）

- **现象**：`forge build` 失败：
  ```
  Error (7407): Type int_const ... is not implicitly convertible to expected type uint256.
                 Literal is too large to fit in uint256.
  ```
  报错位置为 `packages/contracts/src/eth/TokenPermit.sol` 第 35 行的 `_S_MAX` 常量。
- **根因**：`_S_MAX` 的十六进制字面量写成 **65 位**（多了一个尾位 `E`），超过 `uint256` 的 64 位上限，属源码缺陷；与 Foundry 版本、WSL 调用方式无关。
- **处理**：改为 secp256k1 曲线阶 `n` 的二分之一向下取整 `n / 2`（64 位 / 255 bit）：
  ```solidity
  uint256 private constant _S_MAX = 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0;
  ```
  该常量用于 `permit` 的 ECDSA **签名可锻性**校验（仅接受 `s <= n / 2` 的低半区签名）。修复后 `forge build` 通过，`TokenPermit` 3 个测试全部通过。
- **校验常量位宽**：可用 `python3 -c "print((0x... ).bit_length())"` 确认不超过 256；**注意** PowerShell 的 `[BigInteger]::Parse(..., HexNumber)` 会按**有符号**解析 64 位十六进制（高位为 1 时得到负数），比较结果失真，不适合做这项校验。
