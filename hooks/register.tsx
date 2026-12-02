import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { AgentRow, Call, Fx, LogLine, Motion, Tab, ThemeName, Turn, Usage } from '../types'

import { DENIED, clip, fmtDur, targetOf, toolLabel, verbFor } from './glyphs'
import { palette, statusColor } from './theme'
import {
  TABS,
  agentsBody,
  bandRow,
  bandWorkRow,
  drawLines,
  glitch,
  legend,
  logBody,
  notchLine,
  paneSerial,
  spread,
  toolsBody,
} from './views'
import type { Line } from './views'

type $ = EngineInterface

// Change a tag when that value's fields change: it declines what an earlier
// version stored, which outlives a reload.
const calls = atom({ plugin: 'netrunner', key: 'calls' } as const, [] as Call[], { shape: 'calls-1' })
const agents = atom({ plugin: 'netrunner', key: 'agents' } as const, [] as AgentRow[], { shape: 'agents-1' })
const log = atom({ plugin: 'netrunner', key: 'log' } as const, [] as LogLine[], { shape: 'log-1' })
const usage = atom({ plugin: 'netrunner', key: 'usage' } as const, null as Usage | null, { shape: 'usage-1' })
const turn = atom(
  { plugin: 'netrunner', key: 'turn' } as const,
  { isRunning: false, startedAt: 0, calls: 0, count: 0, sessionAt: 0, sid: '000000' } as Turn,
  { shape: 'turn-2' },
)
const fx = atom(
  { plugin: 'netrunner', key: 'fx' } as const,
  { tick: 0, glitch: 0, scan: -1, typed: 9999 } as Fx,
  { shape: 'fx-1' },
)
const tab = atom({ plugin: 'netrunner', key: 'tab' } as const, 'agents' as Tab)
const motion = atom({ plugin: 'netrunner', key: 'motion' } as const, 'low' as Motion)
const theme = atom({ plugin: 'netrunner', key: 'theme' } as const, 'red' as ThemeName)

const PANE = 'netwatch'
const MAX_CALLS = 200
const MAX_LOG = 100


// Timers by name. Each one starts on demand and is cancelled when its state
// ends, so nothing runs while the session sits idle.
const timers: Record<string, Timer | undefined> = {}

const stop = (name: string) => {
  timers[name]?.cancel()
  timers[name] = undefined
}

const stopAll = () => {
  for (const name of Object.keys(timers)) stop(name)
}

// Runs `step(frame)` every `ms` for `frames` frames (0: until stopped).
function animate($: $, name: string, ms: number, frames: number, step: (frame: number) => unknown, done?: () => unknown) {
  stop(name)
  let frame = 0
  timers[name] = $.clock.every(ms, () => {
    frame += 1
    void step(frame)
    if (frames > 0 && frame >= frames) {
      stop(name)
      void done?.()
    }
  })
}

const isRunning = (name: string) => timers[name] !== undefined

const atLeast = (have: Motion, need: Motion) =>
  have === 'high' || (have === 'low' && need === 'low')

const allows = (have: Motion, need: Motion) => have !== 'off' && atLeast(have, need)

async function pushLog($: $, kind: LogLine['kind'], text: string, level: Motion) {
  const at = await $.clock.now()
  await update($, log, lines => [...lines, { at, kind, text }].slice(-MAX_LOG))

  // Type-on: 3 characters a frame at 30/s, capped at 300 ms a line.
  if (allows(level, 'high')) {
    await update($, fx, f => ({ ...f, typed: 0 }))
    animate($, 'type', 33, 10, i => update($, fx, f => ({ ...f, typed: i * 3 })), () => update($, fx, f => ({ ...f, typed: 9999 })))
  }
}

function addCall($: $, call: Call) {
  return update($, calls, list => [...list, call].slice(-MAX_CALLS))
}

function endCall($: $, id: string, status: Call['status'], endedAt: number) {
  return update($, calls, list => list.map(c => (c.id === id ? { ...c, status, endedAt } : c)))
}

