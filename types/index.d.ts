export type Motion = 'off' | 'low' | 'high'
export type ThemeName = 'red' | 'clouds'
export type Tab = 'agents' | 'tools' | 'log'

export type CallStatus = 'running' | 'done' | 'failed' | 'denied'

export type Call = {
  id: string
  tool: string
  target: string
  status: CallStatus
  startedAt: number
  endedAt?: number
}

export type Usage = {
  model: string
  pct: number
  shown: number
  peak: number
  tokens: number
  window: number
  usd?: number
}

export type AgentRow = {
  id: string
  description: string
  type: string
  status: string
  firstSeen: number
  endedAt?: number
}

export type LogLine = { at: number; kind: 'info' | 'ok' | 'warn' | 'alert'; text: string }

export type Turn = { isRunning: boolean; startedAt: number; calls: number; count: number; sessionAt: number; sid: string }

export type Fx = { tick: number; glitch: number; scan: number; typed: number }

declare module 'claude-code' {
  interface PluginState {
    netrunner: {
      calls: Shaped<Call[]>
      agents: Shaped<AgentRow[]>
      log: Shaped<LogLine[]>
      usage: Shaped<Usage | null>
      turn: Shaped<Turn>
      fx: Shaped<Fx>
      tab: Tab
      motion: Motion
      theme: ThemeName
    }
  }
}
