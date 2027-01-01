# Pare-DSH 开发计划

> 阶段 0 已核实官方 DSH 工具插件接口；插件 v0.2.0 已改用常驻 `pare serve`（协议 `pare.serve/1`），实现只读调查和带审批的写工具（阶段 1、4）。当前适配目标为 DSH `0.4.0-rc.2`（Cordis `4.3.0`、Schemastery `3.21.0`、核心 `v0.4.2`、插件 `v0.5.0`，同时保留 `0.3.0-rc.4` 兼容），见阶段 8。

## 阶段 0：宿主和接口核验（已完成）

- 宿主确认为 DeepSeek Harness。官方工具扩展采用 Cordis 插件的 `apply(ctx)`、`inject: ['tools']` 和 `@deepseek-ai/dsh-tools` 的 `defineTool`/`ctx.tools.register()`。
- 官方包文档使用 `dsh.bundle.patch` 声明插件层，通过 `dsh plugin --profile <name> add <package>` 安装。
- 固定本轮验证目标为 Harness `0.2.1-rc.2`、Cordis `4.0.5`、Node.js `>=22.19.0`；Harness 仍处于 developer preview，升级需重新验证。
- Pare Core 已有 `pare.scan/1`；`pare.plan/1` 尚不存在，因此只实现扫描工具，不注册计划工具。
- 当时的决定：源码安装时由用户提供 Core 可执行文件路径，插件不在线下载核心程序。（已由阶段 2 取代：插件 v0.3.0 起按固定版本和 SHA-256 自动下载核心。）
- 官方参考：<https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/index.md>、<https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/tool.md>、<https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.md>。

## 阶段 1：只读插件原型（已完成，已被 `pare serve` 取代）

- v0.1 的 `disk_scan`（现已移除，`reportDirectory` 选项一并移除）：目录路径作为参数单独传给 Core，shell 关闭；超时/取消会终止子进程。
- 报告限制为 64 MiB，校验 schema、节点种类、十进制字节数和错误代码；大整数以 BigInt 汇总。
- 返回计数和本地报告位置，不回传路径清单；退出码 3 会返回不完整报告摘要。
- 尚未实现 `disk_plan`：等待 Core 提供正式计划 schema。
- 已验证摘要和子进程边界测试；仍需在支持版本的真实 DSH host profile 中完成端到端测试。

## 阶段 2：固定核心分发（已完成）

- 已完成：插件 v0.3.0 固定使用 Pare 核心 0.4.0。`package.json` 的 `pareCore` 记录版本、下载地址（`DRAG0NM/Pare` v0.4.0 发布资产 `pare-0.4.0-win-x64.exe`）和 SHA-256 `23a09ed98b24642e80c1ee83d8a7464e6fa0df2ac1a1d6e078cd5882672001fb`。
- 首次启动下载到 `%LOCALAPPDATA%\Pare\core\pare-0.4.0.exe`（`curl.exe`，失败再用 PowerShell），校验通过才保留；每次启动和每次启动核心进程前再次校验，被改动的文件被拒绝；`hello` 版本必须等于固定版本。`parePath`、`PARE_CORE_PATH` 仍可覆盖，供开发使用。
- 已验证：12 个单元测试覆盖固定信息格式、只下载一次、哈希错误丢弃、文件被改动拒绝、版本强制；本地 HTTP 测试下载并校验了真实二进制，并拒绝了错误文件和 404；真实 DSH 0.2.1-rc.2 web 会话不设置 `parePath`，用固定核心完成 `pare_scan` 和 `pare_scan_overview`。
- 已完成：2026-10-25 Pare v0.4.0 已发布，GitHub 记录的 pare-0.4.0-win-x64.exe 摘要与固定值一致；插件的下载代码从发布地址下载并校验通过（5,659,136 字节，报告版本 0.4.0）。固定的二进制由发布流程保留原始副本；以后升级核心版本时，同样要上传与插件固定值一致的文件，不重新构建，确保与官方发布资产一致。

## 阶段 3：宿主集成和隐私审查（已完成）