// Reads the status line's figures. When the reading moves, the meter eases
// over 4 frames and a cap holds the session's high mark.
async function refreshUsage($: $, level: Motion) {
  const [u, model] = await Promise.all([$.session.usage(), $.session.model()])
  const pct = Math.round(u.context.percent ?? 0)
  let from = pct

  await update($, usage, prev => {
    from = prev?.shown ?? pct
    return {
      model,
      pct,
      shown: allows(level, 'low') ? from : pct,
      peak: Math.max(prev?.peak ?? 0, pct),
      tokens: u.context.tokens ?? 0,
      window: u.context.window,
      usd: u.cost?.usd,
    }
  })

  if (from !== pct && allows(level, 'low')) {
    animate($, 'ease', 33, 4, i =>
      update($, usage, prev => (prev ? { ...prev, shown: Math.round(from + ((pct - from) * i) / 4) } : prev)),
    )
  }
}

const TERMINAL = new Set(['completed', 'failed', 'killed'])

// Snapshots `$.agent.list()` and returns the agents that just finished.
async function refreshAgents($: $): Promise<AgentRow[]> {
  const [list, now] = await Promise.all([$.agent.list(), $.clock.now()])
  const finished: AgentRow[] = []

  await update($, agents, prev => {
    const seen = new Map(prev.map(a => [a.id, a]))
    return list.map(a => {
      const old = seen.get(a.id)
      const isDone = TERMINAL.has(a.status)
      const row: AgentRow = {
        id: a.id,
        description: a.description,
        type: a.type,
        status: a.status,
        firstSeen: old?.firstSeen ?? now,
        endedAt: isDone ? (old?.endedAt ?? now) : undefined,
      }
      if (isDone && old !== undefined && !TERMINAL.has(old.status)) finished.push(row)
      return row
    })
  })

  return finished
}


const MOTIONS: Motion[] = ['off', 'low', 'high']
const THEMES: ThemeName[] = ['red', 'clouds']

// One toast per turn at most, and only for events with no row of their own.
let toastedThisTurn = false

async function level($: $) {
  return read($, motion)
}

// Chevron march while a turn runs: 6 frames a second, stopped at its end.
async function startMarch($: $) {
  if (!allows(await level($), 'low')) return
  animate($, 'march', 166, 0, () => update($, fx, f => ({ ...f, tick: f.tick + 1 })))
}

async function openNetwatch($: $) {
  await refreshAgents($)
  const result = await $.ui.open({ id: PANE, title: 'NETWATCH', focus: true, closeOnEscape: true })

  // Glitch-in and one scan sweep down the list, at the high motion level.
  if (allows(await level($), 'high')) {
    await update($, fx, f => ({ ...f, glitch: 3, scan: 0 }))
    animate($, 'glitch', 33, 3, i => update($, fx, f => ({ ...f, glitch: 3 - i })))
    animate($, 'scan', 66, 16, i => update($, fx, f => ({ ...f, scan: i })), () => update($, fx, f => ({ ...f, scan: -1 })))
  }
  return result
}

function toastOnce($: $, text: string) {
  if (toastedThisTurn) return
  toastedThisTurn = true
  $.ui.toast(text, { timeoutMs: 4000 })
}

async function noteFinished($: $) {
  const done = await refreshAgents($)
  const t = await read($, turn)
  // A background agent that finishes while the main loop is quiet has no
  // row of its own: that earns the turn's one toast.
  for (const a of done) {
    await pushLog($, a.status === 'completed' ? 'ok' : 'alert', `DAEMON // ${a.description} ${a.status.toUpperCase()}`, await level($))
    if (!t.isRunning) toastOnce($, `█ DAEMON █ »»» ${clip(a.description, 40)} ${a.status.toUpperCase()}   /netwatch FOR DETAILS`)
  }
}

