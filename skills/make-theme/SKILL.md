---
name: make-theme
description: Make a new Claude Desktop theme for the ASCII Skies mod from a text idea, a reference image, or both. Use when the person asks to create, design or make their own theme or color scheme for Claude Desktop.
---

# Make a theme

This skill makes a theme for the ASCII Skies mod. The mod's root is two folders up from this file (`../..`). Read
`hooks/themes.ts` there first: its themes are the style to follow.

A person's theme is data only: three colors, optionally a font family and corner radii, and optionally one of the
mod's live scenes behind the window. A new animated scene of their own is not possible here: a scene is code that
would have to be added to the mod itself (`scenes/`, `hooks/render.js`). Say so if they ask for one.

## 1. Read the references

- **Text:** take the mood, the colors and the place it names.
- **Image:** read it with the Read tool. Take a background, a text color with strong contrast against it, and one
  accent.

If a reference does not give you enough, ask one short question. Do not ask about things you can choose well yourself.

## 2. Show the choice and wait for a yes

Name the three colors, the scene if any, and why. Change it until the person says yes.

## 3. Write the file

Write `<id>.json` to `~/.claude/themes-for-claude/` (Windows: `%USERPROFILE%\.claude\themes-for-claude\`). Create the
folder if it is not there. Then tell the person to run `/themes` and look in the "Yours" tab.

```json
{
  "id": "rainy-cafe",
  "name": "Rainy Cafe",
  "tagline": "Warm lamplight, a slow evening",
  "bg": "#2a211c", "text": "#f2e6d8", "accent": "#e0a458",
  "wallpaper": "neon-rain",
  "font": "serif",
  "vars": { "cds-radius": "10px", "cds-radius-composer": "18px" }
}
```

- `id`: lowercase letters, digits and dashes, 2 to 41 characters, starting with a letter, and not one a built-in
  theme uses.
- `bg`, `text`, `accent`: `#rrggbb`. Keep the text readable: a contrast ratio of at least 7:1. The app refuses a
  palette whose text contrast is too low.
- `wallpaper` (optional): one of `moonlit`, `clawd`, `cloud-drift`, `honu-lagoon`, `koi-pond`, `jellyfish`,
  `lantern-night`, `fireflies`, `neon-rain`, `sakura-dusk`, `snow-cabin`, `star-voyage`. The scene keeps its own sky;
  the theme's colors paint the app over it.
- `font` (optional): the app takes a generic family only, so a name with "mono" or "serif" in it picks that family.
- `vars` (optional): `cds-radius` (tool rows) and `cds-radius-composer` (your messages), in px.
- `deco` (optional): SVG markup drawn over a 240×140 preview, for the theme's tile.