- 已完成：使用模拟宿主和模拟核心的单元测试通过，覆盖调用、取消、超时、核心退出、审批返回值。
- 端到端验证：已完成。2026-10-25 在 DSH 0.2.1-rc.2（web，DeepSeek-V4.1-Flash）加 Pare 核心 0.3.0 上完成：pare_scan、pare_list_dir、pare_prepare_cleanup 正常；pare_execute 弹出审批，内容是插件保存的具体路径；点「拒绝」后调用被拒、文件未动；点「允许一次」后移入隔离区；pare_undo 审批后原样恢复；重新扫描后旧方案失效，新方案执行后 pare_purge 审批并永久删除，释放量与可用空间变化一致（3,145,728 字节）。
- 收口：用户名、目录路径和软件清单的暴露范围已在 `docs/design.md` §5 记为已知边界（扫描范围由用户给定的根路径限定）；审批的失败即关闭与审计日志由 DSH 审批服务提供，放行与拒绝两条路径已在 Harness 0.2.2-rc.5 冒烟中确认。后续随宿主版本复核，属持续打磨项。
- 验收：响应不泄漏整份文件清单；用户能查看完整结果和扫描缺口。

## 阶段 4：写工具（已实现）

- 已实现 `pare_prepare_cleanup`、`pare_execute`、`pare_list_quarantine`、`pare_undo`、`pare_purge` 和 `pare_read_sensitive`。
- 审批：插件监听 DSH `tools/pre-execute`，对 `pare_execute`、`pare_undo`、`pare_purge`、`pare_read_sensitive` 返回 `{kind: 'ask'}`；只有一次性 `allowed-once` 放行，拒绝、取消、不可用均拒绝（失败即关闭），每次询问进入会话审计日志。
- `pare_execute` 的提示由插件保存的预览生成（确切路径和模板命令），不取自模型文字；未知 id 不经询问直接拒绝；一个清理 id 最多执行一次。
- 核心保证：受保护位置拒绝、`BuildSelected` 证据、执行前重验文件身份/改动/占用、模板校验、预览 digest 匹配、30 分钟过期、执行前标记已使用、`undo`/`purge` 只接受隔离区内的清单。
- 插件不提供原始 shell 命令。
- 验收项（过期、digest 不匹配、id 被替换、重放）在核心一侧有检查；宿主审批的真实行为已在端到端验证中确认（拒绝、允许一次）。

## 阶段 5：发布

- 选定插件包格式、支持的 DSH 版本、核心兼容矩阵和许可证。
- 发布工具 schema、校验和来源清单；不自动上报扫描内容。
- 验收：干净环境安装、版本升级/降级、离线读取现有报告均经过验证。

## 阶段 6：适配 DSH 0.2.2-rc.5（插件 v0.3.2，已完成）

- 当前适配目标：Harness `0.2.2-rc.5`、Cordis `4.1.0`、Node.js `>=24.9.0`。`engines.dsh` 固定为 `>=0.2.2-rc.5 <0.2.3-0`，避免尚未适配、且需要更新 Node 的 `0.2.3-alpha.*` 被 `includePrerelease` 误判为兼容。前面各阶段中 0.2.1-rc.2 / Cordis 4.0.5 的记录是历史事实，保留不改。
- `package.json` 补全 `exports`（`./locale/*.json`、`./icon`、`./package.json`）与 `files`（`locale`、`icon.svg`），并声明 `dsh.bundle.platforms: ["win32"]`；`pareCore` 仍固定核心 0.4.0。
- 新增 `locale/en.json`、`locale/zh.json`（`meta.title`、`meta.description`）与 `icon.svg`。DSH `readPluginMeta` 据此返回本地化标题、描述和 SVG data URL 图标；不建 `zh-CN.json`，因为读取器按文件名小写后的语言 id 选择，界面用 `zh`。
- 修复子进程泄漏：Cordis 4.x 没有公开的 `'dispose'` 事件，改为 `ctx.effect(() => () => core.close())`；只提供 `on` 的轻量桩仍回退到 `ctx.on('dispose')`。真实 Cordis 4.1.0 冒烟确认作用域卸载后 `pare serve` 子进程退出；旧写法在同一条冒烟里会残留进程。
- 门禁：`pnpm check` 16 个用例全通过（含新增的 effect dispose 与无 effect 回退用例）；隔离 `DSH_HOME` 下 `dsh plugin --profile verify add`、`--dump-config`、`--dump-config-schema` 均通过。

