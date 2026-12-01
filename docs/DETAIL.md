# KuroCat 桌宠状态联动 / KuroCat desktop pet hooks

由 DeepSeek Harness 的运行时事件驱动 KuroCat 桌宠，与模型是否主动上报无关。

Drives the KuroCat desktop pet from DeepSeek Harness runtime events, independent of the model.

> **前置条件 / Prerequisite：** 必须先在 [qianyiai/KuroCat](https://github.com/qianyiai/kurocat) 安装并运行 KuroCat。本插件只驱动已运行的桌宠，**不是**桌宠本体；未安装或未运行时不会有任何效果。
>
> Requires [KuroCat](https://github.com/qianyiai/kurocat) to be installed and running. This plugin only drives an existing pet; without it there is no effect.

## 阶段模型 / Phase model

每个阶段都会**覆盖**上一阶段的气泡，所以思考时不会残留上一条工具名。唯一的例外是 `done`：它在该回合内是**终态**，并在结束后 5 秒的宽限窗口内忽略迟到的流式帧，避免「任务完成！」被残留的 `text-delta` 重新标成「回复中…」。

Each phase overwrites the previous bubble, so a stale tool label never survives into the next phase. The exception is `done`: it is terminal for that turn and ignores trailing stream frames for a 5 s grace window, so a late `text-delta` cannot relabel a finished turn as "replying".

| Harness 事件 | 桌宠状态 | 气泡文字 | TTL |
|---|---|---|---|
| `agent/status` → `running` | `working` | 处理任务中… | 5 分钟 |
| `assistant-stream` 帧 `start` / `chunk: reasoning-delta` | `thinking` | 思考中…（推理中） | 5 分钟 |
| `assistant-stream` 帧 `chunk: text-delta` | `working` | 回复中…（正在写正文） | 5 分钟 |
| `tools/pre-execute`（每次工具调用） | `working` | 读取文件（read）／执行命令（pwsh）／搜索代码（grep）… | 5 分钟 |
| `approval/request` | `waiting` | 等待你确认… | 5 分钟 |
| `agent/error` | `error` | 执行出错 | 15 秒 |
| `tools/result` 且 `result.isError` | `error` | 工具失败: <工具名> | 15 秒 |
| `agent/status` → `idle`（本轮曾开始过） | `done` | 任务完成！ | 10 秒 |

**思考与正文的区分**来自流式帧的内容类型：`reasoning-delta` 是推理，`text-delta` 是可见正文，两者互斥切换。所以「思考中…」和「回复中…」是同一个回合内两个不同阶段，不会混在一起。

**为什么用 5 分钟**：KuroCat 的 `ttlMs` 上限是 300000ms。之前的 12～30 秒会在任务中途让气泡消失，无法持续显示状态。由于每个阶段都会发送新事件覆盖旧气泡，长 TTL 不会显示过期阶段，只解决「正在干活时状态突然没了」。

**保活**：流式阶段每收到一帧都会刷新当前阶段（内部限制为最多每 60 秒一次请求）。5 分钟 TTL 已能覆盖绝大多数情况，保活只是兜底。

全部通知由运行时事件产生，**不需要模型知道该插件的存在，也不需要模型上报任何状态**。

All notifications come from runtime events: the model neither knows this plugin exists nor reports anything.

## 节奏控制 / Pacing

- 相同状态 + 相同文字：1.2 秒内不重复。
- 工具动作播报：2.5 秒内最多一次（快速连调工具时保持可读）。
- 工具失败气泡：5 秒内最多一次。
- 错误发生后 15 秒内的 `idle` 不再报「任务完成！」，避免错误被完成气泡掩盖。
- 进行中状态 TTL 统一为 5 分钟；结束类状态（done 10 秒 / error 15 秒）短暂显示后自动消失。

## 限制 / Limitations

- 需要 KuroCat 在本机 `127.0.0.1:27420` 运行；未运行时所有通知静默丢弃，Harness 行为不受影响。
- 通知是"发出即忘"（fire-and-forget），不重试、不排队。
- `approval/request` 监听器永远调用 `next()` 委派，不参与审批决策，只旁听。
- `agent/assistant-stream` 是进程内监视数据，不参与回放；若某个版本不发布该事件，则只退化为「回合级 + 工具级」播报。
- 若一次任务超过 5 分钟且期间没有任何新事件（无工具调用、无流式帧），气泡仍会到期消失。