export const register: Register = on => {
  // ── lifecycle ────────────────────────────────────────────────────────────

  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'netwatch', description: 'Open the NetWatch pane: agents, tools and the event log', argumentHint: '[agents|tools|log]' })
    await $.command.register({ name: 'cyber', description: 'NetRunner settings: motion off|low|high, theme red|clouds', argumentHint: 'motion <off|low|high> | theme <red|clouds>' })

    // Settings live in the store across sessions; $.state mirrors them.
    const storedMotion = await $.store.get('cyber.motion')
    const storedTheme = await $.store.get('cyber.theme')
    if (MOTIONS.includes(storedMotion as Motion)) await update($, motion, () => storedMotion as Motion)
    if (THEMES.includes(storedTheme as ThemeName)) await update($, theme, () => storedTheme as ThemeName)

    const [now, id] = await Promise.all([$.clock.now(), $.session.id()])
    await update($, turn, t => ({ ...t, isRunning: false, sessionAt: t.sessionAt || now, sid: id.replace(/[^a-z0-9]/gi, '').slice(0, 6) || t.sid }))

    const result = await next(e)
    await refreshUsage($, await level($))
    await refreshAgents($)
    await pushLog($, 'info', 'UPLINK ESTABLISHED', await level($))
    return result
  })

  on('session.end', async ($, e, next) => {
    stopAll()
    if (e.reason === 'clear') {
      // A /clear starts the run over: keep settings and the open tab.
      await update($, calls, () => [])
      await update($, agents, () => [])
      await update($, usage, () => null)
      await update($, turn, t => ({ ...t, isRunning: false, calls: 0, count: 0 }))
      await update($, fx, f => ({ ...f, tick: 0, glitch: 0, scan: -1, typed: 9999 }))
      await pushLog($, 'warn', 'MEMORY WIPED // /clear', 'off')
    }
    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      toastedThisTurn = false
      const now = await $.clock.now()
      await update($, turn, t => ({ ...t, isRunning: true, startedAt: now, calls: 0, count: t.count + 1 }))
      await startMarch($)
    }
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId !== undefined) {
      await noteFinished($)
      return result
    }

    stop('march')
    const t = await read($, turn)
    await update($, turn, x => ({ ...x, isRunning: false }))
    await refreshUsage($, await level($))
    await noteFinished($)
    await pushLog(
      $,
      e.isAborted ? 'warn' : 'ok',
      `TURN ${String(t.count).padStart(2, '0')} · ${fmtDur(e.durationMs)} · ${t.calls} CALLS${e.isAborted ? ' · JACKED OUT' : ''}`,
      await level($),
    )
    return result
  })

  on('session.compact', async ($, e, next) => {
    const result = await next(e)
    await refreshUsage($, await level($))
    await pushLog($, 'warn', 'CONTEXT COMPACTED', await level($))
    toastOnce($, '█ CTX █ »»» CONTEXT COMPACTED   /netwatch FOR DETAILS')
    return result
  }).catch(($, e, next) => next(e))

  // ── tool calls: observed, never changed ───────────────────────────────────

  on('tool.call', async ($, e, next) => {
    const startedAt = await $.clock.now()
    const call: Call = { id: e.tool_use_id, tool: String(e.tool), target: targetOf(e), status: 'running', startedAt }
    await addCall($, call)
    await update($, turn, t => (t.isRunning ? { ...t, calls: t.calls + 1 } : t))

    const ran = await next(e)

    const text = (ran as { text?: unknown }).text
    const isError = (ran as { isError?: boolean }).isError === true
    const status: Call['status'] =
      ran.deny !== undefined || (isError && typeof text === 'string' && DENIED.test(text)) ? 'denied' : isError ? 'failed' : 'done'
    await endCall($, call.id, status, await $.clock.now())

    if (status === 'denied') {
      await pushLog($, 'alert', `ICE BREACH // ${toolLabel(call.tool)} ${clip(call.target, 60)}`, await level($))
    }
    if (call.tool === 'Agent' || call.tool === 'Task') await noteFinished($)
    await refreshUsage($, await level($))
    return ran
  }).catch(($, e, next) => next(e))

  // ── commands ─────────────────────────────────────────────────────────────

  on('command.run', { command: 'netwatch' }, async ($, e) => {
    const want = e.args.trim().toLowerCase()
    const pick = TABS.find(t => t.id === want || t.hotkey === want)
    if (pick) await update($, tab, () => pick.id)
    const { isPlaced } = await openNetwatch($)
    return { text: isPlaced ? 'NETWATCH // LINK OPEN' : 'NETWATCH // NO ROOM ON THIS SURFACE' }
  })

  on('command.run', { command: 'cyber' }, async ($, e) => {
    const [what, value] = e.args.trim().toLowerCase().split(/\s+/)
    if (what === 'motion' && MOTIONS.includes(value as Motion)) {
      const m = value as Motion
      await update($, motion, () => m)
      await $.store.set('cyber.motion', m)
      if (m === 'off') stopAll()
      else if ((await read($, turn)).isRunning) await startMarch($)
      return { text: `MOTION // ${m.toUpperCase()}` }
    }
    if (what === 'theme' && THEMES.includes(value as ThemeName)) {
      const t = value as ThemeName
      await update($, theme, () => t)
      await $.store.set('cyber.theme', t)
      return { text: `THEME // ${t.toUpperCase()}` }
    }
    const m = await read($, motion)
    const t = await read($, theme)
    return { text: `NETRUNNER v0.1.1 · MOTION ${m.toUpperCase()} · THEME ${t.toUpperCase()}\nusage: /cyber motion off|low|high · /cyber theme red|clouds` }
  })

  // ── HUD strip above the prompt ───────────────────────────────────────────

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    const [u, t, f, list, m, th] = await Promise.all([read($, usage), read($, turn), read($, fx), read($, agents), read($, motion), read($, theme)])
    const p = palette(th)
    const width = e.props.bodyColumns
    const daemons = list.filter(a => a.status === 'running' || a.status === 'waiting' || a.status === 'pending').length
    const data = { usage: u, turn: t, fx: f, daemons, motion: m, width, isWorking: e.props.isWorking }
    const BUTTON = '1: NETWATCH'.length

    const rows: Line[] = []
    if (e.props.isWorking && t.isRunning && e.props.maxRows >= 2) {
      rows.push(bandWorkRow({ ...data, width }, await $.clock.now(), p, allows(m, 'high')))
    }

    return (
      <Box flexDirection="column">
        <Box flexDirection="row">
          {drawLines(Text, [bandRow(data, p, BUTTON)])}
          <Text> </Text>
          <Button key="netwatch" hotkey="1" plain label="NETWATCH" onPress={() => openNetwatch($)} />
        </Box>
        {drawLines(Text, rows)}
      </Box>
    )
  })

  // ── spinner: in-world verb, chevron march, call count ────────────────────

  on('ui.render', { component: 'Spinner' }, async ($, e, next) => {
    const [f, t, m] = await Promise.all([read($, fx), read($, turn), read($, motion)])
    const lit = f.tick % 4
    const chevrons = allows(m, 'low') ? ['›', '›', '›', '›'].map((c, i) => (i === lit ? '»' : c)).join('') : '»»»»'
    const count = t.calls === 1 ? '1 CALL' : `${t.calls} CALLS`
    return next({ ...e, props: { ...e.props, word: verbFor(e.props.mode), suffix: ` ${chevrons} ${count}` } })
  })

  // ── tool rows: status bar, caps name, target ─────────────────────────────

  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    if (e.surface !== 'terminal' || e.props.isExpanded === true) return next(e)

    const { Text } = $.ui.resolve(e)
    const [list, th] = await Promise.all([read($, calls), read($, theme)])
    const p = palette(th)
    const known = list.find(c => c.id === e.props.tool_use_id)
    const out = typeof e.props.output === 'string' ? e.props.output : ''

    const status: Call['status'] = e.props.isRunning
      ? 'running'
      : known?.status === 'denied' || (e.props.isErrored && DENIED.test(out))
        ? 'denied'
        : e.props.isErrored || e.props.isInterrupted
          ? 'failed'
          : 'done'
    const color = statusColor(p, status)
    const chip = e.props.isInterrupted ? 'JACKED OUT' : status === 'denied' ? 'ICE BREACH' : status === 'running' ? 'RUN' : status === 'failed' ? 'FAULT' : 'DONE'
    const width = e.viewport?.columns ?? 80
    const label = toolLabel(e.props.tool)
    const right: Line = [{ t: ` ${chip} `, c: status === 'denied' ? p.ink : color, bg: status === 'denied' ? p.alert : undefined, b: true }]
    const room = Math.max(0, width - 2 - label.length - 2 - chip.length - 4)
    const target = targetOf(e.props.input)

    return <>{drawLines(Text, [spread([{ t: '▌ ', c: color }, { t: label, c: p.line, b: true }, { t: '  ' + clip(target, room), c: p.teal }], right, width - 1)])}</>
  })

  // The denied/error row under it: the reason, in red.alert.
  on('ui.render', { component: 'ToolResult' }, async ($, e, next) => {
    if (e.surface !== 'terminal' || !e.props.isErrored || e.props.isExpanded === true) return next(e)

    const { Text } = $.ui.resolve(e)
    const p = palette(await read($, theme))
    const raw = typeof e.props.output === 'string' ? e.props.output : JSON.stringify(e.props.output ?? '')
    const first = raw.split('\n').find(l => l.trim().length > 0) ?? 'no reason given'
    const width = e.viewport?.columns ?? 80
    return <>{drawLines(Text, [[{ t: '  ╲ ', c: p.alert }, { t: clip(first.trim(), Math.max(10, width - 6)), c: p.alert }]])}</>
  })

  // ── turn footer ──────────────────────────────────────────────────────────

  on('ui.render', { component: 'TurnDuration' }, async ($, e, next) => {
    if (e.surface !== 'terminal' || e.props.isExpanded === true || e.props.waitingFor !== undefined) return next(e)

    const { Text } = $.ui.resolve(e)
    const p = palette(await read($, theme))
    return <>{drawLines(Text, [[{ t: '▌ ', c: p.dim }, { t: e.props.word.toUpperCase(), c: p.teal }, { t: ' ' + fmtDur(e.props.durationMs), c: p.hot }, { t: ' »» TURN CLOSED', c: p.teal }]])}</>
  })

  // ── NetWatch pane ────────────────────────────────────────────────────────

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const [active, list, callList, lines, u, t, f, th, now] = await Promise.all([
      read($, tab),
      read($, agents),
      read($, calls),
      read($, log),
      read($, usage),
      read($, turn),
      read($, fx),
      read($, theme),
      $.clock.now(),
    ])
    const p = palette(th)
    const width = Math.max(20, e.props.bodyColumns)
    const room = Math.max(4, e.props.scroll.bodyRows - 4)

    let body: Line[] =
      active === 'agents'
        ? agentsBody(list, width, now, f, p)
        : active === 'tools'
          ? toolsBody(callList, width, room, now, p)
          : logBody(lines, width, room, t.sessionAt, f.typed, p)

    if (f.scan >= 0 && f.scan < body.length) {
      body = body.map((l, i) => (i === f.scan ? l.map(s => ({ ...s, inv: true })) : l))
    }
    body = glitch(body, f.glitch, p)

    const tabWidth = TABS.reduce((n, x) => n + x.label.length + 6, 0)
    // Microtext shows whole or not at all: a clipped serial reads as a glitch.
    const fullSerial = paneSerial(t, u)
    const shortSerial = fullSerial.split(' · ').slice(0, 2).join(' · ')
    const serialRoom = width - tabWidth - 1
    const serialText = fullSerial.length <= serialRoom ? fullSerial : shortSerial.length <= serialRoom ? shortSerial : ''

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" justifyContent="space-between">
          <Box flexDirection="row" gap={1}>
            {TABS.map(x => (
              <Button key={`tab-${x.id}`} hotkey={x.hotkey} plain onPress={() => update($, tab, () => x.id as Tab)}>
                <Text bold backgroundColor={x.id === active ? p.yellow : p.tab} color={x.id === active ? p.ink : p.hot}>
                  {` ${x.label} `}
                </Text>
              </Button>
            ))}
          </Box>
          <Text mono color={p.teal} wrap="truncate-end">
            {serialText}
          </Text>
        </Box>
        {drawLines(Text, [notchLine(width, p)])}
        {drawLines(Text, body)}
        {drawLines(Text, [legend(width, p)])}
      </Box>
    )
  })
}
