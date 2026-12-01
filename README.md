# ASCII Skies

Animated ASCII wallpapers and color themes for Claude Desktop, picked from a strip above the prompt with `/themes`.

This is a fork of [0toshigami/claude-desktop-themes](https://github.com/0toshigami/claude-desktop-themes), rebuilt on
Claude's **official mods API** (`$.theme.set` and a `Backdrop` hook). The original painted the app through an extension
loaded with `REACT_PROFILE=1`; current Claude Desktop builds no longer load it. This version installs no extension,
sets no environment variable and adds no LaunchAgent.

> **Unofficial.** This is a community mod. It uses Claude's mods API, but it is not made or endorsed by Anthropic.
> Claude, Claude Desktop, Claude Code and Clawd belong to Anthropic.

## Live wallpapers

| | | |
|:-:|:-:|:-:|
| <img src="docs/moonlit.gif" alt="Moonlit"><br>**Moonlit** | <img src="docs/clawd.gif" alt="Clawd"><br>**Clawd** | <img src="docs/cloud-drift.gif" alt="Cloud Drift"><br>**Cloud Drift** |
| <img src="docs/honu-lagoon.gif" alt="Honu Lagoon"><br>**Honu Lagoon** | <img src="docs/koi-pond.gif" alt="Koi Pond"><br>**Koi Pond** | <img src="docs/jellyfish.gif" alt="Jellyfish"><br>**Jellyfish** |
| <img src="docs/lantern-night.gif" alt="Lantern Night"><br>**Lantern Night** | <img src="docs/fireflies.gif" alt="Fireflies"><br>**Fireflies** | <img src="docs/neon-rain.gif" alt="Neon Rain"><br>**Neon Rain** |
| <img src="docs/sakura-dusk.gif" alt="Sakura Dusk"><br>**Sakura Dusk** | <img src="docs/snow-cabin.gif" alt="Snow Cabin"><br>**Snow Cabin** | <img src="docs/star-voyage.gif" alt="Star Voyage"><br>**Star Voyage** |

The pictures above were recorded from the original mod. This version draws the same scenes as animated vector art, so
details differ.

## Color themes

| | | | | |
|:-:|:-:|:-:|:-:|:-:|
| <img src="docs/sunset-cloud.svg" width="160" alt="Sunset Cloud"><br>**Sunset Cloud** | <img src="docs/sakura.svg" width="160" alt="Sakura"><br>**Sakura** | <img src="docs/terminal.svg" width="160" alt="Terminal"><br>**Terminal** | <img src="docs/night-sea.svg" width="160" alt="Night Sea"><br>**Night Sea** | <img src="docs/old-paper.svg" width="160" alt="Old Paper"><br>**Old Paper** |

## Install

In Claude Desktop: **Settings → Plugins → Add → Add marketplace**, enter
`https://github.com/eiyuumiru/ascii-skies.git`, then install **ascii-skies**.

Or from a shell:

```bash
claude plugin marketplace add eiyuumiru/ascii-skies
claude plugin install ascii-skies@ascii-skies
```

Then run `/reload-plugins`, or quit Claude Desktop and open it again. Themes show in sessions of the Claude Desktop
app; a terminal draws no backdrop.

## Use

- `/themes` opens or closes the strip. Press a theme to wear it; **Claude** goes back to Claude's own colors.
- `/themes <name>`, `/themes next` and `/themes off` do the same without the strip.
- The strip also sets the wallpaper's **speed** and how solid the **chat backdrop** is (4× and 40% by default,
  as in the original). If the app feels slow, set **Detail** to Light (bigger cells, no
  twinkling) or Still (no movement). `/themes` also works while Claude is answering.
- A choice reaches your other open sessions within a few seconds.

## Your own themes

Put `<id>.json` in `~/.claude/themes-for-claude/` (Windows: `%USERPROFILE%\.claude\themes-for-claude\`), or ask Claude
to "make me a theme". It holds `id`, `name`, `bg`, `text`, `accent`, and optionally `tagline`, `wallpaper` (one of the
live scenes), `font`, `vars` and `deco`. See [the skill](skills/make-theme/SKILL.md).

## What changed from the original

| | Original | This fork |
|---|---|---|
| How it paints | Extension injected into the app's page | Official mods API |
| Wallpapers | Canvas, drawn live in the page | Animated SVG built from the same scene code, moving cell by cell; shorter loops |
| Wallpaper settings | Motion, speed, cell size, backdrop | Speed, backdrop; cell size is picked per scene (the finest that fits) |
| Reactions to tool calls, errors, waiting | Yes | No |
| Color themes | CSS: shadows, decorations over the app | Colors, scene behind the app, corner radius, font family |
| Wallpaper around the chat | Dims under the chat column, avoids the sidebar | Covers the window; the app frosts its panels over it |
| Your own live scenes (`<id>.js`) | Yes | No: scenes are part of the mod |

Each theme keeps its own colors. Where the app would refuse a palette for low text contrast, the quieter text is
brought nearer the main text.

## Remove the old version first

If you installed the original `themes-for-claude`, uninstall it. Its **Remove extension** button is the easy way;
if you already uninstalled the plugin, remove the extension by hand. The folder can hold other mods too, so these
scripts delete it only when it holds that mod alone.

On Windows, in PowerShell:

```powershell
$app = (Get-ChildItem "$env:LOCALAPPDATA\Claude-Data\*\Local State" -ErrorAction SilentlyContinue | Select-Object -First 1).DirectoryName
if (-not $app) { $app = "$env:APPDATA\Claude" }
$d = "$app\extensions\fmkadmapgofadopljbjfkapdkoienihi"
if (((Get-Content "$d\manifest.json" -Raw | ConvertFrom-Json).content_scripts.js -join ',') -eq 'theme.js') {
  Remove-Item -Recurse $d; [Environment]::SetEnvironmentVariable('REACT_PROFILE', $null, 'User')
} else { "Another mod shares $d. Delete only theme.js, theme.json and event.json, and their manifest entries." }
```

On macOS, in Terminal:

```bash
d="$HOME/Library/Application Support/Claude/extensions/fmkadmapgofadopljbjfkapdkoienihi"
js() { plutil -extract "$1" raw -o - "$d/manifest.json" 2>/dev/null; }
if [ "$(js content_scripts)/$(js content_scripts.0.js)/$(js content_scripts.0.js.0)" = "1/1/theme.js" ]; then
  rm -rf "$d"; launchctl unsetenv REACT_PROFILE
  rm -f ~/Library/LaunchAgents/com.github.0toshigami.themes-for-claude.plist
else echo "Another mod shares $d. Delete only theme.js, theme.json and event.json, and their manifest entries."; fi
```

## Develop

- `scenes/` holds the original scene code. After changing it, run `node tools/build.mjs` to rewrite
  `hooks/scenes.gen.js`.
- `hooks/render.js` turns the scenes into animated SVG; `hooks/look.ts` turns a theme into what `$.theme.set` takes.
- `claude plugin validate .` and `claude plugin test .`

## Credits and license

MIT. Scenes, palettes, theme strip and thumbnails are by [0toshigami](https://github.com/0toshigami), from the
original project; see [LICENSE](LICENSE). The original thanks
[@handsher_NGU](https://x.com/handsher_NGU/status/2115618341675319417/video/1) for the idea.
`hooks/make-colors.js` and `hooks/make-colors.d.ts` are copied unchanged from the mod authoring kit that ships with
Claude Code.
