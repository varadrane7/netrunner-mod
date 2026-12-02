// The spec's visual-bug test matrix, one test per row, each run at the
// three terminal widths it names: 80, 120 and 180 columns.
import type { AgentInfo, On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

const WIDTHS = [80, 120, 180] as const
const PALETTE = { cyan: '#30D8F0', green: '#18E478', alert: '#F00C3C' }

const agent = (id: string, description: string, type: string, status: AgentInfo['status'], taskStatus: AgentInfo['taskStatus']): AgentInfo => ({
  id,
  description,
  type,
  status,
  kind: 'local_agent',
  taskStatus,
  label: description,
  startTime: 1_000_000,
  cwd: '/',
  tokenCount: 0,
  tokenSamples: [],
  hasRow: true,
})

const AGENTS: AgentInfo[] = [
  agent('a1', 'Scan the auth module for token handling', 'Explore', 'running', 'running'),
  agent('a2', 'Write tests', 'general-purpose', 'completed', 'completed'),
  agent('a3', 'A very long description that has to be clipped inside the card frame', 'Plan', 'waiting', 'running'),
]

type Opts = { agents?: AgentInfo[]; deny?: string; opened?: unknown[] }

const engine = (on: On, { agents = [], deny, opened }: Opts = {}) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  mock.store(on)
  on('command.register', () => ({ value: { command: 'x' } }))
  on('ui.open', (_, e) => {
    opened?.push(e)
    return { value: { isPlaced: true } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', () => ({ sessionId: 'f00dcafe9' }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('tool.call', () => (deny !== undefined ? { deny } : { result: {} }))
  on('session.id', () => ({ value: 'f00dcafe9' }))
  on('session.model', () => ({ value: 'claude-opus-5-5[1m]' }))
  on('session.usage', () => ({
    value: { startedAt: 0, context: { tokens: 812_000, window: 1_000_000, percent: 81 }, rateLimits: [], cost: { usd: 12.34 } },
  }))
  on('agent.list', () => ({ value: agents }))
  return clock
}

const band = (cols: number, isWorking = false) => ({
  plugin: 'netrunner',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking, maxRows: 6, bodyColumns: cols - 5, scroll: { offset: 0, bodyRows: 6 }, view: {} },
}) as const

const pane = (cols: number) => ({
  plugin: 'netrunner',
  component: 'Pane',
  requestId: 'netwatch',
  // Docked from 110 columns, the pane takes about a third; inline it spans.
  props: {
    title: 'NETWATCH',
    isFocused: true,
    bodyColumns: cols >= 110 ? Math.floor(cols / 3) : cols - 4,
    placement: cols >= 110 ? 'dock' : 'inline',
    scroll: { offset: 0, bodyRows: 24 },
    view: {},
  },
}) as const

const START = { cwd: '/', surface: 'terminal', isInteractive: true } as const
const RUN = { origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 120 } } as const

test('HUD strip fits on one line, nothing wraps (idle and working)', async ($, on) => {
  engine(on)
  await $.session.start(START)
  await $.turn.start({ text: 'go', turnId: 't1' })

  for (const cols of WIDTHS) {
    for (const isWorking of [false, true]) {
      const ui = await $.ui.mount({ ...band(cols, isWorking), surface: 'terminal' })
      const meterRow = await ui.find({ type: 'Text', text: /CTX/ })
      const buttonCells = ' 1: NETWATCH'.length
      expect((meterRow?.text ?? '').length + buttonCells).toBeLessThanOrEqual(cols - 5)
      if (isWorking) {
        const work = await ui.find({ type: 'Text', text: /SID F00DCA/ })
        expect(work).toBeDefined()
        expect((work?.text ?? '').length).toBeLessThanOrEqual(cols - 5)
      }
      await ui.unmount()
    }
  }
})

test('frame corners line up: every card row is one width, nothing past the edge', async ($, on) => {
  engine(on, { agents: AGENTS })
  await $.session.start(START)
  await $.command.run({ command: 'netwatch', args: 'agents', ...RUN })

  for (const cols of WIDTHS) {
    const p = pane(cols)
    const ui = await $.ui.mount({ ...p, surface: 'terminal' })
    const all = (await ui.findAll({ type: 'Text', text: /[┌│╲]/ })).filter(r => r.props.mono === true).map(r => r.text).filter(t => /^[┌│╲]/.test(t))
    expect(all.length).toBe(AGENTS.length * 3)
    const widths = new Set(all.map(t => t.length))
    expect(widths.size).toBe(1)
    for (const t of all) {
      expect(t.length).toBeLessThanOrEqual(p.props.bodyColumns)
      expect(t).toMatch(/^(┌─ .*╲|│ .* │|╲─+┘)$/)
    }
    await ui.unmount()
  }
})

test('the pane serial is dropped, not clipped, when the dock is narrow', async ($, on) => {
  engine(on)
  await $.session.start(START)
  for (const cols of WIDTHS) {
    const ui = await $.ui.mount({ ...pane(cols), surface: 'terminal' })
    const serial = await ui.find({ type: 'Text', text: /^SID/ })
    if (serial) expect(serial.text).not.toContain('…')
    await ui.unmount()
  }
})

test('every pane row fits the body at each width, on every tab', async ($, on) => {
  engine(on, { agents: AGENTS })
  await $.session.start(START)
  await $.tool.call({ tool: 'Bash', command: 'echo ' + 'x'.repeat(300) })

  for (const cols of WIDTHS) {
    const p = pane(cols)
    for (const tab of ['agents', 'tools', 'log'] as const) {
      const ui = await $.ui.mount({ ...p, surface: 'terminal' })
      await ui.press({ key: `tab-${tab}` })
      const drawn = await ui.findAll({ type: 'Text' })
      for (const r of drawn.filter(d => d.props.mono === true)) {
        expect(r.text.length).toBeLessThanOrEqual(p.props.bodyColumns)
      }
      await ui.unmount()
    }
  }
})

test('/netwatch opens the pane with focus, and only on request', async ($, on) => {
  const opened: unknown[] = []
  engine(on, { opened })
  await $.session.start(START)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await $.turn.complete({ answer: '', durationMs: 1000, isAborted: false, turnId: 't1', reason: 'end_turn', category: null, explanation: null } as never)
  expect(opened).toHaveLength(0)

  for (const cols of WIDTHS) {
    const ran = await $.command.run({ command: 'netwatch', args: '', ...RUN, presentation: { isFullscreen: true, columns: cols } })
    expect(ran.text).toBe('NETWATCH // LINK OPEN')
  }
  expect(opened).toHaveLength(WIDTHS.length)
  expect(opened[0]).toMatchObject({ id: 'netwatch', focus: true, closeOnEscape: true })
})

test('hotkeys 1 2 3 switch tabs; the active tab is the one yellow', async ($, on) => {
  engine(on)
  await $.session.start(START)

  for (const cols of WIDTHS) {
    const ui = await $.ui.mount({ ...pane(cols), surface: 'terminal' })
    const buttons = await ui.findAll({ type: 'Button' })
    expect(buttons.map(b => b.props.hotkey)).toEqual(['1', '2', '3'])

    for (const [key, heading] of [['tab-tools', /TOOL LOG/], ['tab-log', /EVENT LOG/], ['tab-agents', /DAEMONS/]] as const) {
      await ui.press({ key })
      expect(await ui.find({ type: 'Text', text: heading })).toBeDefined()
      const yellow = (await ui.findAll({ type: 'Text' })).filter(t => t.props.backgroundColor === '#F0F000')
      expect(yellow).toHaveLength(1)
    }
    await ui.unmount()
  }
})

test('tool row colors match status: cyan running, green done, red.alert denied', async ($, on) => {
  engine(on)
  await $.session.start(START)
  const base = { tool_use_id: 't1', tool: 'Edit', input: { file_path: '/src/app.ts' }, isInterrupted: false }
  const cases = [
    { props: { ...base, isRunning: true, isErrored: false }, color: PALETTE.cyan, chip: 'RUN' },
    { props: { ...base, isRunning: false, isErrored: false, output: {} }, color: PALETTE.green, chip: 'DONE' },
    { props: { ...base, isRunning: false, isErrored: true, output: 'Permission to use Edit has been denied.' }, color: PALETTE.alert, chip: 'ICE BREACH' },
  ]

  for (const cols of WIDTHS) {
    for (const c of cases) {
      const ui = await $.ui.mount({ plugin: 'netrunner', surface: 'terminal', component: 'ToolUse', requestId: 't1', props: c.props, viewport: { columns: cols, rows: 40 } } as never)
      const bar = await ui.find({ type: 'Text', text: /^▌ $/ })
      expect(bar?.props.color).toBe(c.color)
      const row = await ui.find({ type: 'Text', text: /EDIT/ })
      expect(row?.text).toContain(c.chip)
      expect((row?.text ?? '').length).toBeLessThanOrEqual(cols)
      await ui.unmount()
    }
  }
})

test('a denied call shows ICE BREACH in the row and the log, and its reason under it', async ($, on) => {
  engine(on, { deny: 'User denied the Bash call' })
  await $.session.start(START)
  await $.tool.call({ tool: 'Bash', command: 'git push --force' })

  for (const cols of WIDTHS) {
    const ui = await $.ui.mount({ ...pane(cols), surface: 'terminal' })
    await ui.press({ key: 'tab-log' })
    expect((await ui.find({ type: 'Text', text: /ICE BREACH \/\/ BASH/ }))?.text).toContain('git push')
    await ui.unmount()

    const result = await $.ui.mount({
      plugin: 'netrunner',
      surface: 'terminal',
      component: 'ToolResult',
      requestId: 't9',
      props: { tool_use_id: 't9', tool: 'Bash', output: 'User denied the Bash call', isErrored: true },
    })
    expect((await result.find({ type: 'Text', text: /denied/ }))?.text).toContain('╲ User denied the Bash call')
    await result.unmount()
  }
})

test('no animation timer runs while idle', async ($, on) => {
  const clock = engine(on)
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{(e.props as { suffix: string }).suffix}</Text>
  })
  await $.session.start(START)
  await $.turn.start({ text: 'go', turnId: 't1' })
  await clock.advance(1000)
  await $.turn.complete({ answer: '', durationMs: 1000, isAborted: false, turnId: 't1', reason: 'end_turn', category: null, explanation: null } as never)

  const ui = await $.ui.mount({ plugin: 'netrunner', surface: 'terminal', component: 'Spinner', requestId: 'main', props: { word: 'x', message: null, suffix: '…', mode: 'thinking' } })
  const before = (await ui.find({ type: 'Text' }))?.text
  await clock.advance(10_000)
  expect((await ui.find({ type: 'Text' }))?.text).toBe(before)
  await ui.unmount()
})

