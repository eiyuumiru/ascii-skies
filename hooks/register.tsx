import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Theme } from '../types'
import { lookOf } from './look'
import { draw } from './render.js'
import { THEMES, parseUserTheme, tile } from './themes'

const current = atom({ plugin: 'ascii-skies', key: 'current' } as const, 'claude')
// What is worn, kept in the plugin's store: every session reads it, so a choice in one reaches the others
type Detail = 'fine' | 'light' | 'still'
type Worn = { id: string; speed: number; veil: number; detail: Detail }
// (the original's own defaults: 4× and a 40% backdrop)
const WORN: Worn = { id: 'claude', speed: 4, veil: .4, detail: 'fine' }
const speed = atom({ plugin: 'ascii-skies', key: 'speed' } as const, WORN.speed)
const SPEEDS = [1, 2, 4, 8, 16]
const veil = atom({ plugin: 'ascii-skies', key: 'veil' } as const, WORN.veil)
const VEILS = [0, .25, .4, .55, .7, .85]
// how much the scene costs to draw
const detail = atom({ plugin: 'ascii-skies', key: 'detail' } as const, WORN.detail)
const DETAILS: Record<Detail, string> = { fine: 'Fine', light: 'Light', still: 'Still' }
const isStripOpen = atom({ plugin: 'ascii-skies', key: 'isStripOpen' } as const, false)
// the strip shows one kind of theme at a time
type Tab = 'live' | 'color' | 'mine'
const TABS: Record<Tab, string> = { live: 'Live wallpapers', color: 'Color themes', mine: 'Yours' }
const tab = atom({ plugin: 'ascii-skies', key: 'tab' } as const, 'live' as Tab)

// Paths join with the separator the base path already uses: Windows paths hold a backslash, others never do
const join = (base: string, ...parts: string[]) => [base, ...parts].join(base.includes('\\') ? '\\' : '/')

let mine: Theme[] = []
const loadMine = async ($: EngineInterface) => {
  const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME'))
  const dir = home && join(home, '.claude', 'themes-for-claude')
  if (!dir || !(await $.fs.exists(dir))) return void (mine = [])
  const found: Theme[] = []
  for (const f of await $.fs.list(dir)) {
    if (f.kind !== 'file' || !f.name.endsWith('.json')) continue
    const t = parseUserTheme(String(await $.fs.read(join(dir, f.name))))
    if (t && !THEMES.some(b => b.id === t.id)) found.push(t)
  }
  mine = found
}
const allThemes = () => [...THEMES, ...mine]
const tabOf = (t: Theme): Tab => mine.includes(t) ? 'mine' : t.wallpaper ? 'live' : 'color'

const wornNow = async ($: EngineInterface): Promise<Worn> => ({ ...WORN, ...((await $.store.get('look')) as Partial<Worn> | undefined) })

// draws a choice in this session; the reason comes back when no app drew it
const wear = async ($: EngineInterface, worn: Worn): Promise<string | undefined> => {
  await update($, speed, () => worn.speed)
  await update($, veil, () => worn.veil)
  await update($, detail, () => worn.detail)
  await update($, current, () => worn.id)
  if (worn.id === 'claude') return void (await $.theme.clear())
  if (!allThemes().some(t => t.id === worn.id)) await loadMine($)
  const t = allThemes().find(t => t.id === worn.id)
  if (!t) return `there is no theme "${worn.id}"`
  const set = await $.theme.set(lookOf(t, worn.veil).look)
  return set.isDrawn ? undefined : set.reason
}

// the choice this session last drew
let drawn: string | undefined

const sync = async ($: EngineInterface) => {
  const saved = await $.store.get('look')
  const key = JSON.stringify(saved)
  if (!saved || key === drawn) return
  drawn = key
  await wear($, await wornNow($))
}

const change = async ($: EngineInterface, patch: Partial<Worn>) => {
  const worn = { ...(await wornNow($)), ...patch }
  await $.store.set('look', worn)
  drawn = JSON.stringify(worn)
  return wear($, worn)
}

const pick = async ($: EngineInterface, t: Theme) => {
  await change($, { id: t.id })
  $.ui.toast(`Theme: ${t.name}`)
}

// "+ Make your own": the make-theme skill's opening line in the prompt box, never over a draft the person is writing
const makeOwn = async ($: EngineInterface) => {
  if ((await $.prompt.read()).text.trim()) return $.ui.toast('Send or clear your draft, then ask Claude: "make me a theme"')
  if ((await $.prompt.fill({ text: 'Make me a theme: ' })).refusal) $.ui.toast('The prompt box is busy. Ask Claude: "make me a theme"')
}

const toggleStrip = async ($: EngineInterface) => {
  const open = await update($, isStripOpen, o => !o)
  if (open) {
    const id = await read($, current)
    const worn = allThemes().find(t => t.id === id)
    await update($, tab, () => (worn ? tabOf(worn) : 'color'))
  }
  return open
}

