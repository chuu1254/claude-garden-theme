// Garden theme: a sheet of warm paper behind the chat with four pencil-sketched dials and a garden that grows over
// the session, and a matching light color theme. The backdrop is drawn again only when a turn starts and when it
// ends: the app shows a redraw as a brief flash of the whole picture, so nothing is redrawn while a turn runs.

import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, ThemeSetArgs } from 'claude-code'

import type { Gauges, Stage, Tally, Watch } from '../types'
import { makeColors } from './make-colors.js'
import { sceneSvg } from './scene'
import { nightAt } from './scene/night'

const COMMAND = 'garden'

const GAUGES = { plugin: 'garden-theme', key: 'gauges' } as const
const ACTIVITY = { plugin: 'garden-theme', key: 'activity' } as const
const TALLY = { plugin: 'garden-theme', key: 'tally' } as const

const watch = atom({ plugin: 'garden-theme', key: 'activity' } as const, { phase: 'idle', startedAt: 0, toolCalls: 0 } as Watch)
const tally = atom({ plugin: 'garden-theme', key: 'tally' } as const, { turns: 0, lastTurnSeconds: 0 } as Tally)

const { theme, problems } = makeColors({
  label: 'Garden',
  only: 'light',
  roles: { accent: '#2f5d8c', danger: '#b3392f', success: '#4e7d3a', warning: '#a86f14', pro: '#6d4f94' },
  light: {
    gray: {
      anchors: {
        'surface-0': '#efe6d3',
        'surface-1': '#f4ecdc',
        'surface-2': '#faf5e9',
        'text-primary': '#2a241d',
        'text-secondary': '#544a3d',
        'text-muted': '#6a5f50',
      },
    },
  },
})

// The garden at night: lamp-lit paper under a blue-black sky. Shown from the middle of dusk to the middle of dawn.
const { theme: nightTheme, problems: nightProblems } = makeColors({
  label: 'Garden Night',
  only: 'dark',
  roles: { accent: '#7fa6d6', danger: '#e07a6c', success: '#8fbf72', warning: '#e0b35a', pro: '#b39ad8' },
  dark: {
    gray: {
      anchors: {
        'surface-0': '#171a24',
        'surface-1': '#1d2130',
        'surface-2': '#232838',
        'surface-3': '#272c3d',
        'text-primary': '#efe8da',
        'text-secondary': '#cdc5b6',
        'text-muted': '#a99f8e',
      },
    },
  },
})

const SCENE = 'garden'
const STAGE = { plugin: 'garden-theme', key: 'stage' } as const
const NO_FIGURES: Gauges = { contextPercent: null, limits: [], usd: null }
const NOTHING_BEFORE = { contextPercent: null, usd: null }
const EMPTY_STAGE: Stage = { at: 0, isWorking: false, lastTurnSeconds: 0, lastTurnTools: 0, turnSeconds: 0, seed: 0, turns: 0, figures: NO_FIGURES, previous: NOTHING_BEFORE }

// The scene's name goes under `id` as well as `scene`, as the theme-examples plugin sets its own.
// The window's kind is not named: the colors hold only a light half, which makes the window light by itself.
const DAY_LOOK = {
  colors: theme,
  backdrop: { scene: SCENE, id: SCENE, glass: { blur: 4, tint: '#f6f1e6', opacity: 0.6 } },
} as unknown as ThemeSetArgs
const NIGHT_LOOK = {
  colors: nightTheme,
  backdrop: { scene: SCENE, id: SCENE, glass: { blur: 4, tint: '#1a1f2e', opacity: 0.6 } },
} as unknown as ThemeSetArgs

/**
 * How the garden follows the time: `auto` turns day into night with the time in Seoul, `dark` keeps it at night all
 * the time. Chosen with `/garden dark` and `/garden auto`, and kept in `$.store` so every session starts with it.
 */
type Mode = 'auto' | 'dark'
const MODE_KEY = 'mode'
let mode: Mode = 'auto'

async function loadMode($: EngineInterface): Promise<void> {
  mode = (await $.store.get(MODE_KEY).catch(() => undefined)) === 'dark' ? 'dark' : 'auto'
}

/** How dark it is, 0 (day) to 1 (night): from the time in Seoul, or night all the time in the dark mode. */
const nightOf = (ms: number) => (mode === 'dark' ? 1 : nightAt(daySecondsOf(ms)))

/** The window turns dark once dusk is half over, and light again once dawn is half over. */
const isDarkAt = (ms: number) => nightOf(ms) >= 0.5

/** Which look the window shows now, so the minute timer sets the theme again only when that changes. */
let shownDark: boolean | undefined
/** Set by `/garden off`, so the timer does not turn the theme back on by itself. */
let isCleared = false
let isTicking = false

/**
 * What the backdrop draws from, kept here so the backdrop hook can answer at once. THE HOOK MUST NOT BE ASYNC:
 * the desktop app shows a backdrop answered a moment late as a still picture, with every animation stopped.
 */
