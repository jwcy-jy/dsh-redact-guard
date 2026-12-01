# Changelog

All notable changes to `dsh-redact-guard` are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.2] - 2026-12-01

### Fixed

- Documentation no longer contains host-specific absolute paths. Every
  machine-specific path under the maintainer's local checkout and DSH
  profile directories — in `README.md`, `docs/PUBLISH.md` and
  `docs/hook-order-vs-defend.md` — was replaced with a placeholder
  (`<本仓库路径>`, `<PROFILE_DIR>`, `<TEMP>`, `<你的 DSH profile 目录>`).
  These paths leaked the maintainer's local directory layout into the
  published tarball; the plugin code itself was never affected.
- `docs/PUBLISH.md` reported the skillpie market PR as `open`; it had in fact
  been closed without merging, and the curated `plugins.json` still does not
  list this plugin. The status line now says so.

### Added

- `.gitignore` now also covers `*.pem`, `*.key`, `*.p12`, `*.pfx`,
  `config.local.json`, `.audit/` and `logs/`.

## [0.1.1] - 2026-11-29

### Added

- `lib/redactor.d.ts` and `lib/index.d.ts` — the package now ships real type
  declarations instead of pointing `types` at a missing file.
- `dsh.manifestVersion: 1` so hosts can identify the manifest format.
- `engines.node: ">=20"` (the code uses no syntax newer than Node 20).
- `repository`, `homepage`, `bugs`, `author`, `publishConfig.access: public`.
- `scripts.test` / `test:smoke` / `test:hook`.
- `LICENSE` (MIT), this `CHANGELOG.md`, and `.gitignore`.

### Changed

- `files` now lists only paths that exist: `lib/`, `test/`, `docs/`,
  `cordis.patch.yml`, `README.md`, `CHANGELOG.md`, `LICENSE`. The previous
  `src/*.ts` and `lib/*.d.ts` globs had no matching files.
- `exports` uses conditional `{ types, default }` entries for `.` and
  `./redactor` so editors resolve the new declarations.
- Description no longer carries the "spike" marker.

### Fixed

- `types` no longer resolves to a non-existent path.
- `engines.dsh` moved from `dsh.engines.dsh` (ignored — `DshManifest` only
  accepts `manifestVersion` / `bundle` / `profile` / `client`) to the top-level
  `engines.dsh`, alongside `engines.node`.
- `.gitattributes` normalizes line endings so the published tarball is
  byte-identical across platforms.

## [0.1.0] - 2026-11-29

### Added

- Initial release.
- 17 redaction rules: `private-key-block`, `aws-access-key`, `aws-secret-key`,
  `github-token`, `slack-token`, `jwt`, `anthropic-key`, `openai-key`,
  `deepseek-key`, `url-credentials`, `authorization-header`,
  `generic-assignment`, `cn-id-card`, `cn-mobile`, `bank-card`, `email`,
  `user-home-path`.
- `tools/post-execute` hook: redacts tool results (both `content` and `value`
  channels) before they enter model context.
- `agent/pre-step` hook: redacts user messages before every LLM request.
- JSONL audit ledger at `$DSH_HOME/dsh-redact-guard/ledger.jsonl` — records
  rule id, label and replacement only, never the original secret.
- Settings file `$DSH_HOME/dsh-redact-guard.settings.json`; per-key override
  via plugin `inputConfig` (`enabled`, `audit`, `auditDir`, `skipTools`,
  `redactToolContent`, `redactPreStep`).
- `describe()` for settings UIs and CLI listing.
- `cordis.patch.yml` profile patch (no `plugin.json`).
