# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- A demo screenshot in both READMEs showing KuroCat with a live status bubble.

## [1.0.4]

### Fixed

- The Git install example no longer hard-codes a release tag, so the README stops
  going stale with every release; it points at the releases page for pinning.

## [1.0.3]

### Added

- `dsh-plugin`, `dsh-bundle`, and `deepseek-harness-plugin` keywords. Plugin
  directories and marketplace indexes that discover the DSH ecosystem through
  npm keyword or GitHub topic scans can now find the package.
- npm version and license badges, a copy-paste install line at the top of both
  READMEs, and a language link between the English and Chinese versions.

### Changed

- Install instructions now lead with the registry form,
  `dsh plugin --profile web add dsh-kurocat-hook` (the package is live on npm and
  mirrored to npmmirror); the pinned Git install is the fallback.

## [1.0.2]

### Added

- `publishConfig.registry` pins publishing to `registry.npmjs.org`, so a local
  npmmirror registry setting cannot make `npm publish` fail.
- Maintainer release checklist in `.github/PUBLISH.md`.

### Changed

- Install instructions lead with the one-command form,
  `dsh plugin --profile web add github:hanzhongchang/dsh-kurocat-hook`;
  installing from a local directory is now the checkout/development fallback.

### Fixed

- Completion could be skipped entirely after the plugin was reloaded mid-session.
  The old `turnActive` gate was only set by `agent/status: running`, so a freshly
  loaded instance saw `idle` and returned early, leaving the previous bubble on
  screen. The gate is replaced by an explicit phase state machine plus a
  `sawActivity` flag, so a turn that never announced `running` still reports
  completion.
- A trailing `text-delta` arriving after the turn ended could relabel the
  finished turn as "回复中…" and overwrite "任务完成！". `done` is now terminal for
  its turn, with a 5 s grace window that absorbs late stream frames without
  blocking a later turn.

## [1.0.1]

### Changed

- Ongoing phases (`working`, `thinking`, `waiting`) now use KuroCat's maximum
  bubble lifetime, `ttlMs: 300000` (5 minutes), instead of 12–60 s. Status stays
  readable for the whole task instead of vanishing mid-work.
- Stream keep-alive relaxed from 8 s to 60 s, since the longer TTL already covers
  slow streams.

## [1.0.0]

### Added

- Initial release: a DeepSeek Harness Cordis bundle that maps runtime events to
  KuroCat pet status through `POST http://127.0.0.1:27420/hook`.
- Phase model covering `working`, `thinking`, `waiting`, `error`, and `done`.
- Per-tool activity labels in Chinese for the built-in DSH tools.
- Failure isolation: fire-and-forget sends with a 1.5 s abort; a missing pet can
  never affect tool dispatch, approvals, or the turn.
- Non-terminal `approval/request` and `tools/pre-execute` listeners that always
  delegate with `next()`.
