import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

const BAND = {
  plugin: 'netrunner',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 6,
    bodyColumns: 75,
    scroll: { offset: 0, bodyRows: 6 },
    view: {},
  },
} as const

const PANE = {
  plugin: 'netrunner',
  component: 'Pane',
  requestId: 'netwatch',
  props: {
    title: 'NETWATCH',
    isFocused: true,
    bodyColumns: 80,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

// Each hook here stands for the engine beneath the plugin.
const engine = (on: On) => {
  mock.clock(on)
  mock.store(on)
  on('command.register', () => ({ value: { command: 'netwatch' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'abc123def' }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { tokens: 78_000, window: 100_000, percent: 78 }, rateLimits: [], cost: { usd: 0.42 } } }))
  on('agent.list', () => ({ value: [] }))
}

test('the HUD strip fits one row at every width, on terminal and desktop', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  for (const surface of ['terminal', 'desktop'] as const) {
    for (const bodyColumns of [75, 115, 175]) {
      const ui = await $.ui.mount({ ...BAND, surface, props: { ...BAND.props, bodyColumns } })
      const row = await ui.find({ type: 'Text', text: /CTX/ })
      expect(row).toBeDefined()
      expect((row?.text ?? '').length).toBeLessThanOrEqual(bodyColumns - '1: NETWATCH'.length)
      expect(row?.text).toContain('78 %')
      await ui.unmount()
    }
  }
})

test('a denied tool call reads ICE BREACH in the TOOLS tab', async ($, on) => {
  engine(on)
  on('tool.call', () => ({ deny: 'denied by policy' }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: 'rm -rf build' })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'tab-tools' })
    const row = await ui.find({ type: 'Text', text: /BASH/ })
    expect(row?.text).toContain('ICE BREACH')
    expect(row?.text).toContain('rm -rf build')
    await ui.unmount()
  }
})

test('the pane starts on AGENTS with no daemons and a key legend', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /NO DAEMONS ONLINE/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /esc CLOSE/ })).toBeDefined()
  await ui.unmount()
})

test('the spinner says an in-world verb with a chevron run and call count', async ($, on) => {
  engine(on)
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    const p = e.props as { word: string; suffix: string }
    return <Text>{p.word + p.suffix}</Text>
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount({
    plugin: 'netrunner',
    surface: 'terminal',
    component: 'Spinner',
    requestId: 'main',
    props: { word: 'Sauteing', message: null, suffix: '…', mode: 'tool-use' },
  })
  const row = await ui.find({ type: 'Text' })
  expect(row?.text).toMatch(/^JACKING IN [›»]{4} 0 CALLS$/)
  await ui.unmount()
})

test('a running and a denied tool row carry their status chip', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const base = { tool_use_id: 't1', tool: 'Read', input: { file_path: '/etc/hosts' }, isErrored: false, isInterrupted: false }

  const running = await $.ui.mount({ plugin: 'netrunner', surface: 'terminal', component: 'ToolUse', requestId: 't1', props: { ...base, isRunning: true } })
  expect((await running.find({ type: 'Text', text: /READ/ }))?.text).toMatch(/READ\s+\/etc\/hosts\s+RUN/)
  await running.unmount()

  const denied = await $.ui.mount({
    plugin: 'netrunner',
    surface: 'terminal',
    component: 'ToolUse',
    requestId: 't1',
    props: { ...base, isRunning: false, isErrored: true, output: 'The user rejected this tool use' },
  })
  expect((await denied.find({ type: 'Text', text: /READ/ }))?.text).toContain('ICE BREACH')
  await denied.unmount()
})

test('/cyber motion off answers and the status line reads it back', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ran = await $.command.run({ command: 'cyber', args: 'motion off', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 120 } })
  expect(ran.text).toBe('MOTION // OFF')
  const status = await $.command.run({ command: 'cyber', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 120 } })
  expect(status.text).toContain('MOTION OFF')
})
