import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

// 2026-11-30 02:00:00 in Seoul.
const T0 = Date.UTC(2026, 10, 29, 17, 0, 0)

const BACKDROP = {
  plugin: 'garden-theme',
  component: 'Backdrop',
  requestId: 'garden',
  surface: 'desktop',
  props: { scene: 'garden', plugin: 'garden-theme', glass: { blur: 4, tint: '#f6f1e6', opacity: 0.6 } },
} as const

/** The clock dial's hands, by how long each takes to go round: 43200 s hour, 3600 s minute, 60 s second. */
function hands(source: string): Record<string, number> {
  const found: Record<string, number> = {}
  for (const match of source.matchAll(/rotate\(([\d.]+) 70 70\)"><path class="hand" style="animation-duration:(\d+)s"/g)) {
    found[match[2] ?? ''] = Number(match[1])
  }
  return found
}

function engine(on: On) {
  on('command.register', () => ({ value: { command: 'garden' } }))
  on('session.usage', () => ({ value: { startedAt: T0, context: { window: 200_000, percent: 10 }, rateLimits: [], cost: { usd: 0.5 } } }))
  on('theme.set', () => ({ value: { isDrawn: true, requestId: 'garden' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
}

async function drawnHands($: any): Promise<Record<string, number>> {
  const ui = await $.ui.mount(BACKDROP)
  const svg = await ui.find({ type: 'Svg' })
  await ui.unmount()
  return hands(String(svg?.props.source ?? ''))
}

test('the clock shows Seoul time when the picture is drawn', async ($, on) => {
  engine(on)
  mock.clock(on, { now: T0 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  // 02:00:00
  expect(await drawnHands($)).toEqual({ '43200': 60, '3600': 0, '60': 0 })
})

test('a picture put up five minutes later starts at the time now, not at the last turn', async ($, on) => {
  engine(on)
  const clock = mock.clock(on, { now: T0 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.set(T0 + 5 * 60_000)

  // 02:05:00
  expect(await drawnHands($)).toEqual({ '43200': 62.5, '3600': 30, '60': 0 })
})
