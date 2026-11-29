// Day into night, by the time in Seoul: the paper and the garden dim under a blue veil at dusk, a warm glow rises
// from the bottom while the sun goes down (and again at dawn), and once it is dark a moon and stars come out above
// the garden. The dials stay lit like lamps, with only a soft veil over them.

import { HEIGHT, WIDTH, hashUnit, round } from './kit'

const VEIL = '#141a2e'
const GLOW = '#e39468'
const STARLIGHT = '#f6efd8'
const MOON = '#f4ecd0'

/**
 * How dark it is, 0 (day) to 1 (night), in steps of 0.1, from the seconds since midnight in Seoul.
 * Dusk runs from 17:00 to 19:00 and dawn from 5:30 to 7:30. The steps keep redraws rare: the picture is drawn
 * again only when the step changes.
 */
export function nightAt(daySeconds: number): number {
  const hours = daySeconds / 3600
  let share: number
  if (hours < 5.5 || hours >= 19) share = 1
  else if (hours < 7.5) share = 1 - (hours - 5.5) / 2
  else if (hours < 17) share = 0
  else share = (hours - 17) / 2
  const smooth = share * share * (3 - 2 * share)
  return Math.round(smooth * 10) / 10
}

export function nightStyle(): string {
  return `
.star{animation:twinkle 5s ease-in-out infinite alternate;animation-delay:var(--at)}
@keyframes twinkle{from{opacity:.35}to{opacity:1}}`
}

/** The veil over the paper, the tree and the garden, and the low glow of sunset and sunrise. Fills the window. */
export function nightVeil(night: number): string {
  if (night <= 0) return ''
  const glow = round(Math.sin(Math.PI * night) * 0.4)
  return (
    `<defs><linearGradient id="duskGlow" x1="0" y1="0" x2="0" y2="1"><stop offset=".3" stop-color="${GLOW}" stop-opacity="0"/><stop offset="1" stop-color="${GLOW}" stop-opacity="1"/></linearGradient></defs>` +
    `<rect width="100%" height="100%" fill="${VEIL}" fill-opacity="${round(night * 0.8)}"/>` +
    (glow > 0 ? `<rect width="100%" height="100%" fill="url(#duskGlow)" opacity="${glow}"/>` : '')
  )
}

/** Stars across the top of the sheet, clear of the tree, and a crescent moon in the open sky; they fade in once it is mostly dark. */
export function sky(night: number): string {
  const shown = round(Math.max(0, Math.min(1, (night - 0.4) / 0.6)))
  if (shown <= 0) return ''
  let stars = ''
  for (let star = 0; star < 46; star += 1) {
    const x = round(120 + hashUnit(star, 71) * 880)
    const y = round(30 + hashUnit(star, 72) * 360)
    const size = round(0.9 + hashUnit(star, 73) * 1.6)
    const pace = round(4 + hashUnit(star, 74) * 5)
    const glint = hashUnit(star, 75) < 0.2
    stars += glint
      ? `<path class="star" style="animation-duration:${pace}s" d="M${x} ${round(y - size * 2.6)}L${round(x + size * 0.6)} ${round(y - size * 0.6)}L${round(x + size * 2.6)} ${y}L${round(x + size * 0.6)} ${round(y + size * 0.6)}L${x} ${round(y + size * 2.6)}L${round(x - size * 0.6)} ${round(y + size * 0.6)}L${round(x - size * 2.6)} ${y}L${round(x - size * 0.6)} ${round(y - size * 0.6)}Z"/>`
      : `<circle class="star" style="animation-duration:${pace}s" cx="${x}" cy="${y}" r="${size}"/>`
  }
  const moon = `<g transform="translate(720 300)"><circle r="58" fill="${MOON}" fill-opacity=".08"/><circle r="44" fill="${MOON}" fill-opacity=".08"/>` +
    `<path d="M0 -32A32 32 0 1 0 0 32A24 32 0 1 1 0 -32Z" fill="${MOON}" stroke="#4a443c" stroke-opacity=".4" stroke-width="1"/></g>`
  return (
    `<svg viewBox="0 0 ${WIDTH} ${HEIGHT}" width="100%" height="100%" preserveAspectRatio="xMaxYMin slice">` +
    `<g opacity="${shown}"><g fill="${STARLIGHT}">${stars}</g>${moon}</g></svg>`
  )
}

/** A light veil over the dials, so at night they glow softly instead of glaring. */
export function dialVeil(night: number): string {
  if (night <= 0) return ''
  return `<rect width="100%" height="100%" fill="${VEIL}" fill-opacity="${round(night * 0.16)}"/>`
}
