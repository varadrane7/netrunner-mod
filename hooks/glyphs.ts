// Frame recipes. Every glyph here is one cell wide, so padding math is
// plain string length: no emoji, no Nerd Font icons.

export const fit = (text: string, width: number): string => {
  if (width <= 0) return ''
  if (text.length <= width) return text + ' '.repeat(width - text.length)
  return width === 1 ? '…' : text.slice(0, width - 1) + '…'
}

export const clip = (text: string, width: number): string =>
  text.length <= width ? text : width <= 1 ? '…' : text.slice(0, width - 1) + '…'

// ┌─ LABEL ──────────╲   (top-right corner cut)
export const chamferTop = (label: string, width: number): string => {
  const head = `┌─ ${label} `
  const room = width - head.length - 1
  if (room < 1) return clip(head, width - 1) + '╲'
  return head + '─'.repeat(room) + '╲'
}

// │ text             │
export const chamferMid = (text: string, width: number): string =>
  '│ ' + fit(text, Math.max(0, width - 4)) + ' │'

// ╲──────────────────┘   (bottom-left corner cut)
export const chamferBottom = (width: number): string =>
  '╲' + '─'.repeat(Math.max(0, width - 2)) + '┘'

// ▀▀▀▀▄▀▀▀▀▀▀▄▄▀▀▀▀  a notched edge strip with a fixed rhythm
export const notch = (width: number): string => {
  let out = ''
  for (let i = 0; i < width; i++) out += i % 23 === 8 || i % 23 === 15 || i % 23 === 16 ? '▄' : '▀'
  return out
}

// Segmented meter: how many of `cells` are lit, and where the peak cap sits.
export const meter = (pct: number, cells: number, peak: number) => {
  const lit = Math.max(0, Math.min(cells, Math.round((pct / 100) * cells)))
  const peakAt = Math.max(0, Math.min(cells - 1, Math.round((peak / 100) * cells) - 1))
  return { lit, peakAt }
}

export const fmtTokens = (n: number): string =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : `${n}`

export const fmtDur = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  return m < 60 ? `${m}m ${s % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`
}

export const pad2 = (n: number): string => String(n).padStart(2, '0')

// Microtext serial built from real data: session id, rev, token count. While
// a turn runs, `drift` ticks the last digits like a data stream.
export const serial = (sid: string, rev: number, tokens: number, drift = 0): string => {
  const r = String((rev + drift) % 10000).padStart(4, '0')
  return `SID ${sid.slice(0, 6).toUpperCase()} · REV ${r} · TK ${fmtTokens(tokens)}`
}

// What a tool call works on, for the row's target column.
export const targetOf = (input: unknown): string => {
  if (input === null || typeof input !== 'object') return ''
  const o = input as Record<string, unknown>
  const pick = ['file_path', 'path', 'command', 'pattern', 'url', 'query', 'description', 'prompt', 'skill']
  for (const k of pick) {
    const v = o[k]
    if (typeof v === 'string' && v.length > 0) return v.replace(/\s+/g, ' ').trim()
  }
  return ''
}

// A short label for a tool name: `mcp__srv__do_thing` reads `DO_THING`.
export const toolLabel = (tool: string): string => {
  const parts = tool.split('__')
  return (parts[parts.length - 1] ?? tool).toUpperCase()
}

// In-world spinner verbs, real state first: the verb names the mode.
export const verbFor = (mode: string): string => {
  switch (mode) {
    case 'requesting':
      return 'UPLINKING'
    case 'thinking':
      return 'COMPILING'
    case 'responding':
      return 'TRANSMITTING'
    case 'tool-input':
      return 'ENCODING'
    case 'tool-use':
      return 'JACKING IN'
    default:
      return 'RUNNING'
  }
}

export const DENIED = /denied|rejected|not allowed|permission|blocked|refused/i
