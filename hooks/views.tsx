import type { ElementConstructor, TextProps } from 'claude-code'

import type { AgentRow, Call, Fx, LogLine, Tab, Turn, Usage } from '../types'

import {
  chamferBottom,
  chamferMid,
  chamferTop,
  clip,
  fit,
  fmtDur,
  fmtTokens,
  meter,
  notch,
  pad2,
  serial,
  toolLabel,
} from './glyphs'
import type { Palette } from './theme'
import { statusColor } from './theme'

// A drawn row is a list of styled runs. Building rows as data first keeps
// the width math in one place and lets glitch-in and scan sweep act on rows.
export type Seg = { t: string; c?: string; bg?: string; b?: boolean; inv?: boolean }
export type Line = Seg[]

export const lineWidth = (line: Line) => line.reduce((n, s) => n + s.t.length, 0)

// Pads a row with spaces so a right-hand run sits flush at `width`.
export const spread = (left: Line, right: Line, width: number): Line => {
  const gap = width - lineWidth(left) - lineWidth(right)
  return gap >= 1 ? [...left, { t: ' '.repeat(gap) }, ...right] : left
}

// Glitch-in: rows slide sideways with a red/cyan split, then snap square.
export const glitch = (lines: Line[], frame: number, p: Palette): Line[] => {
  if (frame <= 0) return lines
  const shift = frame >= 2 ? 2 : 1
  return lines.map((line, i) => {
    if (i % 2 === 0) return line.map(s => ({ ...s, c: p.alert }))
    return [{ t: ' '.repeat(shift) }, ...line.map(s => ({ ...s, c: p.cyan }))]
  })
}

const segProps = (s: Seg): TextProps => {
  const props: { -readonly [K in keyof TextProps]: TextProps[K] } = {}
  if (s.c !== undefined) props.color = s.c
  if (s.bg !== undefined) props.backgroundColor = s.bg
  if (s.b === true) props.bold = true
  if (s.inv === true) props.inverse = true
  return props
}

type TextEl = ElementConstructor<TextProps>

// One Text per row, one nested Text per run; `mono` lines frames up on the
// desktop and the terminal ignores it.
export const drawLines = (T: TextEl, lines: Line[]) => {
  return lines.map(line => (
    <T mono wrap="truncate-end">
      {line.map(s => (
        <T {...segProps(s)}>{s.t}</T>
      ))}
    </T>
  ))
}

// ── HUD strip ──────────────────────────────────────────────────────────────

export type BandData = {
  usage: Usage | null
  turn: Turn
  fx: Fx
  daemons: number
  motion: string
  width: number
  isWorking: boolean
}

const shortModel = (model: string) =>
  model.replace(/^claude-/, '').replace(/\[.*\]$/, '').toUpperCase()

// Row one: hero tab, model, context meter, cost, daemon count. Pieces drop
// from the right of the priority list until the meter has room.
export const bandRow = (d: BandData, p: Palette, buttonWidth: number): Line => {
  const pct = d.usage?.shown ?? 0
  const hero: Line = [{ t: d.width >= 90 ? ' NETRUNNER ' : ' NR ', c: p.ink, bg: p.yellow, b: true }]
  const model: Line = d.usage ? [{ t: ' MDL ', c: p.teal }, { t: shortModel(d.usage.model), c: p.line }] : []
  const cost: Line = d.usage?.usd !== undefined ? [{ t: ' $', c: p.teal }, { t: d.usage.usd.toFixed(2), c: p.orange }] : []
  const dmn: Line = [{ t: ' DMN ', c: p.teal }, { t: pad2(d.daemons), c: d.daemons > 0 ? p.cyan : p.line }]
  const mode: Line = [{ t: ` ${d.motion.toUpperCase()}`, c: p.teal }]
  const readout: Line = [{ t: ` ${String(pct).padStart(3)} %`, c: p.hot, b: true }]
  const label: Line = [{ t: ' CTX ', c: p.teal }]

  const optional = [model, cost, dmn, mode]
  const fixed = () => lineWidth(hero) + lineWidth(label) + lineWidth(readout) + buttonWidth + 1
  const chosen = [...optional]
  const room = () => d.width - fixed() - chosen.reduce((n, l) => n + lineWidth(l), 0)
  while (room() < 8 && chosen.length > 0) chosen.pop()

  const cells = Math.max(4, Math.min(32, room()))
  const { lit, peakAt } = meter(pct, cells, d.usage?.peak ?? 0)
  const bar: Line = []
  for (let i = 0; i < cells; i++) {
    if (i === peakAt && (d.usage?.peak ?? 0) > pct) bar.push({ t: '▕', c: p.hot })
    else bar.push(i < lit ? { t: '▌', c: i === lit - 1 ? p.hot : p.cyan } : { t: '❘', c: p.dim })
  }

  const head = [...hero, ...(chosen.includes(model) ? model : []), ...label, ...bar, ...readout]
  const tail = chosen.filter(l => l !== model).flat()
  return [...head, ...tail]
}

// Row two, only while a turn runs: the microtext serial (ticking with the
// data stream) and the turn's live counters.
export const bandWorkRow = (d: BandData, now: number, p: Palette, drift: boolean): Line => {
  const left: Line = [
    { t: '▀▀ ', c: p.dim },
    { t: serial(d.turn.sid, d.turn.count, d.usage?.tokens ?? 0, drift ? d.fx.tick : 0), c: p.teal },
  ]
  const right: Line = [
    { t: `TURN ${pad2(d.turn.count)} · `, c: p.teal },
    { t: fmtDur(now - d.turn.startedAt), c: p.hot },
    { t: ` · ${d.turn.calls} CALLS`, c: p.teal },
  ]
  return spread(left, right, d.width)
}

