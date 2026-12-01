/**
 * KuroCat companion hook.
 *
 * Runtime-intercepted status bridge: subscribes to DeepSeek Harness runtime
 * events and forwards the *current phase* to the local KuroCat desktop pet over
 * HTTP, so the pet types while work runs and bubbles on waiting / error / done.
 *
 * Nothing here depends on the model knowing this plugin exists, and nothing
 * here asks the model to report anything: every notification is produced by a
 * runtime event, never by a model action.
 *
 * Phase model. Each phase overwrites the previous one, so the pet never shows a
 * stale label from an earlier step:
 *   agent/status            running  -> working   "处理任务中…"
 *   agent/assistant-stream  start    -> thinking  "思考中…"
 *   agent/assistant-stream  text     -> working   "回复中…"
 *   tools/pre-execute       any tool -> working   "<what it does>"  (5 min TTL)
 *   approval/request                 -> waiting   "等待你确认…"
 *   agent/error                      -> error
 *   tools/result            isError  -> error
 *   agent/status            idle     -> done      "任务完成！"
 *
 * `done` is terminal for its turn: trailing stream frames are ignored for a
 * short grace window so a late chunk cannot relabel a finished turn.
 *
 * Every notification is fire-and-forget and failure-isolated: a missing or
 * crashed pet can never affect tool execution, approvals, or the turn.
 */

/** Local KuroCat hook endpoint (UTF-8 JSON, POST). */
const ENDPOINT = 'http://127.0.0.1:27420/hook'

/** Badge shown in the pet's pill bubble. */
const SOURCE = 'DeepSeek'

/**
 * Per-phase display TTL (KuroCat caps a status bubble at 300000 ms).
 * Every phase transition sends a new event that overwrites the previous label,
 * so a long TTL never shows a stale phase; it only stops an in-progress phase
 * from vanishing mid-task, which is what the 12–30 s defaults caused.
 * One-shot notices stay brief so a finished task does not keep a stale pill.
 */
const TTL = {
  turn: 300000,
  thinking: 300000,
  reply: 300000,
  tool: 300000,
  waiting: 300000,
  error: 15000,
  done: 10000,
}

/**
 * While a streaming phase continues, refresh its bubble this often. The long TTL
 * already covers a slow stream, so this is only a coarse safety net.
 */
const KEEPALIVE_MS = 60000

/** Minimum gap between two notifications carrying the same status and text. */
const MIN_GAP_MS = 1200

/** Minimum gap between two "正在做什么" bubbles, so a fast tool loop stays readable. */
const TOOL_GAP_MS = 2500

/** Suppress the completion bubble this long after an error already bubbled. */
const ERROR_SUPPRESS_DONE_MS = 15000

/** Minimum gap between tool-failure bubbles. */
const TOOL_ERROR_GAP_MS = 5000

/**
 * Window after `done` during which trailing stream frames are ignored.
 * Long enough to absorb the frames a finished turn still emits, short enough
 * that a turn which never announced `agent/status: running` can still take over.
 */
const DONE_GRACE_MS = 5000

/** Human-facing activity labels for the harness's built-in tools. */
const TOOL_LABELS = {
  read: '读取文件',
  write: '写入文件',
  edit: '修改文件',
  grep: '搜索代码',
  glob: '查找文件',
  pwsh: '执行命令',
  bash: '执行命令',
  web_search: '联网搜索',
  web_fetch: '抓取网页',
  subagent: '分派子任务',
  subagent_fork: '分派子任务',
  todo_write: '整理计划',
  present: '交付文件',
  skill: '加载技能',
  job_output: '查看后台任务',
  job_list: '查看后台任务',
  job_kill: '停止后台任务',
  ask_user_question: '等待你的回答',
}

const state = {
  lastKey: '',
  lastAt: 0,
  /**
   * The phase currently shown on the pet. `done` is terminal: it stays put until
   * the next turn starts, so a late stream frame cannot resurrect "回复中…".
   */
  phase: '',
  /** Whether activity was observed since the last completion. */
  sawActivity: false,
  /** When `done` was announced, for the trailing-frame grace window. */
  doneAt: 0,
  errorAt: 0,
  toolErrorAt: 0,
  lastToolAt: 0,
  streamPhase: '',
}

/**
 * POST one event to the pet. Never throws and never awaits.
 * @param {Record<string, unknown>} event - hook payload fields.
 */
function send(event) {
  try {
    const body = JSON.stringify({ source: SOURCE, ...event })
    let signal
    try {
      signal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(1500) : undefined
    } catch {
      signal = undefined
    }
    const request = fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body,
      ...(signal ? { signal } : {}),
    })
    // Swallow the resolved response too; the pet endpoint replies with JSON we do not need.
    Promise.resolve(request).then(
      (response) => { try { response.body?.cancel?.() } catch { /* already consumed */ } },
      () => {},
    )
  } catch {
    // The pet is optional: absence must never surface as a harness error.
  }
}

/**
 * Send a phase notification, de-duplicated by status + text.
 * @param {string} kind - working | thinking | waiting | error | done.
 * @param {string} text - short bubble text.
 * @param {{ autoType?: boolean, ttlMs?: number, sound?: boolean }} opts - display options.
 */
function notify(kind, text, opts = {}) {
  const now = Date.now()
  const key = `${kind}\u0000${text}`
  const window = opts.keepAliveMs ?? MIN_GAP_MS
  if (key === state.lastKey && now - state.lastAt < window) return
  state.lastKey = key
  state.lastAt = now
  send({
    status: kind,
    text,
    autoType: opts.autoType ?? false,
    ...(opts.ttlMs ? { ttlMs: opts.ttlMs } : {}),
    ...(opts.sound ? { sound: true } : {}),
  })
}

