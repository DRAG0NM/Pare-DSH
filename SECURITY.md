# Security Policy

[简体中文](#安全策略)

## Supported Versions

Security fixes are provided for the latest `0.5.x` release line verified against DeepSeek Harness `0.4.0-rc.2` (Cordis `~4.3.0`) and `0.3.0-rc.4` (Cordis `~4.2.1`).

| Version | Supported |
|---|---|
| `0.5.x` | Yes |
| `< 0.5.0` | No |

## Reporting a Vulnerability

- **Sensitive security issues:** Please report vulnerabilities privately through [GitHub Security Advisories](https://github.com/DRAG0NM/Pare-DSH/security/advisories/new). Include reproduction steps, plugin and DSH versions, and impact, and wait for a fix before public disclosure.
- **Non-sensitive bugs or compatibility reports:** Open a regular issue on [GitHub Issues](https://github.com/DRAG0NM/Pare-DSH/issues). Do not post unredacted local paths, credentials, or exploit payloads in public issues.

## Security Boundaries

- **One-shot `allowed-once` approval (fail-closed).** `tools/pre-execute` intercepts `pare_execute`, `pare_undo`, `pare_purge`, and `pare_read_sensitive` and returns `{kind: 'ask'}`. Only a one-time `allowed-once` decision from the user lets the call proceed; rejection, cancellation, or an unavailable approver denies execution.
- **Plan-backed approval prompts & single-use IDs.** The `pare_execute` approval prompt is built strictly from the cleanup plan stored in the plugin, never from the model's description. Unknown, expired (30-minute TTL), or pre-rescan cleanup IDs are denied without prompting, and each cleanup ID executes at most once.
- **Pinned core SHA-256 & version verification.** Unless `parePath` or `PARE_CORE_PATH` is explicitly set for local development, the plugin runs only the pinned `pare-0.4.2.exe` binary (`7405a7bdc41c72451c88afc1c336d28b65a5dcdabbdf669d54b8a0b3119df37d`). The SHA-256 hash is checked after download, on plugin startup, and before every core process launch, alongside a `hello` version check. Mismatching binaries are refused and never silently overwritten.
- **Sensitive content privacy boundary.** Beyond returning file paths, sizes, and metadata, the read-only investigation tools `pare_file_head` and `pare_read_text` read bounded byte or text snippets from non-sensitive files as needed. Sensitive files (SSH keys, `.env` files, browser login data, credential stores) are gated behind `pare_read_sensitive` and are never read or transmitted without per-call `allowed-once` approval from the user.
- **Independent core enforcement.** The underlying `pare` core independently rejects protected system paths, verifies file identity and open handles before moving files into quarantine, and executes action templates only after digest and expiry checks.

---

# 安全策略

## 支持的版本

当前仅对已验证适配 DeepSeek Harness `0.4.0-rc.2`（Cordis `~4.3.0`）与 `0.3.0-rc.4`（Cordis `~4.2.1`）的最新 `0.5.x` 系列提供安全修复。

| 版本 | 是否支持 |
|---|---|
| `0.5.x` | 支持 |
| `< 0.5.0` | 不再支持 |

## 漏洞报告方式

- **安全漏洞（需保密）：** 请通过 [GitHub Security Advisories](https://github.com/DRAG0NM/Pare-DSH/security/advisories/new) 私有通道提交，附上复现步骤、插件与 DSH 版本及影响说明，并在修复发布前避免公开披露。
- **非敏感 Bug 或兼容问题：** 可在 [GitHub Issues](https://github.com/DRAG0NM/Pare-DSH/issues) 提交公开 Issue；请勿在公开 Issue 中附带未脱敏的本机路径、凭据或可利用的攻击载荷。

## 安全边界

- **一次性 `allowed-once` 审批（失败即关闭）：** 插件通过 `tools/pre-execute` 拦截 `pare_execute`、`pare_undo`、`pare_purge` 与 `pare_read_sensitive`，仅在用户给出一次性 `allowed-once` 授权时放行；拒绝、取消或无审批端时一律拒绝执行。
- **基于真实方案的审批提示与单次 ID：** `pare_execute` 的审批弹窗严格由插件本地保存的方案生成，不采信模型传入的描述字符串；未知、已过期（30 分钟有效）或重新扫描前的清理 ID 会直接拒绝，且同一 ID 最多执行一次。
- **固定核心 SHA-256 与版本校验：** 未显式设置 `parePath` 或 `PARE_CORE_PATH` 进行本地调试时，插件只允许运行固定版本的 `pare-0.4.2.exe`（SHA-256：`7405a7bdc41c72451c88afc1c336d28b65a5dcdabbdf669d54b8a0b3119df37d`）。下载后、插件启动时及每次拉起核心进程前都会复核哈希，并通过 `hello` 核对版本；文件被篡改时直接拒绝运行，绝不静默覆盖。
- **敏感文件内容隔离：** 常规只读调查工具除返回路径、体积与元数据外，`pare_file_head` 与 `pare_read_text` 也会按需读取非敏感文件的内容片段；而敏感文件（SSH 密钥、`.env`、浏览器登录数据、凭据库等）由 `pare_read_sensitive` 拦截，未经用户逐次 `allowed-once` 审批绝不读取或上传。
- **核心侧独立防线：** 底层 `pare` 核心独立拒绝系统保护路径，并在移入隔离区前复核文件身份与占用状态；动作模板同样受 digest 与有效期双重校验约束。
