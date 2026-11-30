import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

// 2026-11-30 12:00:00 in Seoul: broad day.
const NOON = Date.UTC(2026, 10, 30, 3, 0, 0)

const BACKDROP = {
  plugin: 'garden-theme',
  component: 'Backdrop',
  requestId: 'garden',
  surface: 'desktop',
  props: { scene: 'garden', plugin: 'garden-theme', glass: { blur: 4, tint: '#f6f1e6', opacity: 0.6 } },
} as const

/** A command typed at the prompt, in the main screen. */
const TYPED = { origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 100 } } as const

const NIGHT_TINT = '#1a1f2e'
const DAY_TINT = '#f6f1e6'

/** Stands for the engine, and keeps the glass tint of each look the theme was set to. */
function engine(on: On): string[] {
  const tints: string[] = []
  on('command.register', () => ({ value: { command: 'garden' } }))
  on('session.usage', () => ({ value: { startedAt: NOON, context: { window: 200_000, percent: 10 }, rateLimits: [], cost: { usd: 0.5 } } }))
  on('theme.set', (_, e: any) => {
    tints.push(String(e.backdrop?.glass?.tint))
    return { value: { isDrawn: true, requestId: 'garden' } }
  })
  on('theme.clear', () => ({ value: { isDrawn: false, reason: 'cleared' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  return tints
}

/** Whether the drawn picture has its night sky (stars and moon) out. */
async function hasNightSky($: any): Promise<boolean> {
  const ui = await $.ui.mount(BACKDROP)
  const svg = await ui.find({ type: 'Svg' })
  await ui.unmount()
  return String(svg?.props.source ?? '').includes('class="star"')
}

test('at noon the garden is in daylight by default', async ($, on) => {
  const tints = engine(on)
  mock.clock(on, { now: NOON })
  mock.store(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  expect(tints.at(-1)).toBe(DAY_TINT)
  expect(await hasNightSky($)).toBe(false)
})

test('/garden dark turns it to night at noon, and /garden auto back to day', async ($, on) => {
  const tints = engine(on)
  mock.clock(on, { now: NOON })
  mock.store(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const dark = await $.command.run({ command: 'garden', args: 'dark', ...TYPED })
  expect(String((dark as any).text)).toContain('always dark')
  expect(tints.at(-1)).toBe(NIGHT_TINT)
  expect(await hasNightSky($)).toBe(true)

  await $.command.run({ command: 'garden', args: 'auto', ...TYPED })
  expect(tints.at(-1)).toBe(DAY_TINT)
  expect(await hasNightSky($)).toBe(false)
})

test('a session started after /garden dark is dark from the start', async ($, on) => {
  const tints = engine(on)
  mock.clock(on, { now: NOON })
  mock.store(on, { mode: 'dark' })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  expect(tints.at(-1)).toBe(NIGHT_TINT)
  expect(await hasNightSky($)).toBe(true)
})

test('the dark mode stays dark through the day', async ($, on) => {
  const tints = engine(on)
  const clock = mock.clock(on, { now: NOON })
  mock.store(on, { mode: 'dark' })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(3 * 3600_000)

  expect(tints.every(tint => tint === NIGHT_TINT)).toBe(true)
  expect(await hasNightSky($)).toBe(true)
})
