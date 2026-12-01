import { test } from 'node:test'
import assert from 'node:assert/strict'

const SOURCE = new URL('../index.js', import.meta.url)

let generation = 0

/**
 * Load a fresh plugin instance with a stubbed pet endpoint.
 *
 * Each load gets a unique query string so Node re-evaluates the module and its
 * module-level phase state starts clean, which mirrors a plugin reload.
 *
 * `emit` drives single-payload (emit-mode) events. Two-argument waterfall
 * listeners are called directly so each test controls its `next` callback.
 */
async function load() {
  /** @type {object[]} */
  const calls = []
  globalThis.fetch = async (_url, options) => {
    calls.push(JSON.parse(options.body))
    return { body: { cancel() {} } }
  }

  generation += 1
  const mod = await import(`${SOURCE.href}?v=${generation}`)

  /** @type {Record<string, Function[]>} */
  const listeners = {}
  mod.apply({ on(name, fn) { (listeners[name] ||= []).push(fn) } })

  const emit = (name, payload) => {
    for (const fn of listeners[name] || []) fn(payload)
  }

  return { calls, emit, listeners }
}

/** @param {object[]} calls */
const summary = (calls) => calls.map((c) => `${c.status}:${c.text}`)

test('a normal turn walks working -> thinking -> reply -> done', async () => {
  const { calls, emit } = await load()

  emit('agent/status', { status: 'running' })
  emit('agent/assistant-stream', { frame: { type: 'start' } })
  emit('agent/assistant-stream', { frame: { type: 'chunk', chunk: { type: 'text-delta' } } })
  emit('agent/status', { status: 'idle' })

  assert.deepEqual(summary(calls), [
    'working:处理任务中…',
    'thinking:思考中…',
    'working:回复中…',
    'done:任务完成！',
  ])
})

test('a trailing stream frame cannot overwrite done', async () => {
  const { calls, emit } = await load()

  emit('agent/status', { status: 'running' })
  emit('agent/assistant-stream', { frame: { type: 'chunk', chunk: { type: 'text-delta' } } })
  emit('agent/status', { status: 'idle' })
  emit('agent/assistant-stream', { frame: { type: 'chunk', chunk: { type: 'text-delta' } } })

  assert.equal(calls.filter((c) => c.status === 'done').length, 1)
  assert.equal(calls.at(-1).status, 'done')
})

test('a turn that never announced running still reports completion', async () => {
  const { calls, emit } = await load()

  // What a mid-turn plugin reload sees: no `running`, only stream frames.
  emit('agent/assistant-stream', { frame: { type: 'chunk', chunk: { type: 'text-delta' } } })
  emit('agent/status', { status: 'idle' })

  assert.deepEqual(summary(calls), ['working:回复中…', 'done:任务完成！'])
})

test('a boot-time idle emits nothing', async () => {
  const { calls, emit } = await load()

  emit('agent/status', { status: 'idle' })

  assert.deepEqual(calls, [])
})

test('a tool call announces an activity phrase and still delegates', async () => {
  const { calls, listeners } = await load()
  const preExecute = listeners['tools/pre-execute'][0]

  let delegated = false
  const decision = await preExecute({ name: 'grep' }, () => { delegated = true; return 'allow' })

  assert.equal(delegated, true)
  assert.equal(decision, 'allow')
  assert.deepEqual(summary(calls), ['working:搜索代码（grep）'])
})

test('an MCP-qualified tool name is normalized', async () => {
  const { calls, listeners } = await load()

  await listeners['tools/pre-execute'][0]({ name: 'mcp__kurocat__get_settings' }, () => 'allow')

  assert.deepEqual(summary(calls), ['working:调用 get_settings'])
})

test('approval announces waiting and always delegates', async () => {
  const { calls, listeners } = await load()
  const approve = listeners['approval/request'][0]

  let delegated = false
  const outcome = await approve({}, () => { delegated = true; return 'allowed-once' })

  assert.equal(delegated, true)
  assert.equal(outcome, 'allowed-once')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].status, 'waiting')
})

test('ongoing phases use the maximum bubble lifetime, notices stay brief', async () => {
  const { calls, emit } = await load()

  emit('agent/status', { status: 'running' })
  emit('agent/status', { status: 'idle' })

  const byStatus = Object.fromEntries(calls.map((c) => [c.status, c.ttlMs]))
  assert.equal(byStatus.working, 300000)
  assert.equal(byStatus.done, 10000)
})

test('a failing tool reports an error bubble', async () => {
  const { calls, listeners } = await load()

  listeners['tools/result'][0]({ name: 'pwsh' }, { isError: true })

  assert.equal(calls.length, 1)
  assert.equal(calls[0].status, 'error')
  assert.match(calls[0].text, /pwsh/)
})
