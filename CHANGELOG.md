# Changelog

All notable changes to `@drag0nm/pare-dsh` are documented in this file.

## [0.5.0] - 2027-01-01

### Added
- Support for DeepSeek Harness `0.4.0-rc.2` (`@deepseek-ai/dsh-tools` `0.4.0-rc.2`, `@deepseek-ai/cordis` `4.3.0`, `@deepseek-ai/schemastery` `3.21.0`) while retaining compatibility with `0.3.0-rc.4` (`4.2.1` / `3.20.1`) and excluding `0.4.1-alpha.1` (`engines.dsh: ">=0.3.0-rc.4 <0.3.1-0 || 0.4.0-rc.2"`).
- Integration test in `src/plugin.test.js` exercising real Cordis `4.3.0`, `dsh-tools` `0.4.0-rc.2`, and `schemastery` `3.21.0` across all 18 tools, approval gating, expiry, abort, and fiber disposal.

### Changed
- Updated `@deepseek-ai/schemastery` dependency range to `~3.20.1 || ~3.21.0` (locked at `3.21.0` in `pnpm-lock.yaml`) and upgraded `@deepseek-ai/dsh-*` devDependencies to `0.4.0-rc.2` and `@deepseek-ai/cordis` to `4.3.0`.
- Included community PR #2 (`#2`): recheck cleanup preview expiry after approval returns, before calling the Pare core, so previews that expire while the approval dialog is open fail closed.

## [0.4.0] - 2026-12-19

### Changed
- Adapted to DeepSeek Harness `0.3.0-rc.4` (`@deepseek-ai/cordis` `4.2.1`, `@deepseek-ai/schemastery` `3.20.1`, `engines.node: "^24.22.3 || >=26.13.1"`).
- Pinned Pare core to `v0.4.2` (`pare-0.4.2-win-x64.exe`).
- Hardened core lifecycle, preview expiry/eviction (64-entry cap), stderr/bad-JSON surfacing, concurrent core placement reuse, and approval formatting.

## [0.3.3] - 2026-12-12

### Fixed
- Hardened core lifecycle, corefile downloads, and security documentation.

## [0.3.2] - 2026-12-08

### Changed
- Prepared for DeepSeek Harness `0.2.2-rc.5` (Cordis `4.1.0`), added `locale/` metadata, `icon.svg`, and `ctx.effect` core cleanup.

## [0.3.1] - 2026-10-25

### Added
- Chinese approval prompts (`displayReason.zh`) and six-language READMEs with demo media.

## [0.3.0] - 2026-10-25

### Added
- Pinned Pare core (`0.4.0`) download with SHA-256 verification and per-user cache.
