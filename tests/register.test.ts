import { expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

// a command typed in the composer, as the engine raises it
const typed = (args: string) =>
  ({ command: 'themes', args, origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } }) as const

// Hooks here stand for the engine: a store in memory, no files, and an app that draws what is set.
const engine = (on: Parameters<TestBody>[1]) => {
  const store = new Map<string, unknown>()
  const set: unknown[] = []
  const cleared: true[] = []
  on('command.register', () => ({ value: { command: 'themes' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', () => ({ value: undefined }))
  on('clock.every', () => ({ value: undefined }))
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => {
    store.set(e.key, e.value)
    return { value: undefined }
  })
  on('theme.set', (_, e) => {
    set.push(e)
    return { value: { isDrawn: true, requestId: 'r' } }
  })
  on('theme.clear', () => {
    cleared.push(true)
    return { value: { isDrawn: true, requestId: 'r' } }
  })
  on('ui.toast', () => ({ value: undefined }))
  return { store, set, cleared }
}

test('/themes <name> sets and remembers a theme, and off clears it', async ($, on) => {
  const { store, set, cleared } = engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const answer = await $.command.run(typed('koi pond'))
  expect(answer.text).toBe('Theme: Koi Pond')
  expect((store.get('look') as { id: string }).id).toBe('koi-pond')
  expect(set.length).toBe(1)

  await $.command.run(typed('next'))
  expect((store.get('look') as { id: string }).id).toBe('jellyfish')

  await $.command.run(typed('off'))
  expect(cleared.length).toBe(1)

  expect((await $.command.run(typed('nope'))).text).toMatch(/^No theme "nope"/)
})

test('the strip opens, and a press on a tile wears the theme', async ($, on) => {
  const { store } = engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run(typed(''))

  const strip = await $.ui.mount({ plugin: 'ascii-skies', component: 'AbovePrompt', surface: 'desktop', props: { hasSurvey: false } as never })
  // (with Claude's own colors worn it opens on the color themes)
  await strip.press({ key: 'tab-live' })
  await strip.press({ key: 'use-moonlit' })
  expect((store.get('look') as { id: string }).id).toBe('moonlit')
  await strip.unmount()

  const back = await $.ui.mount({ plugin: 'ascii-skies', component: 'Backdrop', surface: 'desktop', props: { plugin: 'ascii-skies', scene: 'moonlit' } as never })
  expect(await back.find({ type: 'Svg' })).toBeDefined()
  await back.unmount()
})
