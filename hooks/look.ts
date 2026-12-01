import type { ThemeSetArgs } from 'claude-code'

import type { Theme } from '../types'
import { makeColors } from './make-colors.js'
import { SCENE_IDS } from './render.js'

const rgb = (c: string) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16))
const mix = (a: string, b: string, k: number) =>
  '#' + rgb(a).map((x, i) => Math.round(x + (rgb(b)[i]! - x) * k).toString(16).padStart(2, '0')).join('')

export const isLight = (bg: string) => {
  const [r, g, b] = rgb(bg) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 127
}

// the scene drawn behind a theme: its live wallpaper, or the colour theme's own motif
export const sceneOf = (t: Theme) => t.wallpaper ?? (SCENE_IDS.includes(t.id) ? t.id : undefined)

const px = (v: string | undefined) => {
  const n = v && /^\d+(\.\d+)?px$/.test(v) ? parseFloat(v) : undefined
  return n === undefined ? undefined : Math.min(64, n)
}

// the app takes a generic family, never a font by name
const familyOf = (font = '') =>
  /mono|consolas|courier|cascadia/i.test(font) ? 'mono' as const
    : /georgia|times|(^|[^-])serif/i.test(font) && !/sans-serif/i.test(font) ? 'serif' as const : undefined

// The original's quieter text: the text mixed toward the background by up to k, kept at 4.5:1 or more against it
const lum = (c: string) => {
  const [r, g, b] = rgb(c).map(v => v / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4) as [number, number, number]
  return .2126 * r + .7152 * g + .0722 * b
}
const contrast = (a: string, b: string) => (Math.max(lum(a), lum(b)) + .05) / (Math.min(lum(a), lum(b)) + .05)
const readable = (text: string, bg: string, k: number) => {
  for (let f = k; f > 0; f -= .05) if (contrast(mix(text, bg, f), bg) >= 4.5) return mix(text, bg, f)
  return text
}

// The original's palette: surfaces step from the background toward the text by 3, 6 and 9 %.
// `quiet` scales how far the quieter text fades; `lift` moves the background away from the text.
const paletteOf = (t: Theme, mode: 'light' | 'dark', quiet: number, lift: number) => {
  const [away, toward] = mode === 'light' ? ['#ffffff', '#000000'] : ['#000000', '#ffffff']
  const bg = mix(t.bg!, away, lift)
  const text = mix(t.text!, toward, lift)
  const step = (k: number) => mode === 'light' ? mix(bg, '#ffffff', .4) : mix(bg, text, k)
  const gray = {
    anchors: {
      'surface-0': bg,
      'surface-1': step(.03),
      'surface-2': mode === 'light' ? step(0) : step(.06),
      'surface-3': mode === 'light' ? step(0) : step(.09),
      'text-primary': text,
      'text-secondary': readable(text, bg, .35 * quiet),
      'text-muted': readable(text, bg, .55 * quiet),
    },
  }
  return makeColors({ label: t.name, roles: { accent: t.accent! }, only: mode, [mode]: { gray } })
}

// A theme's own colours first. Where the app would refuse to paint them (text under 3:1), the quieter text comes
// nearer the text, and only then does the background move. Lesser warnings change nothing.
const colorsOf = (t: Theme, mode: 'light' | 'dark') => {
  const tries = [
    ...[1, .75, .5, .25, 0].map(quiet => [quiet, 0] as const),
    ...[.1, .2, .3, .4, .5, .6].map(lift => [0, lift] as const),
  ]
  let made = paletteOf(t, mode, 1, 0)
  for (const [quiet, lift] of tries) {
    made = paletteOf(t, mode, quiet, lift)
    if (!made.problems.some(p => /won.t paint/.test(p))) break
  }
  return made
}

// What `$.theme.set` takes for a theme. veil: how solid the panels are over the scene, 0 to 1.
export const lookOf = (t: Theme, veil: number): { look: ThemeSetArgs; problems: string[] } => {
  const mode = isLight(t.bg!) ? 'light' as const : 'dark' as const
  const { theme, problems } = colorsOf(t, mode)

  const family = familyOf(t.font)
  const box = px(t.vars?.['cds-radius-composer'])
  const radius = px(t.vars?.['cds-radius'])
  const style = {
    ...(family ? { Text: { fontFamily: [family] as const }, Heading: { fontFamily: [family] as const } } : {}),
    ...(box === undefined ? {} : { UserMessage: { radius: box } }),
    ...(radius === undefined ? {} : { ToolUse: { radius } }),
  }
  const scene = sceneOf(t)

  return {
    look: {
      colors: theme,
      overrideColorScheme: mode,
      ...(scene ? { backdrop: { scene, glass: { blur: 0, tint: t.bg!, opacity: veil } } } : {}),
      ...(Object.keys(style).length ? { style } : {}),
    },
    problems,
  }
}
