<p align="center">
  <img src="docs/images/zh-CN/banner.svg" alt="Pare-DSH —— 在 DeepSeek Harness 里使用 Pare 的 AI 磁盘调查" width="100%">
</p>

<p align="center">
  <a href="README.md">English</a> · <b>简体中文</b> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a>
</p>

<p align="center">
  <img alt="npm" src="https://img.shields.io/npm/v/@drag0nm/pare-dsh?style=flat-square&color=3a3a3a&labelColor=1b1b1b">
  <img alt="DeepSeek Harness" src="https://img.shields.io/badge/DeepSeek%20Harness-0.4.0--rc.2-3a3a3a?style=flat-square&labelColor=1b1b1b">
  <img alt="Pare core" src="https://img.shields.io/badge/Pare%20core-0.4.2-3a3a3a?style=flat-square&labelColor=1b1b1b">
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows-3a3a3a?style=flat-square&labelColor=1b1b1b">
  <img alt="License" src="https://img.shields.io/badge/license-MIT-3a3a3a?style=flat-square&labelColor=1b1b1b">
</p>

# Pare-DSH

让终端智能体直接跑 shell 命令清理磁盘风险太高，而人工翻目录排查又太慢。Pare-DSH 将 [Pare](https://github.com/DRAG0NM/Pare) 的只读磁盘调查工具与可撤回的隔离区清理接入 DeepSeek Harness（DSH），任何改盘操作或敏感文件读取都必须先经过 DSH 的一次性人工审批。

<p align="center">
  <img src="docs/images/zh-CN/demo.gif" alt="DSH 会话：扫描、调查、审批和清理报告" width="100%">
</p>
<p align="center"><sub>在真实的 DSH 会话中对演示文件夹录制。</sub></p>

## 功能特性

- **DSH 原生只读调查。** 启动常驻 `pare serve` 进程（通过 stdio 收发 `pare.serve/1` JSON），为智能体注册扫描、文件头/文本查看、已装软件、运行进程与系统诊断工具。
- **一次性 `allowed-once` 审批闸门。** `pare_execute`、`pare_undo`、`pare_purge` 与 `pare_read_sensitive` 均触发 DSH 审批提示，拒绝、取消或超时一律失败关闭。
- **防篡改清理方案。** 审批清单直接由插件本地缓存的清理方案生成，不采信模型传入的描述文本；清理 ID 30 分钟过期，且最多执行一次。
- **默认可撤回隔离。** 文件先移入同盘隔离区，不直接永久删除，可通过 `pare_undo` 按批次恢复。
- **固定核心与哈希校验。** 自动按用户下载并校验固定版本的 `pare-0.4.2` 核心（`pare-0.4.2-win-x64.exe`），每次启动进程前再次校验 SHA-256。

## 安装

```powershell
dsh plugin --profile web add @drag0nm/pare-dsh
```

重启该 profile（例如 `dsh web`）即可。不需要任何配置。首次启动时，插件会下载固定版本的 Pare 核心并校验（见[配置与核心选项](#配置与核心选项)）。

## 细看

<table>
  <tr>
    <td width="50%"><img src="docs/images/zh-CN/approval.png" alt="列出确切文件的 DSH 审批提示"><br><sub><b>审批</b> —— 提示在任何文件移动之前列出确切的文件。</sub></td>
    <td width="50%"><img src="docs/images/zh-CN/result.png" alt="清理后智能体给出的报告"><br><sub><b>结果</b> —— 清理后智能体的报告，说明保留了什么以及原因。</sub></td>
  </tr>
</table>

## 工具

插件启动一个常驻的 `pare serve` 进程（协议 `pare.serve/1`，通过标准输入输出收发按行分隔的 JSON），并注册下列工具。扫描索引保存在这个进程里，所以调查类工具要先调用 `pare_scan`。

| 工具 | 作用 | 需要批准 |
|---|---|:---:|
| `pare_scan` | 只读扫描一个盘或目录，在核心进程里保留索引 | 否 |
| `pare_scan_overview`、`pare_list_dir`、`pare_find_large_files`、`pare_same_size_files`、`pare_breakdown`、`pare_file_head`、`pare_read_text`、`pare_path_info`、`pare_installed_programs`、`pare_running_processes`、`pare_run_diagnostic` | 核心提供的只读调查工具。列表在插件启动时向核心询问（`hello`），随核心版本变化 | 否 |
| `pare_read_sensitive` | 读取被 Pare 标为敏感的文件内容（密钥、`.env`、浏览器登录数据、凭据库） | 是，每次 |
| `pare_prepare_cleanup` | 登记要移入隔离区的路径和受支持的动作模板，返回清理 id。此时不改动任何东西 | 否 |
| `pare_execute` | 按 id 执行一份已准备的清理 | 是 |
| `pare_list_quarantine` | 列出本地盘上的隔离批次及其内容 | 否 |
| `pare_undo` | 把一个隔离批次恢复到原位置，不覆盖已占用原路径的文件 | 是 |
| `pare_purge` | 永久删除一个隔离批次以释放空间，无法恢复 | 是 |

插件不提供原始 shell 命令。DSH 自带的 bash 工具有它自己的审批。

## 审批与安全

插件监听 DSH 的 `tools/pre-execute`，对 `pare_execute`、`pare_undo`、`pare_purge` 和 `pare_read_sensitive` 返回 `{kind: 'ask'}`。DSH 通过自己的审批服务询问你：只有一次性的 `allowed-once` 才会放行；你拒绝、取消，或没有可回答的一方时，调用一律被拒绝（失败即关闭）。每次询问都记入会话审计日志。

- `pare_execute` 的审批提示由插件保存的方案生成，列出确切的路径、管理员权限需求与模板命令，不取自模型的描述。
- 未知、已过期（含精确到期边界）以及重新扫描之前的清理 id 会被直接拒绝，不会弹出询问。一个清理 id 最多执行一次。
- 取消一个正在运行的调用会停止核心进程；下一次调用会启动新进程，需要重新运行 `pare_scan`。核心异常输出（坏 JSON）或 stderr 摘要会立即作为报错抛出，不再静默等到超时。

核心一侧还有独立的检查，不依赖宿主：

- 受保护的位置一律拒绝。
- 每个条目都带 `BuildSelected` 生成的证据。
- 执行器在移动每个文件之前，重新检查文件身份、是否被改动、是否被占用。
- 动作模板经过校验；预览的 digest 必须匹配；预览 30 分钟后过期。
- 执行开始前先把预览标记为已使用。
- `undo` 和 `purge` 只接受 Pare 隔离区内的清单。

隐私：调查工具会把路径和文件名返回给模型（以及它的服务商）。敏感文件的内容每次读取都要经过你的批准。完整安全边界与漏洞报告方式见 [SECURITY.md](SECURITY.md)。

## 配置与核心选项

| 配置项 / 环境变量 | 默认值 | 说明 |
|---|---|---|
| `parePath`（插件选项） | `process.env.PARE_CORE_PATH ?? ''` | 指定本地自建 `pare.exe` 的绝对路径（跳过哈希校验，仅检查协议名） |
| `PARE_CORE_PATH`（环境变量） | `""` | 本地调试核心时用于覆盖 `parePath` |
| `timeoutMs`（插件选项） | `600000` | 单次工具调用的超时毫秒数（默认 10 分钟） |

本地开发调试自建核心（`go build -o pare.exe ./cmd/pare`）时：

```powershell
$env:PARE_CORE_PATH = "D:\path\to\pare.exe"
dsh web
```

### 固定版本的核心

`package.json` 的 `pareCore` 固定了本插件版本使用的核心：版本 `0.4.2`、下载地址（GitHub `DRAG0NM/Pare` 的 `v0.4.2` 发布资产 `pare-0.4.2-win-x64.exe`）和 SHA-256 `7405a7bdc41c72451c88afc1c336d28b65a5dcdabbdf669d54b8a0b3119df37d`。

未设置 `parePath` 和 `PARE_CORE_PATH` 时：

- 插件使用 `%LOCALAPPDATA%\Pare\core\pare-0.4.2.exe`（按用户保存在插件目录之外，重装或升级插件不会丢失）。文件不存在就按固定地址下载：先用 System32 里的 `curl.exe`（遵循 `HTTPS_PROXY`），失败再用 PowerShell 的 `Invoke-WebRequest`（使用 Windows 系统代理）。
- 下载完成后校验 SHA-256，匹配才保留；不匹配的下载文件会被删除。
- 之后每次启动，以及每次启动核心进程之前，都会再次校验哈希。文件被改动时插件拒绝运行（不会自动替换），错误信息会提示删除该文件以重新下载。
- `hello` 返回的版本必须等于固定版本，否则插件拒绝使用，不注册任何调查工具。
- 某些机器上 `AppData\Local` 启用了 EFS 加密，同目录内的重命名会被拒绝（`EXDEV`）；文件被杀毒软件短暂占用时也会拒绝。插件会重试几秒，仍不行就改为复制后删除临时文件，最终文件同样要通过哈希校验。若并发进程已放置并通过校验，则直接复用而不会覆盖。

离线环境可以把同一个文件（SHA-256 一致）放到 `%LOCALAPPDATA%\Pare\core\pare-0.4.2.exe`，或设置 `parePath`。

## 环境要求

- Windows。
- DeepSeek Harness `0.4.0-rc.2`（Cordis `4.3.0`、Schemastery `3.21.0`）或 `0.3.0-rc.4`（Cordis `4.2.1`、Schemastery `3.20.1`）。Harness 目前仍是 developer preview，接口可能发生不兼容变化；Pare-DSH 把 peer 版本固定在验证过的工具接口上（`engines.dsh: ">=0.3.0-rc.4 <0.3.1-0 || 0.4.0-rc.2"`），升级前需先重新测试。若仍使用 DSH `0.2.2-rc.5`，请安装 `@drag0nm/pare-dsh@0.3.3`。
- Node.js `^24.22.3 || >=26.13.1`（DSH 自身的要求）。
- 首次启动时需要能访问 GitHub，以下载固定版本的核心。

## 从源码构建

```powershell
pnpm install
pnpm check
dsh plugin --profile web add .
```

已对照 DSH `0.4.0-rc.2`（`dsh-tools`、`dsh-user-approval`、`cordis` `4.3.0`、`schemastery` `3.21.0`，同时保留 `0.3.0-rc.4` 兼容）的工具与审批契约及 `pare-0.4.2-win-x64.exe` 的 `hello` 响应完成全部 18 个工具的注册与生命周期验证；端到端交互式审批流程（拒绝、允许、撤销、永久删除）此前已在 DSH `0.2.2-rc.5`（`@drag0nm/pare-dsh@0.3.3`）上实测通过，`0.4.0-rc.2` 继续沿用宿主的一次性 `allowed-once` 授权语义。

## 许可证

MIT，见 [LICENSE](LICENSE)。依赖说明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。核心是 [Pare](https://github.com/DRAG0NM/Pare)，同样使用 MIT 许可证。

## DSH 官方资料

- [Official Harness repository and release status](https://github.com/deepseek-ai/deepseek-harness)
- [Official first-plugin guide](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/index.md)
- [Official tool authoring guide](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/tool.md)
- [Official plugin packaging guide](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.md)

## DRAG0NM 的更多项目

- [Bridge-DSH](https://github.com/DRAG0NM/Bridge-DSH) —— 面向 DeepSeek Harness（Web 与桌面端）的可视化委派控制面板与 TLS 证书固定 MCP 桥接工具。
- [Protean-DSH](https://github.com/DRAG0NM/Protean-DSH) —— 以数据定义电路设计：集原理图、网表与 ERC 检查引擎于一体，为 DeepSeek Harness 智能体提供原生 EDA 工作流。
- [Matlab-DSH](https://github.com/DRAG0NM/Matlab-DSH) —— 在 DeepSeek Harness 中本地运行 MATLAB / GNU Octave，或控制已登录的 MATLAB Online 会话。
- [astro-theme-interleaf](https://github.com/DRAG0NM/astro-theme-interleaf) —— 注重安静阅读体验、精致排版与克制日式美学的 Astro 多语言博客主题。
- [Pare](https://github.com/DRAG0NM/Pare) —— 面向 Windows 的独立桌面版与 CLI AI 磁盘调查工具，提供可审查清理方案与可撤回隔离区。
- [heartwork](https://github.com/DRAG0NM/heartwork) —— 基于个人基线对比的本地优先健康画布，内置经证据门控的 AI 教练。
- [SiteMind](https://github.com/DRAG0NM/SiteMind) —— 面向设施资产的认知型多智能体，将手册、SOP、费率表与工单转化为可溯源的决策。
