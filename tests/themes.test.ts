import { expect, test } from 'claude-code/testing'

import { isLight, lookOf, sceneOf } from '../hooks/look'
import { SCENE_IDS, draw } from '../hooks/render.js'
import { THEMES, parseUserTheme, tile } from '../hooks/themes'

test('a person\'s own theme is read, and a bad one is refused', async () => {
  const own = { id: 'my-dusk', name: 'My Dusk', tagline: 't', bg: '#112233', text: '#eeeeee', accent: '#ff8800',
    vars: { 'cds-radius': '6px', 'Bad Key': 'x' } }
  expect(parseUserTheme(JSON.stringify(own))?.vars).toEqual({ 'cds-radius': '6px' })
  expect(parseUserTheme(JSON.stringify({ ...own, wallpaper: 'moonlit' }))?.wallpaper).toBe('moonlit')
  expect(parseUserTheme(JSON.stringify({ ...own, wallpaper: 'nowhere' }))?.wallpaper).toBeUndefined()
  expect(parseUserTheme(JSON.stringify({ ...own, id: 'x y' }))).toBeUndefined()
  expect(parseUserTheme(JSON.stringify({ ...own, bg: 'red' }))).toBeUndefined()
  expect(parseUserTheme('not json')).toBeUndefined()
})

test('every theme has colors, a scene and a tile the desktop takes', async () => {
  for (const t of THEMES) {
    expect(tile(t, true).length < 131072).toBe(true)
    if (t.id === 'claude') continue
    const { look, problems } = lookOf(t, .55)
    // (warnings on thin borders are left; a palette the app refuses to paint is not)
    expect([t.id, problems.filter(p => /won.t paint/.test(p))]).toEqual([t.id, []])
    expect(look.overrideColorScheme).toBe(isLight(t.bg!) ? 'light' : 'dark')
    expect([t.id, SCENE_IDS.includes(sceneOf(t)!)]).toEqual([t.id, true])
  }
})

test('every scene fits in a backdrop at every speed, and loads nothing from outside', async () => {
  for (const id of SCENE_IDS)
    for (const speed of [1, 4, 16]) {
      const svg = draw(id, speed)
      expect([id, svg.length < 131072]).toEqual([id, true])
      expect([id, /NaN|undefined|href=|url\((?!#)/.test(svg)]).toEqual([id, false])
    }
  for (const id of SCENE_IDS) expect([id, draw(id, 4, 'still').length < 131072]).toEqual([id, true])
})

test('fonts and corners map to what the app takes', async () => {
  const of = (id: string) => lookOf(THEMES.find(t => t.id === id)!, .55).look.style
  expect(of('terminal')?.Text?.fontFamily).toEqual(['mono'])
  expect(of('old-paper')?.Text?.fontFamily).toEqual(['serif'])
  expect(of('sakura')?.Text).toBeUndefined()
})
