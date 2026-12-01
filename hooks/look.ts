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

// The palette for one background and text colour. In a light theme the surfaces over the page are lighter than it,
// all by one step, as the design system asks.
const paletteOf = (t: Theme, mode: 'light' | 'dark', bg: string, text: string) => {
  const step = (k: number) => mode === 'light' ? mix(bg, '#ffffff', .4) : mix(bg, text, k)
  const gray = {
    anchors: {
      'surface-0': bg,
      'surface-1': step(.02),
      'surface-2': step(.04),
      'surface-3': step(.06),
      'text-primary': text,
      // (a pale light theme needs its quieter text named, or it comes out too faint to be painted)
      ...(mode === 'light' ? { 'text-secondary': mix(text, bg, .1), 'text-muted': mix(text, bg, .2) } : {}),
    },
  }
  return makeColors({ label: t.name, roles: { accent: t.accent! }, only: mode, [mode]: { gray } })
}

// A theme's own colours first; where the app would refuse to paint them (text under 3:1), the surfaces move step by
// step away from the text until it does, keeping the step with the fewest contrast warnings.
const colorsOf = (t: Theme, mode: 'light' | 'dark') => {
  const [away, toward] = mode === 'light' ? ['#ffffff', '#000000'] : ['#000000', '#ffffff']
  const tries = [0, .1, .2, .3, .4, .5, .6].map(k => {
    const bg = mix(t.bg!, away, k)
    const made = paletteOf(t, mode, bg, mix(t.text!, toward, k))
    return { ...made, bg, k, isRefused: made.problems.some(p => /won.t paint/.test(p)) }
  })
  const painted = tries.filter(p => !p.isRefused)
  // (a small number of warnings is not worth washing the theme's own colour out)
  return painted.sort((a, b) => a.problems.length + a.k * 20 - (b.problems.length + b.k * 20))[0] ?? tries.at(-1)!
}

// What `$.theme.set` takes for a theme. veil: how solid the panels are over the scene, 0 to 1.
export const lookOf = (t: Theme, veil: number): { look: ThemeSetArgs; problems: string[] } => {
  const mode = isLight(t.bg!) ? 'light' as const : 'dark' as const
  const { theme, problems, bg } = colorsOf(t, mode)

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
      ...(scene ? { backdrop: { scene, glass: { blur: veil ? 3 : 0, tint: bg, opacity: veil } } } : {}),
      ...(Object.keys(style).length ? { style } : {}),
    },
    problems,
  }
}