test('motion off means zero animation frames', async ($, on) => {
  const clock = engine(on)
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{(e.props as { suffix: string }).suffix}</Text>
  })
  await $.session.start(START)
  await $.command.run({ command: 'cyber', args: 'motion off', ...RUN })
  await $.turn.start({ text: 'go', turnId: 't1' })

  const ui = await $.ui.mount({ plugin: 'netrunner', surface: 'terminal', component: 'Spinner', requestId: 'main', props: { word: 'x', message: null, suffix: '…', mode: 'thinking' } })
  const first = (await ui.find({ type: 'Text' }))?.text
  expect(first).toContain('»»»»')
  await clock.advance(2000)
  expect((await ui.find({ type: 'Text' }))?.text).toBe(first)
  await ui.unmount()

  // And the chevrons do march at low.
  await $.command.run({ command: 'cyber', args: 'motion low', ...RUN })
  const live = await $.ui.mount({ plugin: 'netrunner', surface: 'terminal', component: 'Spinner', requestId: 'main', props: { word: 'x', message: null, suffix: '…', mode: 'thinking' } })
  const a = (await live.find({ type: 'Text' }))?.text
  await clock.advance(170)
  expect((await live.find({ type: 'Text' }))?.text).not.toBe(a)
  await live.unmount()
})