/**
 * Announce what the harness is doing right now. Tool announcements use their
 * own gap instead of the plain de-duplication above, so the first tool of a
 * turn is never swallowed by the generic phase text sent moments earlier.
 * @param {string} text - activity phrase such as "搜索代码（grep）".
 */
function notifyTool(text) {
  const now = Date.now()
  if (now - state.lastToolAt < TOOL_GAP_MS) return
  state.lastToolAt = now
  state.lastKey = `working\u0000${text}`
  state.lastAt = now
  send({ status: 'working', text, autoType: true, ttlMs: TTL.tool })
}

/**
 * Turn a tool name into a short human-readable activity phrase.
 * @param {string} name - the tool's registered name, optionally MCP-qualified.
 * @returns {string} bubble text such as "搜索代码（grep）".
 */
function toolText(name) {
  const raw = String(name || '')
  // `mcp__server__tool` -> `tool`
  const key = raw.replace(/^mcp__[^_]+__/, '')
  const label = TOOL_LABELS[key]
  return label ? `${label}（${key}）` : `调用 ${key || '工具'}`
}

/** Cordis plugin name used by loader diagnostics. */
export const name = 'kurocat-hook'

/**
 * Subscribe to the interception seams. `ctx.on` disposers are owned by the
 * plugin fiber, so unloading this bundle removes every listener.
 * @param {import('@deepseek-ai/cordis').Context} ctx - host context.
 */
export function apply(ctx) {
  ctx.on('agent/status', (payload) => {
    const status = payload?.status
    if (status === 'running') {
      state.phase = 'working'
      state.sawActivity = true
      notify('working', '处理任务中…', { autoType: true, ttlMs: TTL.turn })
      return
    }
    if (status !== 'idle') return
    // `done` is terminal for this turn: never re-announce a finished turn.
    if (state.phase === 'done') return
    // Nothing observed since load/previous completion: a boot-time idle, not work.
    if (!state.sawActivity) return
    state.sawActivity = false
    state.phase = 'done'
    state.doneAt = Date.now()
    if (Date.now() - state.errorAt < ERROR_SUPPRESS_DONE_MS) return
    notify('done', '任务完成！', { ttlMs: TTL.done })
  })

  // Stream frames separate reasoning from visible text: `reasoning-delta` is
  // thinking, `text-delta` is the answer being written. Each chunk refreshes the
  // current phase, and the keep-alive window bounds that to one POST per minute.
  ctx.on('agent/assistant-stream', (payload) => {
    // A finished turn must not be relabelled by a trailing frame.
    if (state.phase === 'done' && Date.now() - state.doneAt < DONE_GRACE_MS) return
    const frame = payload?.frame
    if (!frame) return
    if (frame.type === 'start') {
      state.streamPhase = 'reasoning'
      state.phase = 'thinking'
      state.sawActivity = true
      notify('thinking', '思考中…', { autoType: true, ttlMs: TTL.thinking })
      return
    }
    if (frame.type === 'end') {
      state.streamPhase = ''
      return
    }
    if (frame.type !== 'chunk') return
    const chunkType = frame.chunk?.type
    const next = chunkType === 'text-delta' ? 'text' : chunkType === 'reasoning-delta' ? 'reasoning' : ''
    if (!next) return
    state.streamPhase = next
    state.sawActivity = true
    if (next === 'text') {
      state.phase = 'working'
      notify('working', '回复中…', { autoType: true, ttlMs: TTL.reply, keepAliveMs: KEEPALIVE_MS })
    } else {
      state.phase = 'thinking'
      notify('thinking', '思考中…', { autoType: true, ttlMs: TTL.thinking, keepAliveMs: KEEPALIVE_MS })
    }
  })

  // Announce each tool call so a long turn keeps showing what is happening.
  // Waterfall: notify defensively, then always delegate the decision.
  ctx.on('tools/pre-execute', async (exec, next) => {
    try {
      // A tool call means a turn is live again, even after a late "done".
      state.phase = 'working'
      state.sawActivity = true
      notifyTool(toolText(exec?.name))
    } catch {
      // Never let the pet affect tool dispatch.
    }
    return typeof next === 'function' ? next() : undefined
  })

  ctx.on('agent/error', () => {
    state.errorAt = Date.now()
    state.sawActivity = true
    notify('error', '执行出错', { ttlMs: TTL.error, sound: true })
  })

  ctx.on('tools/result', (exec, result) => {
    if (!result?.isError) return
    const now = Date.now()
    if (now - state.toolErrorAt < TOOL_ERROR_GAP_MS) return
    state.toolErrorAt = now
    state.errorAt = now
    state.sawActivity = true
    notify('error', `工具失败: ${exec?.name ?? 'unknown'}`, { ttlMs: TTL.error, sound: true })
  })

  ctx.on('approval/request', (request, next) => {
    try {
      if (state.phase !== 'done') {
        state.phase = 'waiting'
        state.sawActivity = true
        notify('waiting', '等待你确认…', { ttlMs: TTL.waiting, sound: true })
      }
    } catch {
      // An approval must never fail because the pet is unreachable.
    }
    // Non-terminal answerer: always delegate to the deployment's real answerer.
    return typeof next === 'function' ? next() : undefined
  })
}
