<p align="center">
  <img src="docs/images/en/banner.svg" alt="Pare-DSH — Pare's AI disk investigation inside DeepSeek Harness" width="100%">
</p>

<p align="center">
  <b>English</b> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a>
</p>

<p align="center">
  <img alt="npm" src="https://img.shields.io/npm/v/@drag0nm/pare-dsh?style=flat-square&color=3a3a3a&labelColor=1b1b1b">
  <img alt="DeepSeek Harness" src="https://img.shields.io/badge/DeepSeek%20Harness-0.4.0--rc.2-3a3a3a?style=flat-square&labelColor=1b1b1b">
  <img alt="Pare core" src="https://img.shields.io/badge/Pare%20core-0.4.2-3a3a3a?style=flat-square&labelColor=1b1b1b">
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows-3a3a3a?style=flat-square&labelColor=1b1b1b">
  <img alt="License" src="https://img.shields.io/badge/license-MIT-3a3a3a?style=flat-square&labelColor=1b1b1b">
</p>

# Pare-DSH

Letting a terminal agent run arbitrary shell commands to clear disk space is too risky, while tracing bloated directories manually takes too long. Pare-DSH integrates [Pare](https://github.com/DRAG0NM/Pare)'s read-only disk investigation tools and reversible quarantine cleanup into DeepSeek Harness (DSH), requiring your explicit one-time approval in DSH before any file moves or sensitive content is read.

<p align="center">
  <img src="docs/images/en/demo.gif" alt="A DSH session: scan, investigation, approval and cleanup report" width="100%">
</p>
<p align="center"><sub>Recorded in a real DSH session on a demo folder.</sub></p>

## Features

- **Read-only investigation inside DSH.** Starts a local `pare serve` process (`pare.serve/1` over stdio) and exposes Pare's read-only scan, file header/text inspection, installed program, process, and system diagnostic tools.
- **One-shot `allowed-once` approval.** `pare_execute`, `pare_undo`, `pare_purge`, and `pare_read_sensitive` all pause at DSH's approval prompt and fail closed on rejection, cancellation, or timeout.
- **Tamper-resistant cleanup plans.** Approval prompts are generated from the plan stored by the plugin — never from the model's free-text description — and cleanup IDs expire after 30 minutes and run at most once.
- **Reversible quarantine.** Cleaned files move into a same-volume quarantine rather than being permanently deleted, and can be restored batch by batch via `pare_undo`.
- **Pinned core verification.** Automatically downloads and SHA-256 verifies the pinned `pare-0.4.2` core (`pare-0.4.2-win-x64.exe`) per user, re-checking the hash before every launch.

## Install

```powershell
dsh plugin --profile web add @drag0nm/pare-dsh
```

Restart the profile (for example `dsh web`). No configuration is needed. On first start the plugin downloads the pinned Pare core and verifies it (see [Configuration](#configuration)).

## A closer look

<table>
  <tr>
    <td width="50%"><img src="docs/images/en/approval.png" alt="DSH approval prompt listing the exact files"><br><sub><b>Approval</b> — the prompt lists the exact files before anything moves.</sub></td>
    <td width="50%"><img src="docs/images/en/result.png" alt="The agent's report after the cleanup"><br><sub><b>Result</b> — the agent's report after the cleanup, with what was kept and why.</sub></td>
  </tr>
</table>

## Tools

The plugin starts a long-lived `pare serve` process (protocol `pare.serve/1`, line-delimited JSON over stdio) and registers these tools. The scan index lives in that process, so run `pare_scan` before the investigation tools.

| Tool | What it does | Needs approval |
|---|---|:---:|
| `pare_scan` | Read-only scan of a drive or folder; keeps the index in the core process | No |
| `pare_scan_overview`, `pare_list_dir`, `pare_find_large_files`, `pare_same_size_files`, `pare_breakdown`, `pare_file_head`, `pare_read_text`, `pare_path_info`, `pare_installed_programs`, `pare_running_processes`, `pare_run_diagnostic` | Read-only investigation tools provided by the core. The list is requested from the core at startup (`hello`) and follows the core version | No |
| `pare_read_sensitive` | Reads files Pare marks as sensitive (keys, `.env`, browser login data, credential stores) | Yes, every time |
| `pare_prepare_cleanup` | Registers paths for quarantine and supported action templates, and returns a cleanup id. Nothing changes yet | No |
| `pare_execute` | Executes a prepared cleanup by id | Yes |
| `pare_list_quarantine` | Lists quarantine batches on local drives and their contents | No |
| `pare_undo` | Restores a quarantine batch to its original location, never overwriting a file that has taken the original path | Yes |
| `pare_purge` | Permanently deletes a quarantine batch to free space; cannot be undone | Yes |

The plugin offers no raw shell commands. DSH's own bash tool has its own approval.

## Approval and safety

The plugin listens to DSH's `tools/pre-execute` and answers `{kind: 'ask'}` for `pare_execute`, `pare_undo`, `pare_purge` and `pare_read_sensitive`. DSH asks you through its own approval service. Only a one-time `allowed-once` lets the call through; if you reject, cancel, or nobody is available to answer, the call is denied (fail closed). Every question is recorded in the session audit log.

- The approval prompt for `pare_execute` is built from the plan the plugin stored, listing the exact paths, administrator requirements, and template commands. It is not taken from the model's description.
- Unknown, expired (including exact expiry boundary), and pre-rescan cleanup ids are denied without asking. A cleanup id can be executed at most once.
- Cancelling a running call stops the core process; the next call starts a new one, and `pare_scan` must be run again. Malformed core stdout or stderr tails are surfaced immediately instead of silently timing out.

The core enforces its own checks, independent of the host:

- Protected locations are always refused.
- Every item carries evidence produced by `BuildSelected`.
- Before each file is moved, the executor re-checks its identity, whether it changed, and whether it is in use.
- Action templates are validated, the preview digest must match, and a preview expires after 30 minutes.
- The preview is marked as used before execution starts.
- `undo` and `purge` accept only manifests inside the Pare quarantine.

Privacy: investigation tools return paths and file names to the model (and its provider). The contents of sensitive files require your approval on every read. See [SECURITY.md](SECURITY.md) for the full security policy and vulnerability reporting process.

## Configuration

| Option / Env Var | Default | Purpose |
|---|---|---|
| `parePath` (plugin option) | `process.env.PARE_CORE_PATH ?? ''` | Override path to a custom `pare.exe` binary (skips hash check; checks protocol only) |
| `PARE_CORE_PATH` (env var) | `""` | Environment fallback for `parePath` during local core development |
| `timeoutMs` (plugin option) | `600000` | Per-call request timeout in milliseconds (10 minutes) |

For development against a locally built core (`go build -o pare.exe ./cmd/pare`):

```powershell
$env:PARE_CORE_PATH = "D:\path\to\pare.exe"
dsh web
```

### Pinned core resolution

The `pareCore` entry in `package.json` pins the core for this plugin version: version `0.4.2`, the download URL (the `pare-0.4.2-win-x64.exe` asset of the `v0.4.2` release of `DRAG0NM/Pare`) and its SHA-256, `7405a7bdc41c72451c88afc1c336d28b65a5dcdabbdf669d54b8a0b3119df37d`.

When neither `parePath` nor `PARE_CORE_PATH` is set:

- The plugin uses `%LOCALAPPDATA%\Pare\core\pare-0.4.2.exe`, stored per user outside the plugin directory so reinstalling or upgrading the plugin does not lose it. If the file is missing, it is downloaded from the pinned URL: first with `curl.exe` from System32 (which honors `HTTPS_PROXY`), then, if that fails, with PowerShell's `Invoke-WebRequest` (which uses the Windows system proxy).
- The SHA-256 is verified after the download. The file is kept only if it matches; a mismatching download is deleted.
- The hash is verified again on every start and before every core process start. If the file has been modified, the plugin refuses to run (it never replaces it automatically) and the error says to delete the file so it is downloaded again.
- The version reported by `hello` must equal the pinned version; otherwise the plugin refuses it and registers no investigation tools.
- On some machines `AppData\Local` is EFS-encrypted and a rename within the directory is rejected (`EXDEV`), or an antivirus briefly holds the file. The plugin retries for a few seconds, then falls back to copying and deleting the temporary file; the final file must pass the same hash check. If another process finishes placing a verified copy concurrently, the plugin reuses it instead of overwriting it.

For offline machines, place the same file (matching SHA-256) at `%LOCALAPPDATA%\Pare\core\pare-0.4.2.exe`, or set `parePath`.

## Requirements

- Windows.
- DeepSeek Harness `0.4.0-rc.2` (Cordis `4.3.0`, Schemastery `3.21.0`) or `0.3.0-rc.4` (Cordis `4.2.1`, Schemastery `3.20.1`). Harness is still a developer preview and its interfaces may change incompatibly; Pare-DSH pins the peer version to the tool interfaces it was verified against (`engines.dsh: ">=0.3.0-rc.4 <0.3.1-0 || 0.4.0-rc.2"`), so re-test before upgrading. For DSH `0.2.2-rc.5`, use `@drag0nm/pare-dsh@0.3.3`.
- Node.js `^24.22.3 || >=26.13.1` (DSH's own requirement).
- Access to GitHub on first start, to download the pinned core.

## Build from source

```powershell
pnpm install
pnpm check
dsh plugin --profile web add .
```

Verified against DSH `0.4.0-rc.2` (`dsh-tools`, `dsh-user-approval`, `cordis` `4.3.0`, `schemastery` `3.21.0`, with `0.3.0-rc.4` compatibility retained) tool/approval contracts and the pinned `pare-0.4.2-win-x64.exe` `hello` response across all 18 registered tools. End-to-end interactive approval (reject, allow, undo, purge) was previously verified on DSH `0.2.2-rc.5` (with `@drag0nm/pare-dsh@0.3.3`); approval continues to rely on the host's one-shot `allowed-once` grant, unchanged in `0.4.0-rc.2`.

## License

MIT, see [LICENSE](LICENSE). Dependency notes are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The core is [Pare](https://github.com/DRAG0NM/Pare), also MIT.

## Official DSH resources

- [Official Harness repository and release status](https://github.com/deepseek-ai/deepseek-harness)
- [Official first-plugin guide](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/index.md)
- [Official tool authoring guide](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/tool.md)
- [Official plugin packaging guide](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.md)

## More by DRAG0NM

- [Bridge-DSH](https://github.com/DRAG0NM/Bridge-DSH) — Visible delegation control panel and TLS-pinned MCP bridge for DeepSeek Harness (Web & Desktop).
- [Protean-DSH](https://github.com/DRAG0NM/Protean-DSH) — Circuit design as data: schematic, netlist, and ERC engine giving DeepSeek Harness agents a native EDA workflow.
- [Matlab-DSH](https://github.com/DRAG0NM/Matlab-DSH) — Run MATLAB / GNU Octave locally or control a signed-in MATLAB Online session from DeepSeek Harness.
- [astro-theme-interleaf](https://github.com/DRAG0NM/astro-theme-interleaf) — Multilingual Astro blog theme for quiet reading, refined typography, and restrained Japanese aesthetics.
- [Pare](https://github.com/DRAG0NM/Pare) — Standalone Windows desktop and CLI AI disk investigator with reviewable plans and reversible quarantine.
- [heartwork](https://github.com/DRAG0NM/heartwork) — Local-first health canvas measured against your own baseline, with an evidence-gated AI coach.
- [SiteMind](https://github.com/DRAG0NM/SiteMind) — Facility-asset cognitive multi-agent turning manuals, SOPs, tariffs, and work orders into provenance-tracked decisions.
