export type Theme = {
  id: string
  name: string
  tagline: string
  bg?: string
  text?: string
  accent?: string
  font?: string
  vars?: Record<string, string>
  deco?: string
  // the id of the live scene behind the window
  wallpaper?: string
}

declare module 'claude-code' {
  interface PluginState {
    'ascii-skies': { current: string; speed: number; veil: number; detail: 'fine' | 'light' | 'still'; isStripOpen: boolean; tab: 'live' | 'color' | 'mine' }
  }
}