## 阶段 7：适配 DSH 0.3.0-rc.4、升级核心 0.4.2 与生命周期加固（插件 v0.4.0）

- 宿主适配：`engines.dsh` 升至 `>=0.3.0-rc.4 <0.3.1-0`，`engines.node` 对齐 DSH 要求 `^24.22.3 || >=26.13.1`，`peerDependencies` 升至 `@deepseek-ai/cordis ~4.2.1` 与 `@deepseek-ai/dsh-tools 0.3.0-rc.4`，`dependencies` 升至 `@deepseek-ai/schemastery ~3.20.1`，`devDependencies` 同步至 `0.3.0-rc.4` 并补齐新增 peer `@deepseek-ai/dsh-error`。
- 核心升级：`pareCore` 固定到 `DRAG0NM/Pare` `v0.4.2`（`pare-0.4.2-win-x64.exe`，SHA-256 `7405a7bdc41c72451c88afc1c336d28b65a5dcdabbdf669d54b8a0b3119df37d`），实测 `hello` 返回 `pare.serve/1`、`version: "0.4.2"`（11 个工具、11 个模板）。
- 元数据与 CI：`locale/zh.json` 补 `meta.detail: "README.zh-CN.md"`（兼容 `dsh-plugin-manager@0.3.0-rc.4` 长描述读取）；`.github/workflows/ci.yml` 的 `node-version` 改为 `'>=24.22.3 <25'`。
- 加固项：
  - `pare_execute` 在请求发送前若信号已取消或核心不可用，不再提前丢弃预览 ID；`pre-execute` 校验 `expiresAt <= Date.now()` 及非法时间戳，对齐核心 `v0.4.2`。
  - 预览缓存上限由 20 对齐到核心的 64，写入前淘汰过期项。
  - `PareCore` 记录有界 `stderr` 尾部并在收到坏 JSON stdout 行时立即失败关闭，不再静默等到超时。
  - `corefile.moveIntoPlace` 并发目标已存在且哈希一致时直接复用，不覆盖合法文件。
  - `format.js` 补拒绝项截断计数、管理员权限标记与 AI 提供理由标注；`pare_undo`/`pare_purge` 加返回形状与负值校验。
- 后续可选（需改 Pare 核心或较大范围）：`serve.go` 单行最大长度限制与 `crypto/rand.Read` 错误检查、`purge` 空间测量状态字段、`corefile` 跨进程锁与下载进度、`isConcurrencySafe` 只读工具评估。

## 阶段 8：适配 DSH 0.4.0-rc.2（插件 v0.5.0）

- 宿主与依赖适配：`engines.dsh` 保持 `">=0.3.0-rc.4 <0.3.1-0 || 0.4.0-rc.2"`（同时兼容 `0.3.0-rc.4` 与 `0.4.0-rc.2`，排除 `0.4.1-alpha.1`），`peerDependencies` 为 `@deepseek-ai/cordis ~4.2.1 || ~4.3.0` 与 `@deepseek-ai/dsh-tools 0.3.0-rc.4 || 0.4.0-rc.2`，`dependencies["@deepseek-ai/schemastery"]` 设为 `~3.20.1 || ~3.21.0`（lockfile 升至 `3.21.0`），`devDependencies` 全面升级到 `@deepseek-ai/dsh-*@0.4.0-rc.2` 与 `@deepseek-ai/cordis@4.3.0`。
- 审批边界加固（合入社区 PR #2）：`pare_execute` 在审批放行后、请求核心前再次检查 `expiresAt <= Date.now()`，防止预览在审批弹窗打开期间过期后仍触达核心。
- 运行时集成核验：基于真实 `@deepseek-ai/cordis@4.3.0`、`@deepseek-ai/dsh-tools@0.4.0-rc.2`、`@deepseek-ai/schemastery@3.21.0` 与 `pare-0.4.2-win-x64.exe` 的 `hello` 响应完成全部 18 个工具的注册、审批拒绝/过期/取消与 `ctx.effect` 卸载冒烟。
