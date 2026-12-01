# dsh-kurocat-hook

[![npm version](https://img.shields.io/npm/v/dsh-kurocat-hook)](https://www.npmjs.com/package/dsh-kurocat-hook)
[![license](https://img.shields.io/npm/l/dsh-kurocat-hook)](./LICENSE)
[![node](https://img.shields.io/badge/node-%E2%89%A520-4D6BFE)](https://nodejs.org)

**Install:** `dsh plugin --profile web add dsh-kurocat-hook` — [中文](README.zh.md)

A **DeepSeek Harness** (DSH) plugin that turns the **KuroCat desktop pet**
into a live status display for agent work.

![KuroCat showing a DeepSeek Harness status bubble while a command runs](https://raw.githubusercontent.com/hanzhongchang/dsh-kurocat-hook/main/assets/demo.jpg)

> **Prerequisite: install KuroCat first.** This plugin only *drives* an existing KuroCat desktop pet — it is
> **not** the pet itself, and on its own it shows nothing at all. Install KuroCat from the official repository
> [qianyiai/KuroCat](https://github.com/qianyiai/kurocat), start it, and keep it running. The KuroCat project
> states that its only official site is [kurocat.org](https://kurocat.org/) and its only official repository is
> `qianyiai/KuroCat`; lookalike domains have been used for impersonation. **Without a running KuroCat this plugin
> does nothing.**

While an agent runs, the pet shows what is actually happening:

| Moment | Pet shows |
|---|---|
| a turn starts | **处理任务中…** and the cat types on its keyboard |
| the model reasons | **思考中…** |
| the model writes the answer | **回复中…** |
| a tool is called | **读取文件（read）**, **执行命令（pwsh）**, **搜索代码（grep）** … |
| the agent needs your approval | **等待你确认…** |
| a tool or the agent fails | **执行出错** / **工具失败: \<tool\>** |
| the turn ends | **任务完成！** |

Everything above is produced by **runtime events**. The model never knows this plugin exists, and it never
reports status: there is no system-prompt rule to forget and no MCP tool to skip.

## Why not a prompt, an MCP tool, or a shell hook?

All three are common ways to wire an agent into a desktop pet. All three are worse:

| Approach | Failure mode |
|---|---|
| System-prompt rule ("remember to POST /hook") | the model forgets, and status text burns context every turn |
| MCP tool (`set_agent_status`) | only fires when the model decides to call it |
| `command` hook (spawn a program per event) | one process per event, plus a shell-quoting surface |

This plugin subscribes to DSH's own interception seams and POSTs over HTTP from inside the process. There is
**no child process per event**, and nothing depends on model behaviour.

> DSH also ships a Claude-Code-compatible hooks bridge (`@deepseek-ai/dsh-hooks-claude-code`) that reads a
> `hooks.json`. That package is not part of the shipped bundles, so a Cordis bundle (what this repo is) is the
> supported path, and it is strictly cheaper.

## Requirements

- **DeepSeek Harness** with Cordis plugin bundles — this package is a bundle (`dsh.bundle.patch`).
- **KuroCat installed and running** — this plugin is only the bridge. Get KuroCat from
  [qianyiai/KuroCat](https://github.com/qianyiai/kurocat); it must be running and expose its hook endpoint on
  `http://127.0.0.1:27420/hook` (its default).
- Node.js **20+** (DSH already provides one) and `git` for the Git install form.
- No dependencies and no build step.

## Install

### Step 0 — install and start KuroCat

This repository contains **only the DSH-side bridge**. Download and install KuroCat from
[qianyiai/KuroCat](https://github.com/qianyiai/kurocat), launch it, and confirm the pet appears on your desktop.
If you skip this step, every step below still "succeeds" — there is simply nothing to display, and no error is
raised anywhere.

### One command (recommended)

```bash
dsh plugin --profile web add dsh-kurocat-hook
```

The package is published on the npm registry and mirrored to npmmirror, so in mainland China this is usually the
faster path. To install from Git instead:

```bash
dsh plugin --profile web add github:hanzhongchang/dsh-kurocat-hook
```

Append `#<tag>` — any tag from the [releases page](https://github.com/hanzhongchang/dsh-kurocat-hook/releases) — to
pin a release instead of tracking the default branch.

Either form forwards to pnpm inside the profile directory and then enables the **KuroCat desktop pet hook** row.
With HMR the change is live at once; without it, restart the harness. A Git install needs `git` on the machine, and
DSH reaches the repository with `git ls-remote` (5 s deadline) before pnpm starts, so a network that cannot reach
GitHub fails that check before anything is downloaded.

### Through the DSH UI

1. Open **Plugins**.
2. Choose **Add plugin** and enter the package name `dsh-kurocat-hook` — or paste a Git address, or pick this
   repository's directory to work on a checkout.
3. Enable the **KuroCat desktop pet hook** row.

### Through the plugin manager tool

Pass the same install spec, or the absolute path of a checkout:

```text
install_bundle
  target: dsh-kurocat-hook
```

The bundle is installed into the active profile and survives restart. `application: applied` in the result means
the configuration change is live; it does not by itself prove the pet received events.

## Verify

Start any session. You should see **处理任务中…** when the turn opens and **任务完成！** when it closes, with
tool activity in between. A quick manual check of the endpoint (UTF-8 body, otherwise non-ASCII text is mangled
on Windows):

```powershell
$body = [Text.Encoding]::UTF8.GetBytes('{"status":"working","source":"manual","text":"测试"}')
Invoke-WebRequest -Uri 'http://127.0.0.1:27420/hook' -Method POST -Body $body `
  -ContentType 'application/json; charset=utf-8' -UseBasicParsing
```

A healthy endpoint answers `{"dispatched":true,...}`.

## Event mapping

| DSH event | Dispatch | Pet status | Bubble | TTL |
|---|---|---|---|---|
| `agent/status` → `running` | emit | `working` | 处理任务中… | 300000 |
| `agent/assistant-stream` → `start` / `reasoning-delta` | emit | `thinking` | 思考中… | 300000 |
| `agent/assistant-stream` → `text-delta` | emit | `working` | 回复中… | 300000 |
| `tools/pre-execute` | waterfall | `working` | `<activity label>` | 300000 |
| `approval/request` | waterfall | `waiting` | 等待你确认… | 300000 |
| `agent/error` | emit | `error` | 执行出错 | 15000 |
| `tools/result` with `isError` | emit | `error` | 工具失败: `<tool>` | 15000 |
| `agent/status` → `idle` | emit | `done` | 任务完成！ | 10000 |

`emit` listeners are observation-only. The two `waterfall` listeners always delegate with `next()`, so tool
dispatch and approval decisions keep their original behaviour.

## Behaviour notes

**Phases overwrite each other.** Every transition sends a new event, so a stale label never survives into the next
phase — which is why ongoing phases can safely use a long TTL.

**`done` is terminal for its turn.** After the completion bubble is sent, trailing stream frames are ignored for a
5 s grace window, so a late `text-delta` cannot relabel a finished turn as "回复中…". A new turn clears the state.

**Completion is not tied to having seen the turn start.** If the plugin is reloaded mid-turn, the next `idle` still
reports completion as long as some activity was observed; a boot-time `idle` stays silent.

**Failure isolation.** Every send is fire-and-forget with a 1.5 s abort, and every handler is wrapped so a missing
or crashed pet can never affect tool execution, approvals, or the turn.

### Pacing

| Rule | Window |
|---|---|
| identical status + text | 1.2 s |
| tool activity announcements | 2.5 s |
| tool-failure bubbles | 5 s |
| completion suppressed after an error | 15 s |
| stream keep-alive refresh | 60 s |
| trailing frames ignored after `done` | 5 s |

### Why the TTL is 300000 ms

KuroCat caps a status bubble's `ttlMs` at 300000 ms (5 minutes). Shorter values (KuroCat's own default for
`working` is 45 s) make the bubble vanish mid-task, which is exactly what a persistent status display must avoid.
Completion and error notices intentionally stay brief.

## Limitations

- KuroCat must be running; otherwise every notification is silently dropped (by design).
- A single task that produces **no event at all for 5 minutes** (no tool call, no stream frame) will let the
  bubble expire. That is KuroCat's cap, not a plugin choice.
- Bubble wording is Chinese and the source badge is `DeepSeek`; both are constants at the top of `index.js`
  (`TOOL_LABELS`, `SOURCE`) if you want to localize them.
- `agent/assistant-stream` is in-process presentation data; if a DSH version does not publish it, the plugin
  degrades to turn-level plus tool-level announcements.

## Troubleshooting

| Symptom | Check |
|---|---|
| No bubbles at all | Is KuroCat running? Does `http://127.0.0.1:27420/hook` answer? Is the plugin row enabled? |
| Only start/end, no tool labels | DSH version without `tools/pre-execute`, or the tool name is unknown (falls back to `调用 <name>`) |
| Bubble disappears mid-task | Task produced no event for 5 minutes (see Limitations) |
| Bubble stuck on an old phase | Reload the plugin; phase state is per plugin instance |
| `{\"dispatched\":false}` | Body was not the `{status,text,...}` shape, or the endpoint rejected it |

## Development

```bash
npm test
```

The suite loads the plugin against a stub context and a stubbed `fetch`, then asserts the emitted phase sequence
for a normal turn, the trailing-frame race, a mid-turn reload, a boot-time idle, tool announcements, and approval
delegation.

## Uninstall

Remove the bundle (plugin manager `remove_bundle`, or disable the row under **Plugins**). Unloading the bundle
unregisters every listener; nothing is left behind.

## License

Licensed under the [Apache License 2.0](./LICENSE). Attribution is recorded in [NOTICE](./NOTICE).

Copyright 2026 hanzhongchang.