let latest: Stage = EMPTY_STAGE
/** The picture last handed to the app, the snapshot it came from, and the moment it was drawn for (ms). */
let built: { from: Stage; at: number; source: string } | undefined

/**
 * The clock hands are set to the moment the picture is drawn for, then carried round by CSS from the moment the app
 * puts the picture up. A picture put up later than that (a window opened on the session, a switch back to it) would
 * run that much behind, so the backdrop hook draws for the time it is asked, worked out without waiting: the last
 * reading of the wall clock, carried on by the module's steady clock.
 */
let anchor = { epoch: 0, steady: 0 }

/** Reads the wall clock and keeps the reading as the anchor. Every hook reads the time through this. */
async function clockNow($: EngineInterface): Promise<number> {
  const epoch = await $.clock.now()
  anchor = { epoch, steady: performance.now() }
  return epoch
}

/** The time now (ms since the epoch), without waiting; before any reading, the snapshot's own time. */
function nowWithoutWaiting(): number {
  return anchor.epoch === 0 ? latest.at : anchor.epoch + (performance.now() - anchor.steady)
}

/**
 * A picture asked for this long after it was drawn is drawn again for the time now. Not while a turn runs: the
 * picture must not flash then, and the turn's end draws it again anyway.
 */
const STALE_MS = 10_000

function sceneOf(stage: Stage, at: number) {
  const daySeconds = daySecondsOf(at)
  const turnSeconds = stage.isWorking ? stage.turnSeconds + Math.max(0, at - stage.at) / 1000 : 0
  return { now: at / 1000, daySeconds, night: nightOf(at), lastTurnSeconds: stage.lastTurnSeconds, turnSeconds, phase: stage.isWorking ? 'engaged' : 'standby', total: stage.isWorking ? 0 : stage.lastTurnTools, seed: stage.seed, turns: stage.turns } as const
}

function backdropSource(): string {
  const now = Math.max(latest.at, nowWithoutWaiting())
  const isStale = built !== undefined && built.from === latest && !latest.isWorking && now - built.at > STALE_MS

  if (built?.from !== latest || isStale) {
    built = { from: latest, at: now, source: sceneSvg(sceneOf(latest, now), latest.figures, latest.previous) }
  }

  return built.source
}

async function show($: EngineInterface): Promise<string> {
  const isDark = isDarkAt(await clockNow($))
  const unpainted = (isDark ? nightProblems : problems).find(problem => problem.startsWith("Desktop won't paint"))

  if (unpainted !== undefined) {
    return unpainted
  }

  const set = await $.theme.set(isDark ? NIGHT_LOOK : DAY_LOOK)
  shownDark = isDark

  const name = mode === 'dark' ? 'The garden theme is on (always dark).' : isDark ? 'The garden theme is on (night).' : 'The garden theme is on (day).'
  return set.isDrawn ? name : `The garden theme is set, but this window does not draw it: ${set.reason}`
}

/** When the minute timer last ran (ms since the epoch), to tell when the computer slept through some of its ticks. */
let lastTick = 0

/**
 * Once a minute: when dusk or dawn has moved on a step, draw the garden again, and when the window should turn
 * dark or light, set the theme again. Most minutes nothing changes, so nothing is redrawn.
 *
 * The clock hands are set again too, by drawing the picture again, when they may have fallen out with the time:
 * after the computer slept or its clock was set (the wall clock moved on more or less than the steady clock, or
 * ticks were missed), and once an hour between turns, for anything else that held the picture back.
 */
async function tick($: EngineInterface): Promise<void> {
  const before = anchor
  const now = await clockNow($)
  const isWorking = (await read($, watch)).phase === 'working'

  const hasJumped = before.epoch !== 0 && Math.abs(now - before.epoch - (anchor.steady - before.steady)) > 5_000
  const hasMissedTicks = lastTick !== 0 && now - lastTick > 90_000
  const isNewHour = !isWorking && Math.floor(daySecondsOf(now) / 3600) !== Math.floor(daySecondsOf(latest.at) / 3600)
  lastTick = now

  if (hasJumped || hasMissedTicks || isNewHour || nightOf(now) !== nightOf(latest.at)) {
    await redraw($, isWorking)
  }

  if (!isCleared && isDarkAt(now) !== shownDark) {
    await show($)
  }
}

/** Asks for the backdrop to be drawn again, from the figures as they are now. */
async function redraw($: EngineInterface, isWorking: boolean, lastTurn?: { seconds: number; tools: number }): Promise<void> {
  const { value: was } = await $.state.get(STAGE)
  const { value: figures = NO_FIGURES } = await $.state.get(GAUGES)
  const { value: activity } = await $.state.get(ACTIVITY)
  const { value: counts } = await $.state.get(TALLY)
  const now = await clockNow($)

  // The backdrop draws from this snapshot alone. It is also kept in the session's state, so the last turn's
  // figures survive a reload of the mod.
  latest = {
    at: now,
    isWorking,
    lastTurnSeconds: lastTurn?.seconds ?? was?.lastTurnSeconds ?? 0,
    lastTurnTools: lastTurn?.tools ?? was?.lastTurnTools ?? 0,
    turnSeconds: isWorking && activity ? Math.max(0, (now - activity.startedAt) / 1000) : 0,
    seed: was?.seed || Math.floor(now % 100_000) + 1,
    turns: counts?.turns ?? 0,
    figures,
    previous: { contextPercent: was?.figures?.contextPercent ?? null, usd: was?.figures?.usd ?? null },
  }
  await $.state.set(STAGE, latest)
  $.ui.invalidate('ui.render')
}