// `/themes <name>`, `next` and `off` choose without the strip
const choose = async ($: EngineInterface, asked: string) => {
  const list = allThemes()
  const at = list.findIndex(t => t.id === (drawn ? (JSON.parse(drawn) as Worn).id : 'claude'))
  const t = asked === 'off' ? list[0] : asked === 'next' ? list[(at + 1) % list.length] : list.find(t => t.id === asked)
  if (!t) return `No theme "${asked}". Themes: ${list.map(t => t.id).join(', ')}, next, off`
  const reason = await change($, { id: t.id })
  return reason ? `Saved ${t.name}, but not drawn: ${reason}` : `Theme: ${t.name}`
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    // (not /theme: Claude Code has its own)
    await $.command.register({ name: 'themes', description: 'Pick a theme for Claude Desktop', argumentHint: '[name|next|off]', immediate: true })
    await loadMine($).catch(() => {})
    await sync($).catch(error => $.ui.log(String(error)))
    $.clock.every(2000, () => {
      void sync($).catch(error => $.ui.log(String(error)))
    })
    return next(e)
  })

  on('command.run', { command: 'themes' }, async ($, e) => {
    await loadMine($).catch(() => {})
    const asked = e.args.trim().toLowerCase().replace(/\s+/g, '-')
    if (asked) return { text: await choose($, asked) }
    return { text: (await toggleStrip($)) ? 'Theme strip opened above the prompt.' : 'Theme strip closed.' }
  })

  // Rows under the prompt box while the name after /themes is being typed
  on('prompt.autocomplete', async ($, e, next) => {
    const below = await next(e)
    if (!/^\/themes\s+$/.test(e.text.slice(0, e.start))) return below
    const typed = e.token.toLowerCase()
    const rows = [...allThemes(), { id: 'next', tagline: 'The next theme' }, { id: 'off', tagline: "Claude's own colors" }]
      .filter(t => t.id.includes(typed) && t.id !== typed)
      .map(t => ({ text: t.id, description: t.tagline }))
    return { suggestions: [...below.suggestions, ...rows] }
  })

  on('ui.render', { component: 'Backdrop' }, async ($, e, next) => {
    if (e.props.plugin !== 'ascii-skies' || (e.surface !== 'desktop' && e.surface !== 'mobile')) return next(e)
    const { Svg } = $.ui.resolve(e)
    return <Svg source={draw(e.props.scene, await read($, speed), await read($, detail))} alt="The theme's animated scene" isInteractive />
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey || !(await read($, isStripOpen))) return next(e)
    const els = $.ui.resolve(e)
    const { Box, Text, Button, Select } = els
    const Svg = 'Svg' in els ? els.Svg : undefined
    const now = await read($, current)
    const pace = await read($, speed)
    const shade = await read($, veil)
    const cost = await read($, detail)
    const showing = await read($, tab)
    const worn = allThemes().find(t => t.id === now) ?? THEMES[0] as Theme
    const shown = allThemes().filter(t => tabOf(t) === showing)
    // the whole tile is a hover scope: the pointer on the picture lights its name and shows its tagline in the header
    const tileOf = (t: Theme) => (
      <Box key={`tile-${t.id}`} hover={{ scope: `tip-${t.id}` }} flexDirection="column" alignItems="center" gap="xs">
        {Svg ? <Svg source={tile(t, t.id === now)} alt={`Preview of ${t.name}`} width={100} /> : null}
        <Button key={`use-${t.id}`} label={t.id === now ? `✓ ${t.name}` : t.name} dimColor={t.id !== now}
          variant={t.id === now ? 'primary' : undefined} hover={{ dimColor: false }} onPress={() => pick($, t)} />
      </Box>
    )
    return (
      <Box flexDirection="column" gap={1} paddingX={1}>
        <Box flexDirection="row" alignItems="center" justifyContent="space-between" gap={1}>
          {/* what is worn, always in sight whichever tab is open: its picture and its name */}
          <Box flexDirection="row" flexShrink={1} gap={1} alignItems="center">
            <Text weight="semibold">Themes</Text>
            <Text dimColor>Wearing</Text>
            {Svg ? <Svg source={tile(worn, false)} alt={`Preview of ${worn.name}`} width={48} /> : null}
            <Text weight="semibold">{worn.name}</Text>
            {shown.map(t => (
              <Box key={`tip-${t.id}`} display="none" hover={{ scope: `tip-${t.id}`, display: 'flex' }} flexShrink={1}>
                <Text dimColor italic wrap="truncate-end">{`  —  ${t.name}: ${t.tagline}`}</Text>
              </Box>
            ))}
          </Box>
          <Button key="close" role="dismiss" label="Close" onPress={() => update($, isStripOpen, () => false)} />
        </Box>
        <Box key="tabs" flexDirection="row" gap="xs">
          {(Object.keys(TABS) as Tab[]).map(k => (
            <Button key={`tab-${k}`} label={k === tabOf(worn) ? `● ${TABS[k]}` : TABS[k]} variant={k === showing ? 'primary' : undefined}
              dimColor={k !== showing} onPress={() => update($, tab, () => k)} />
          ))}
        </Box>
        {now === 'claude' ? null : (
          <Box key="look" flexDirection="row" gap={1} alignItems="center" flexWrap="wrap">
            <Text dimColor>Wallpaper</Text>
            <Select key="speed" label="Speed" value={String(pace)}
              options={SPEEDS.map(s => ({ value: String(s), label: `${s}×` }))}
              onSelect={v => change($, { speed: Number(v) })} />
            <Select key="veil" label="Chat backdrop" value={String(shade)}
              options={VEILS.map(v => ({ value: String(v), label: v ? `${Math.round(v * 100)}%` : 'Off' }))}
              onSelect={v => change($, { veil: Number(v) })} />
            <Select key="detail" label="Detail" value={cost}
              options={Object.entries(DETAILS).map(([value, label]) => ({ value, label }))}
              onSelect={v => change($, { detail: v as Detail })} />
          </Box>
        )}
        <Box key="tiles" flexDirection="row" flexWrap="wrap" gap={1}>
          {shown.map(tileOf)}
          {showing === 'mine' ? (
            <Box key="make" flexDirection="column" justifyContent="center" alignItems="center" gap="xs">
              <Button key="make-own" label="+ Make your own" onPress={() => makeOwn($)} />
              <Text dimColor>from an idea or a picture</Text>
            </Box>
          ) : null}
        </Box>
      </Box>
    )
  })
}