// ── NetWatch pane ──────────────────────────────────────────────────────────

const AGENT_TITLE: Record<string, string> = {
  pending: 'BOOTING',
  running: 'RUNNING',
  waiting: 'AWAITING YOU',
  idle: 'IDLE',
  completed: 'DONE',
  failed: 'FLATLINED',
  killed: 'TERMINATED',
}

const bigNumeral = (n: number, p: Palette): Line => [{ t: ` ${pad2(n)} `, c: p.ink, bg: p.hot, b: true }]

export const agentsBody = (list: AgentRow[], width: number, now: number, fx: Fx, p: Palette): Line[] => {
  const live = list.filter(a => a.status === 'running' || a.status === 'waiting' || a.status === 'pending').length
  const header = spread([{ t: 'DAEMONS ', c: p.line, b: true }, ...bigNumeral(list.length, p)], [{ t: `${live} LIVE`, c: p.teal }], width)
  if (list.length === 0) return [header, [], [{ t: '  NO DAEMONS ONLINE', c: p.teal }]]

  const cardWidth = Math.max(20, Math.min(width, 64))
  const pulse = Math.floor(fx.tick / 3) % 2 === 0
  const out: Line[] = [header]
  list.forEach((a, i) => {
    let color = statusColor(p, a.status)
    if (a.status === 'waiting') color = pulse ? p.orange : p.dim
    const elapsed = fmtDur((a.endedAt ?? now) - a.firstSeen)
    const title = `DAEMON ${pad2(i + 1)} // ${AGENT_TITLE[a.status] ?? a.status.toUpperCase()}`
    out.push([{ t: chamferTop(title, cardWidth), c: color }])
    out.push([{ t: chamferMid(`${a.description} · ${a.type} · ${elapsed}`, cardWidth), c: p.line }])
    out.push([{ t: chamferBottom(cardWidth), c: color }])
  })
  return out
}

const STATUS_CHIP: Record<Call['status'], string> = {
  running: 'RUN',
  done: 'DONE',
  failed: 'FAULT',
  denied: 'ICE BREACH',
}

export const toolsBody = (list: Call[], width: number, rows: number, now: number, p: Palette): Line[] => {
  const header = spread([{ t: 'TOOL LOG ', c: p.line, b: true }, ...bigNumeral(list.length, p)], [{ t: 'LATEST LAST', c: p.teal }], width)
  if (list.length === 0) return [header, [], [{ t: '  NO TRAFFIC ON THE NET', c: p.teal }]]

  const out: Line[] = [header]
  for (const c of list.slice(-Math.max(1, rows - 1))) {
    const color = statusColor(p, c.status)
    const chip = STATUS_CHIP[c.status]
    const dur = fmtDur((c.endedAt ?? now) - c.startedAt)
    const right: Line = [{ t: ` ${chip} `, c: c.status === 'denied' ? p.ink : color, bg: c.status === 'denied' ? p.alert : undefined, b: true }, { t: ` ${dur.padStart(6)}`, c: p.teal }]
    const label = fit(toolLabel(c.tool), 12)
    const room = Math.max(0, width - 2 - label.length - 1 - lineWidth(right) - 1)
    out.push(spread([{ t: '▌ ', c: color }, { t: label, c: p.line, b: true }, { t: ' ' + clip(c.target, room), c: p.teal }], right, width))
  }
  return out
}

const LOG_COLOR = (p: Palette, kind: LogLine['kind']) =>
  kind === 'ok' ? p.green : kind === 'warn' ? p.orange : kind === 'alert' ? p.alert : p.cyan

export const logBody = (lines: LogLine[], width: number, rows: number, sessionAt: number, typed: number, p: Palette): Line[] => {
  const header = spread([{ t: 'EVENT LOG ', c: p.line, b: true }, ...bigNumeral(lines.length, p)], [{ t: 'T+ SINCE UPLINK', c: p.teal }], width)
  if (lines.length === 0) return [header, [], [{ t: '  SILENCE ON THE WIRE', c: p.teal }]]

  const shown = lines.slice(-Math.max(1, rows - 1))
  return [
    header,
    ...shown.map((l, i) => {
      const stamp = `T+${fmtDur(l.at - sessionAt).padStart(7)} `
      const isNewest = i === shown.length - 1
      const text = isNewest && typed < l.text.length ? l.text.slice(0, typed) + '█' : l.text
      return [{ t: stamp, c: p.teal }, { t: clip(text, Math.max(0, width - stamp.length)), c: LOG_COLOR(p, l.kind) }]
    }),
  ]
}

export const TABS: { id: Tab; label: string; hotkey: string }[] = [
  { id: 'agents', label: 'AGENTS', hotkey: '1' },
  { id: 'tools', label: 'TOOLS', hotkey: '2' },
  { id: 'log', label: 'LOG', hotkey: '3' },
]

export const legend = (width: number, p: Palette): Line => {
  const text = '1 AGENTS  2 TOOLS  3 LOG  esc CLOSE'
  return width > text.length ? spread([], [{ t: text, c: p.teal }], width) : [{ t: clip(text, width), c: p.teal }]
}

export const paneSerial = (turn: Turn, usage: Usage | null) =>
  serial(turn.sid, turn.count, usage?.tokens ?? 0) + (usage ? ` · CTX ${fmtTokens(usage.window)}` : '')

export const notchLine = (width: number, p: Palette): Line => [{ t: notch(width), c: p.dim }]