/** Korea Standard Time is UTC+9 all year (no daylight saving), so the clock is fixed to Seoul time. */
const SEOUL_OFFSET_SECONDS = 9 * 3600

/** Seconds since midnight in Seoul, for the backdrop's clock hands. */
function daySecondsOf(ms: number): number {
  const seconds = Math.floor(ms / 1000) + SEOUL_OFFSET_SECONDS

  return ((seconds % 86400) + 86400) % 86400
}

async function readGauges($: EngineInterface): Promise<void> {
  const usage = await $.session.usage()

  await $.state.set(GAUGES, {
    contextPercent: usage.context.percent ?? null,
    limits: usage.rateLimits.map(limit => ({ kind: limit.kind, percentUsed: Math.round(limit.percentUsed) })),
    usd: usage.cost?.usd ?? null,
  })
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)

    await $.command.register({
      name: COMMAND,
      description: 'Garden theme: alone it turns the theme on; "dark" keeps it at night, "auto" follows the time in Seoul, "off" clears it.',
    })
    await loadMode($)
    await readGauges($)
    // After a reload in the middle of a turn, the picture carries on as a working one.
    await redraw($, (await $.state.get(ACTIVITY)).value?.phase === 'working')

    // Not drawn yet is normal here: the window attaches later, and `session.attach` sets the theme again.
    await show($)

    // A hot reload stops the old timer, and the new copy of this module starts its own.
    if (!isTicking) {
      isTicking = true
      $.clock.every(60_000, () => {
        tick($).catch(() => undefined)
      })
    }

    return result
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      const now = await clockNow($)

      await update($, watch, () => ({ phase: 'working', startedAt: now, toolCalls: 0 }))
      await readGauges($)
      await redraw($, true)
    }

    return next(e)
  })

  // A fault in the theme must never get in the way of a tool call: if the count fails, the call goes on.
  on('tool.call', async ($, e, next) => {
    await update($, watch, was => ({ ...was, toolCalls: was.toolCalls + 1 }))

    return next(e)
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) {
      const now = await clockNow($)
      const was = await read($, watch)

      await update($, watch, () => ({ phase: 'idle', startedAt: 0, toolCalls: was.toolCalls }))
      await update($, tally, old => ({ turns: old.turns + 1, lastTurnSeconds: Math.round((now - was.startedAt) / 1000) }))
      await readGauges($)
      await redraw($, false, { seconds: Math.round((now - was.startedAt) / 1000), tools: was.toolCalls })
    }

    return next(e)
  })

  // A new session starts before its window attaches, and the theme set then is not drawn. Set it again on attach,
  // and draw the picture again first, so the window that attaches starts its clock at the time it is now.
  on('session.attach', { surface: 'desktop' }, async ($, e, next) => {
    const result = await next(e)
    if (!isCleared) {
      await redraw($, (await read($, watch)).phase === 'working').catch(() => undefined)
      await show($).catch(() => undefined)
    }
    return result
  })

  on('command.run', { command: COMMAND }, async ($, e) => {
    const word = e.args.trim().toLowerCase()

    if (word === 'off') {
      isCleared = true
      await $.theme.clear()

      return { text: 'The garden theme is off for this session. /garden turns it on again.' }
    }

    if (word !== '' && word !== 'dark' && word !== 'auto') {
      return { text: 'Use /garden to turn the theme on, /garden dark to keep it at night, /garden auto to follow the time in Seoul, or /garden off.' }
    }

    isCleared = false

    if (word === 'dark' || word === 'auto') {
      mode = word
      await $.store.set(MODE_KEY, mode)
      await redraw($, (await read($, watch)).phase === 'working')
      const shown = await show($)
      const kept = mode === 'dark' ? 'It stays dark in every session now; /garden auto follows the time in Seoul again.' : 'It follows the time in Seoul again, in every session.'

      return { text: `${shown} ${kept}` }
    }

    return { text: await show($) }
  }).catch(() => ({ text: 'The garden theme hit an error. Run /garden again.' }))

  // Not async, on purpose: see `latest`. It answers at once from the snapshot `redraw` keeps.
  on('ui.render', { component: 'Backdrop' }, ($, e, next) => {
    if (e.props.scene !== SCENE || e.surface !== 'desktop') {
      return next(e)
    }

    const { Svg } = $.ui.resolve(e)

    return <Svg isInteractive alt="A sheet of warm paper with four pencil-sketched dials at the top right, a paper plane crossing the top, a tree at the right edge and a pencil garden in each bottom corner" source={backdropSource()} />
  })
}