test('after /clear the HUD and pane redraw, settings and tab kept', async ($, on) => {
  engine(on)
  await $.session.start(START)
  await $.command.run({ command: 'cyber', args: 'theme clouds', ...RUN })
  await $.command.run({ command: 'netwatch', args: 'log', ...RUN })
  await $.tool.call({ tool: 'Read', file_path: '/a' })
  await $.session.end({ reason: 'clear' } as never)

  for (const cols of WIDTHS) {
    const hud = await $.ui.mount({ ...band(cols), surface: 'terminal' })
    expect(await hud.find({ type: 'Text', text: /CTX/ })).toBeDefined()
    await hud.unmount()

    const ui = await $.ui.mount({ ...pane(cols), surface: 'terminal' })
    await ui.press({ key: 'tab-log' })
    expect((await ui.find({ type: 'Text', text: /MEMORY WIPED/ }))).toBeDefined()
    // The clouds palette's line color survived the clear.
    const heading = await ui.find({ type: 'Text', text: /^EVENT LOG $/ })
    expect(heading?.props.color).toBe('#C83CF0')
    await ui.press({ key: 'tab-tools' })
    expect(await ui.find({ type: 'Text', text: /NO TRAFFIC/ })).toBeDefined()
    await ui.unmount()
  }
})

