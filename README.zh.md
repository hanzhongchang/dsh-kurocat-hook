# dsh-kurocat-hook

[![npm version](https://img.shields.io/npm/v/dsh-kurocat-hook)](https://www.npmjs.com/package/dsh-kurocat-hook)
[![license](https://img.shields.io/npm/l/dsh-kurocat-hook)](./LICENSE)
[![node](https://img.shields.io/badge/node-%E2%89%A520-4D6BFE)](https://nodejs.org)

**安装：** `dsh plugin --profile web add dsh-kurocat-hook` — [English](README.md)

一个把 **KuroCat 桌宠** 变成 Agent 工作状态显示器的 **DeepSeek Harness**（DSH）插件。

![KuroCat 正在显示 DeepSeek Harness 的状态气泡](https://raw.githubusercontent.com/hanzhongchang/dsh-kurocat-hook/main/assets/demo.jpg)

> **前置条件：请先安装 KuroCat。** 本插件只负责*驱动*已经运行的 KuroCat 桌宠，它**不是**桌宠本体，单独安装不会有任何显示效果。请从官方仓库 [qianyiai/KuroCat](https://github.com/qianyiai/kurocat) 安装并启动 KuroCat，并保持它运行。KuroCat 项目声明其唯一官网为 [kurocat.org](https://kurocat.org/)、唯一官方仓库为 `qianyiai/KuroCat`，其他相似域名曾出现仿冒。**KuroCat 未运行时，本插件不会做任何事。**

Agent 干活时，小猫会实时显示它在做什么：

| 时刻 | 桌宠显示 |
|---|---|
| 回合开始 | **处理任务中…**，小猫自动敲键盘 |
| 模型推理 | **思考中…** |
| 模型写正文 | **回复中…** |
| 调用工具 | **读取文件（read）**、**执行命令（pwsh）**、**搜索代码（grep）**… |
| 需要你审批 | **等待你确认…** |
| 工具或 Agent 出错 | **执行出错** / **工具失败: \<工具名\>** |
| 回合结束 | **任务完成！** |

全部由**运行时事件**驱动。模型不知道这个插件存在，也从不主动上报状态——没有会被遗忘的提示词规则，也没有会被跳过的 MCP 工具。

## 为什么不用提示词 / MCP 工具 / 命令行 hook

| 做法 | 失效方式 |
|---|---|
| 系统提示词写「记得 POST /hook」 | 模型会忘；而且每轮都浪费上下文 |
| 暴露 MCP 工具 `set_agent_status` | 只有模型想起来调用时才生效 |
| `command` 类型 hook（每个事件拉起一个程序） | 每个事件一个进程，还要处理 shell 引号 |

本插件订阅 DSH 自己的拦截点，在进程内直接发 HTTP：**每个事件零子进程**，且完全不依赖模型行为。

> DSH 确实自带 Claude Code 兼容的 hooks 桥接包（`@deepseek-ai/dsh-hooks-claude-code`），但它不在随发行版附带的 bundle 清单里。所以 Cordis bundle（本仓库的形态）才是受支持的路径，而且开销更小。

## 环境要求

- **DeepSeek Harness**，支持 Cordis 插件 bundle（本包通过 `dsh.bundle.patch` 声明）。
- **KuroCat 已安装并运行** —— 本插件只是桥接层。请从 [qianyiai/KuroCat](https://github.com/qianyiai/kurocat) 获取；它需要在本机运行并暴露状态端点 `http://127.0.0.1:27420/hook`（默认端口）。
- Node.js **20+**（DSH 自带）；用 Git 方式安装时需要本机有 `git`。
- 无第三方依赖，无构建步骤。

## 安装

### 第 0 步 —— 先安装并启动 KuroCat

本仓库**只包含 DSH 这一侧的桥接**。请先从 [qianyiai/KuroCat](https://github.com/qianyiai/kurocat) 下载并安装 KuroCat，启动后确认桌面上已经出现小猫。跳过这一步的话，下面每一步都会显示“成功”，但你不会看到任何效果，也不会报任何错。

### 一行命令（推荐）

```bash
dsh plugin --profile web add dsh-kurocat-hook
```

包已发布到 npm registry，npmmirror 会自动同步，国内通常走镜像更快。想从 Git 安装：

```bash
dsh plugin --profile web add github:hanzhongchang/dsh-kurocat-hook
```

在地址后面加 `#<tag>`——[releases 页](https://github.com/hanzhongchang/dsh-kurocat-hook/releases) 上任意一个 tag 都行——就能钉死某个版本，而不是跟默认分支。

两种写法都会在 profile 目录里转发给 pnpm，装完自动启用 **KuroCat desktop pet hook** 这一行。开了 HMR 立即生效，没开就重启一次 Harness。Git 安装另外要求本机有 `git`，而且 DSH 会先用 `git ls-remote` 探一次仓库（5 秒超时），网络到不了 GitHub 时会在下载任何东西之前就失败。

### 通过 DSH 界面

1. 打开 **Plugins**。
2. 选择 **Add plugin**，填包名 `dsh-kurocat-hook`；也可以粘贴 Git 地址，或者选本仓库目录在本地改动。
3. 启用 **KuroCat desktop pet hook** 这一行。

### 通过插件管理工具

用同一个安装 spec，或者本仓库的绝对路径：

```text
install_bundle
  target: dsh-kurocat-hook
```

安装后进入当前 profile，重启后依然有效。返回 `application: applied` 表示配置变更已生效，但不等于宠物已经收到事件。

## 验证

开始任意一个会话：回合开始时出现 **处理任务中…**，中间显示工具动作，结束时出现 **任务完成！**。

也可以手动打一次端点（请求体必须是 UTF-8 字节，否则 Windows 下中文会乱码）：

```powershell
$body = [Text.Encoding]::UTF8.GetBytes('{"status":"working","source":"manual","text":"测试"}')
Invoke-WebRequest -Uri 'http://127.0.0.1:27420/hook' -Method POST -Body $body `
  -ContentType 'application/json; charset=utf-8' -UseBasicParsing
```

端点正常时返回 `{"dispatched":true,...}`。

## 事件映射

| DSH 事件 | 派发方式 | 桌宠状态 | 气泡文字 | TTL |
|---|---|---|---|---|
| `agent/status` → `running` | emit | `working` | 处理任务中… | 300000 |
| `agent/assistant-stream` → `start` / `reasoning-delta` | emit | `thinking` | 思考中… | 300000 |
| `agent/assistant-stream` → `text-delta` | emit | `working` | 回复中… | 300000 |
| `tools/pre-execute` | waterfall | `working` | `<动作标签>` | 300000 |
| `approval/request` | waterfall | `waiting` | 等待你确认… | 300000 |
| `agent/error` | emit | `error` | 执行出错 | 15000 |
| `tools/result` 且 `isError` | emit | `error` | 工具失败: `<工具名>` | 15000 |
| `agent/status` → `idle` | emit | `done` | 任务完成！ | 10000 |

`emit` 监听器只做观察。两个 `waterfall` 监听器永远调用 `next()` 委派，工具派发与审批决策保持原有行为。

## 行为说明

**阶段互相覆盖。** 每次切换都会发一条新事件，所以不会残留上一阶段的标签——这也是进行中状态可以安全使用长 TTL 的原因。

**`done` 在所属回合内是终态。** 发出完成气泡后，5 秒宽限窗口内忽略迟到的流式帧，避免「任务完成！」被残留的 `text-delta` 重新标成「回复中…」。新回合会重置状态。

**完成上报不依赖「是否见过回合开始」。** 若插件在回合中途被重载，只要之后观察到过活动，`idle` 仍会正确上报完成；启动时的 `idle` 则保持静默。

**故障隔离。** 每次发送都是发出即忘并带 1.5 秒超时，所有处理器都包了异常保护，KuroCat 未运行或崩溃都不会影响工具执行、审批或回合。

### 节奏控制

| 规则 | 窗口 |
|---|---|
| 相同状态 + 相同文字 | 1.2 秒 |
| 工具动作播报 | 2.5 秒 |
| 工具失败气泡 | 5 秒 |
| 错误后抑制完成气泡 | 15 秒 |
| 流式保活刷新 | 60 秒 |
| `done` 后忽略迟到帧 | 5 秒 |

### 为什么 TTL 是 300000ms

KuroCat 对状态气泡的 `ttlMs` 上限就是 300000ms（5 分钟）。更短的值（KuroCat 对 `working` 的默认值是 45 秒）会让气泡在任务中途消失，而这正是持久状态显示最该避免的。完成与错误提示刻意保持短暂。

## 限制

- KuroCat 必须运行；不运行时所有通知静默丢弃（这是刻意的）。
- 若某个任务**连续 5 分钟没有任何事件**（无工具调用、无流式帧），气泡仍会到期消失。这是 KuroCat 的上限，不是插件的选择。
- 气泡文案为中文、来源徽标为 `DeepSeek`，都是 `index.js` 顶部的常量（`TOOL_LABELS`、`SOURCE`），可按需本地化。
- `agent/assistant-stream` 是进程内展示数据；若某个 DSH 版本不发布该事件，插件会退化为「回合级 + 工具级」播报。

## 排障

| 现象 | 检查 |
|---|---|
| 完全没有气泡 | KuroCat 是否运行？`http://127.0.0.1:27420/hook` 是否有响应？插件行是否启用？ |
| 只有开始/结束，没有工具标签 | DSH 版本没有 `tools/pre-execute`，或工具名未知（会退化为 `调用 <工具名>`） |
| 任务中途气泡消失 | 连续 5 分钟无事件（见「限制」） |
| 气泡停在旧阶段 | 重载插件；阶段状态是每个插件实例私有的 |
| 返回 `{"dispatched":false}` | 请求体不是 `{status,text,...}` 结构，或被端点拒绝 |

## 开发

```bash
npm test
```

测试用桩上下文与桩 `fetch` 加载插件，断言正常回合、迟到帧竞态、中途重载、启动期 `idle`、工具播报、审批委派等场景下发出的事件序列。

## 卸载

移除 bundle（插件管理器的 `remove_bundle`，或在 **Plugins** 里禁用该行）。卸载会注销全部监听器，不留残余。

## 许可

基于 [Apache License 2.0](./LICENSE) 开源，署名信息见 [NOTICE](./NOTICE)。

Copyright 2026 hanzhongchang。
