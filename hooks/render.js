// Turns the original canvas scenes (scenes/, through scenes.gen.js) into one animated SVG each, because a mod's
// backdrop is vector only and cannot run a canvas.
// The cell grid becomes still, pulsing and flipbook layers; sprites keep their
// art and move along keyframes sampled from the original position formulas.

import * as U from './scenes.gen.js'

const CELL = 22
// How many cells the drawing holds. The original drew 14 px cells by default (18 or 22 for a coarser look), so the
// live scenes start at the finest grid whose drawing still fits in a backdrop.
let COLS, ROWS, W, H
const size = cell => {
  COLS = Math.floor(1606 / cell)
  ROWS = Math.floor(902 / cell)
  W = COLS * CELL
  H = ROWS * CELL
}
size(22)
// the most characters a backdrop's SVG may hold
const LIMIT = 131071

const r1 = v => Math.round(v * 10) / 10
const r2 = v => Math.round(v * 100) / 100
const clamp = v => Math.max(0, Math.min(1, v))
const times = (n, f) => Array.from({ length: n }, (_, i) => f(i))
const esc = ch => (ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch)

/** The canvas look of one cell: character, colors and opacity. */
const look = (c, sx, sy) => ({
  ch: c.ch ?? U.glyph(c.bg ? U.GLYPHS : U.LOOSE, sx, sy, 0),
  fg: c.fg,
  bg: c.bg,
  a: r2(clamp(c.a)),
})

/** Cells at grid positions, grouped by color so each is written once. */
const paint = cells => {
  const groups = new Map()
  for (const c of cells) {
    const a = r1(c.a)
    if (a < 0.05) continue
    const key = `${a}|${c.fg}|${c.bg ?? ''}`
    let g = groups.get(key)
    if (!g) groups.set(key, (g = { a, fg: c.fg, bg: c.bg, boxes: '', rows: new Map() }))
    const px = r1(c.x * CELL)
    const py = r1(c.y * CELL)
    if (g.bg) g.boxes += `M${r1(px + 4)} ${r1(py + 4)}h14v14h-14z`
    if (c.ch && c.ch !== ' ') {
      const row = g.rows.get(py) ?? { xs: [], s: '' }
      row.xs.push(r1(px + 11))
      row.s += esc(c.ch)
      g.rows.set(py, row)
    }
  }
  let out = ''
  for (const g of groups.values()) {
    out += `<g opacity="${g.a}">`
    if (g.bg) out += `<path d="${g.boxes}" fill="${g.bg}" stroke="${g.bg}" stroke-width="4" stroke-linejoin="round"/>`
    if (g.rows.size) {
      out += `<g fill="${g.fg}">`
      for (const [py, row] of g.rows) out += `<text x="${row.xs.join(' ')}" y="${r1(py + 16)}">${row.s}</text>`
      out += '</g>'
    }
    out += '</g>'
  }
  return out
}

/** One animated drawing's shared sheet of keyframes. */
const sheet = () => {
  const rules = []
  const names = new Map()
  const add = (body, make) => {
    let name = names.get(body)
    if (!name) {
      names.set(body, (name = `k${names.size}`))
      rules.push(`@keyframes ${name}{${body}}`)
    }
    return make(name)
  }
  return { rules, add }
}

/** Frames shown one after another, `rate` a second, starting `phase` frames in. */
const flipbook = (css, bodies, rate, phase = 0) => {
  const n = bodies.length
  if (n === 1) return bodies[0]
  const body = `0%{opacity:1}${r2(100 / n)}%,100%{opacity:0}`
  const total = n / rate
  return bodies
    .map((content, i) => {
      if (!content) return ''
      // Frame i shows while floor(t * rate + phase) % n is i.
      const start = ((((i - phase) / rate) % total) + total) % total
      const delay = r2(start === 0 ? 0 : start - total)
      const rest = Math.floor(phase) % n === i ? 1 : 0
      return css.add(body, name =>
        `<g opacity="${rest}" style="animation:${name} ${r2(total)}s step-end ${delay}s infinite">${content}</g>`)
    })
    .join('')
}

/**
 * Moves `content` along (x(t), y(t)), a path that repeats every `period` seconds.
 * A jump, such as a wrap from one edge to the other, is kept a jump.
 */
const track = (css, content, at, period, steps) => {
  const show = ([x, y]) => `translate(${Math.round(x) * CELL}px,${Math.round(y) * CELL}px)`
  const points = times(steps + 1, i => at(i === steps ? period - 1e-4 : (period * i) / steps))
  let body = ''
  // how many cells a typical stretch between two keyframes covers: the drawing steps that often
  const moves = points.slice(1)
    .map((q, i) => Math.max(Math.abs(Math.round(q[0]) - Math.round(points[i][0])), Math.abs(Math.round(q[1]) - Math.round(points[i][1]))))
    .filter(n => n > 0 && n < 25)
    .sort((a, b) => a - b)
  const hops = moves[moves.length >> 1] ?? 1
  points.forEach((p, i) => {
    const pct = (100 * i) / steps
    body += `${r2(pct)}%{transform:${show(p)}}`
    const q = points[i + 1]
    if (!q || Math.hypot(q[0] - p[0], q[1] - p[1]) < 25) return
    let lo = (period * i) / steps
    let hi = (period * (i + 1)) / steps
    for (let k = 0; k < 20; k++) {
      const mid = (lo + hi) / 2
      const m = at(mid)
      if (Math.hypot(m[0] - p[0], m[1] - p[1]) < 25) lo = mid
      else hi = mid
    }
    const edge = (100 * lo) / period
    body += `${edge.toFixed(3)}%{transform:${show(at(lo))}}${(edge + 0.002).toFixed(3)}%{transform:${show(at(hi))}}`
  })
  const [x0, y0] = at(0)
  return css.add(body, name =>
    `<g transform="translate(${r1(x0 * CELL)},${r1(y0 * CELL)})" style="animation:${name} ${r2(period)}s steps(${hops}) infinite">${content}</g>`)
}

/** A sine wave of `amp` cells along one axis: sin(rate * t + shift). */
const wave = (css, content, axis, amp, rate, shift = 0) => {
  const period = (2 * Math.PI) / rate
  return track(css, content, t => {
    const v = amp * Math.sin(rate * t + shift)
    return axis === 'x' ? [v, 0] : [0, v]
  }, period, 12)
}

const glows = () => {
  const defs = new Map()
  return {
    defs: () => [...defs.values()].join(''),
    circle(color, a, r, cx, cy) {
      const id = `g${color.slice(1)}`
      if (!defs.has(id))
        defs.set(id, `<radialGradient id="${id}"><stop offset="0" stop-color="${color}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`)
      return `<circle cx="${r1(cx * CELL)}" cy="${r1(cy * CELL)}" r="${r1(r * CELL)}" fill="url(#${id})" opacity="${r2(clamp(a))}"/>`
    },
  }
}

/** The cells of one art frame of a sprite, in its own coordinates. */
const artCells = (art, pal, key, m) => {
  const cells = []
  art.forEach((row, gy) => {
    for (let gx = 0; gx < row.length; gx++) {
      const c = pal[row[gx]]
      if (c) cells.push({ x: gx, y: gy, ...look({ ...c, a: c.a * m }, gx + key * 997, gy) })
    }
  })
  return cells
}

/**
 * A sprite drawn at the origin: glow, shadow, halo, then its art. With several
 * frames, the cells they share are drawn once and the rest as a flipbook.
 */
const sprite = (css, lights, s, frames = [s.art], rate = 1, phase = 0) => {
  const m = s.a ?? 1
  const key = s.key ?? 0
  const all = frames.map(art => artCells(art, s.pal, key, m))
  const id = c => `${c.x},${c.y},${c.ch},${c.fg},${c.bg},${c.a}`
  const sets = all.map(cells => new Set(cells.map(id)))
  const shared = all[0].filter(c => sets.every(set => set.has(id(c))))
  const sharedIds = new Set(shared.map(id))
  const art = frames[0]
  let out = ''
  if (s.glow) out += lights.circle(s.glow.color, s.glow.a, s.glow.r, art[0].length / 2, art.length / 2)
  if (s.shadow) {
    const color = typeof s.shadow === 'string' ? s.shadow : '#0a0a14'
    out += paint(all[0].filter(c => c.bg).map(c => ({ x: c.x + 0.8, y: c.y + 0.8, fg: color, bg: color, ch: '', a: 0.4 * m })))
  }
  if (s.halo) out += paint(U.haloOf(art).map(([gx, gy]) => ({ x: gx, y: gy, ...look({ fg: s.halo, a: 0.3 * m }, gx + key * 997, gy) })))
  out += paint(shared)
  const rest = all.map(cells => paint(cells.filter(c => !sharedIds.has(id(c)))))
  if (rest.some(Boolean)) out += flipbook(css, rest, rate, phase)
  return out
}

/**
 * The scene's cell grid. `frames` samples `step` seconds apart tell apart cells
 * that stay, cells whose opacity pulses, and cells that change.
 */
const grid = (css, scene, frames, step, skip) => {
  if (!scene.cell) return ''
  const still = []
  const pulses = times(4, () => [])
  const books = times(frames, () => [])
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const seen = times(frames, i => {
        const c = scene.cell(x, y, COLS, ROWS, i * step)
        if (!c || skip?.(c)) return undefined
        // A cell with no character of its own keeps one, so a block is written once.
        return { x, y, floor: c.floor, ...look(c, x, y) }
      })
      const first = seen[0]
      const same = first && seen.every(c => c && c.ch === first.ch && c.fg === first.fg && c.bg === first.bg)
      if (same) {
        const alphas = seen.map(c => c.a)
        const lo = Math.min(...alphas)
        const hi = Math.max(...alphas)
        if (hi - lo < 0.12) still.push(first)
        else pulses[(x * 7 + y * 3) % 4].push({ ...first, a: hi })
      } else seen.forEach((c, i) => c && books[i].push(c))
    }
  }
  return (
    paint(still) +
    pulses.map((cells, i) => (cells.length ? `<g class="p" style="animation-duration:${[3, 4.2, 5.5, 7][i]}s;animation-delay:-${i * 1.3}s">${paint(cells)}</g>` : '')).join('') +
    flipbook(css, books.map(paint), 1 / step)
  )
}

const linear = stops =>
  `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`
const radial = (cx, cy, rx, ry, stops) =>
  `<radialGradient id="sky" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(${r1(cx * W)} ${r1(cy * H)}) scale(${r1(rx * W)} ${r1(ry * H)})">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</radialGradient>`
const bands = a => {
  const stops = [[0.16, 0], [0.25, 1], [0.35, 0], [0.66, 0], [0.77, 0.7], [0.88, 0]]
  return {
    defs: `<linearGradient id="bands">${stops.map(([o, k]) => `<stop offset="${o}" stop-color="#ffffff" stop-opacity="${r2(a * k)}"/>`).join('')}</linearGradient>`,
    body: `<rect width="${W}" height="${H}" fill="url(#bands)"/>`,
  }
}

const finish = (css, lights, sky, body, band) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice">` +
  `<style>text{font:bold 13px ui-monospace,Menlo,monospace;text-anchor:middle}` +
  `.p{animation:p 5s steps(4) infinite}@keyframes p{0%,100%{opacity:1}50%{opacity:.35}}${css.rules.join('')}</style>` +
  `<defs>${sky}${band?.defs ?? ''}${lights.defs()}<pattern id="lines" width="${CELL}" height="${CELL}" patternUnits="userSpaceOnUse"><path d="M.5 0V${CELL}M0 .5H${CELL}" stroke="#a0b4ff" stroke-width="1.6" stroke-opacity="0.05"/></pattern></defs>` +
  `<rect width="${W}" height="${H}" fill="url(#sky)"/>${band?.body ?? ''}<rect width="${W}" height="${H}" fill="url(#lines)"/>` +
  `${body}</svg>`

const at = (x, y, content) => `<g transform="translate(${r1(x * CELL)},${r1(y * CELL)})">${content}</g>`

/** A sprite that crosses the window and comes round again, as `drift` does. */
const crossing = (css, content, f, v, width, offset) => {
  const span = COLS + width * 2
  return track(css, content, t => [U.drift(COLS, f, t, v, width) + offset, 0], span / v, 16)
}

/** A shooting star: three of the original's turns, each in its own place. */
const shooters = (css, lights, make, every, fall) =>
  times(3, k => {
    const frames = times(9, i => make(k * every + (fall * i) / 9)[0])
    const head = frames[0]
    if (!head) return ''
    const tail = frames[8]
    const dx = (tail.x - head.x) * (9 / 8)
    const dy = (tail.y - head.y) * (9 / 8)
    const total = 3 * every
    const end = (100 * fall) / total
    const show = (x, y) => `translate(${r1(x * CELL)}px,${r1(y * CELL)}px)`
    const body =
      `0%{opacity:0;transform:${show(head.x, head.y)}}` +
      `${r2(end / 2)}%{opacity:1;transform:${show(head.x + dx / 2, head.y + dy / 2)}}` +
      `${r2(end)}%,100%{opacity:0;transform:${show(head.x + dx, head.y + dy)}}`
    const delay = r2(k === 0 ? 0 : k * every - total)
    return css.add(body, name =>
      `<g opacity="0" style="animation:${name} ${total}s steps(12) ${delay}s infinite">${sprite(css, lights, { ...head, a: 1, glow: undefined })}</g>`)
  }).join('')


/** The cells of a sprite that works out each cell (`field`) instead of giving art. */
const fieldCells = (w, h, field, key = 0) => {
  const cells = []
  for (let gy = 0; gy < h; gy++)
    for (let gx = 0; gx < w; gx++) {
      const f = field(gx, gy)
      if (f) cells.push({ x: gx, y: gy, ...look(f.c, (f.sx ?? gx) + key * 997, f.sy ?? gy) })
    }
  return cells
}

/** `first` while cos(rate * t + shift) >= 0, `other` for the rest: a creature turning round. */
const turning = (css, first, other, rate, shift) =>
  flipbook(css, [first, other], rate / Math.PI, (((shift + Math.PI / 2) / Math.PI) % 2 + 2) % 2)

/** A sprite that crosses from right to left, as the scenes' `cols - drift(...)` does. */
const leftward = (css, content, f, v, width, offset) =>
  track(css, content, t => [COLS - U.drift(COLS, f, t, v, width) + offset, 0], (COLS + width * 2) / v, 16)

const cloudDrift = (css, lights) => {
  const S = U.cloudDrift
  const cirrus = S.CIRRUS.map(([fx, fy, v], i) =>
    at(0, fy * ROWS, crossing(css, sprite(css, lights, { art: S.WISP, pal: S.WISP_PAL, key: 60 + i }), fx, v, 14, -7))).join('')
  const sky = ([seed, fx, fy, v, a]) => {
    const art = S.skyArt(seed)
    const w = art[0].length
    const body = sprite(css, lights, { art, pal: S.DAY_TOPS, a, halo: '#ffffff', key: seed })
    return at(0, fy * ROWS - art.length / 2, crossing(css, body, fx, v, w, -w / 2))
  }
  const birds = [0, 1].map(f => S.FLOCK.map(([bx, by], j) => {
    const body = sprite(css, lights, { art: S.BIRDS[0], pal: S.BIRD_PAL, key: 20 + f * 4 + j }, S.BIRDS, 3, (j * 0.5) % 2)
    const flying = crossing(css, wave(css, body, 'y', 1.5, 0.7, f), U.hash(f, 21), 2.4 + f * 0.4, 6, bx)
    return at(0, ROWS * (0.25 + 0.25 * f) + by, flying)
  }).join('')).join('')
  return { grid: [1, 1], body: cirrus + S.FAR.map(sky).join('') + birds + S.NEAR.map(sky).join('') }
}

const clawd = (css, lights) => {
  const S = U.clawd
  const glow = lights.circle('#d97757', 0.3, 12, COLS * 0.8, ROWS * 0.3)
  const lo = COLS * 0.2
  const hi = COLS * 0.9 - 9
  const walker = sprite(css, lights, { art: S.CLAWDS[0], pal: U.SCENES.clawd.sprites(COLS, ROWS, 0)[1].pal, key: 1 }, S.CLAWDS, 5)
  const walking = track(css, walker, t => {
    const p = ((t * 2.2) / (hi - lo)) % 2
    return [lo + (hi - lo) * (p < 1 ? p : 2 - p), ROWS - 8]
  }, (2 * (hi - lo)) / 2.2, 24)
  return { grid: [6, 0.75], body: glow + walking }
}

const honuLagoon = (css, lights) => {
  const S = U.honuLagoon
  const T = S.REEF_THINGS
  const F = S.REEF_FRAMES
  const pal = S.REEF_PAL
  const place = name => S.placeOf(T[name], COLS, ROWS)
  const draw = (frames, key, rate, phase = 0, extra = {}) =>
    sprite(css, lights, { art: frames[0], pal, key, ...extra }, frames, rate, ((phase % frames.length) + frames.length) % frames.length)
  const swimming = (name, content, v, left) => {
    const w = T[name].art[0].length
    const [x] = place(name)
    const f = (x + w / 2 + w) / (COLS + w * 2)
    return left ? leftward(css, content, 1 - f, v, w, -w / 2) : crossing(css, content, f, v, w, -w / 2)
  }
  let out = ''
  const period = (2 * Math.PI) / 1.2
  ;['weedL', 'weedM', 'weedR'].forEach((name, i) => {
    const [x, y] = place(name)
    const frames = times(6, k => {
      const t = (period * k) / 6
      const weed = S.swaying(T[name].art, t, i)
      return paint(fieldCells(weed.w, weed.h, weed.field, 150 + i))
    })
    out += at(x - 2, y, flipbook(css, frames, 6 / period))
  })
  const [sx, sy] = place('star')
  out += at(sx, sy, draw(F.star, 7, 0.6))
  const turtle = wave(css, draw(F.turtle, 1, 2.2, 0, { shadow: '#0b3d7a' }), 'y', 0.8, 0.6)
  out += at(0, place('turtle')[1], swimming('turtle', turtle, 0.8, false))
  const yellow = F.yellow.map((p, i) =>
    at(p.dx, p.dy, wave(css, wave(css, draw(p.frames, 20 + i, 4, i * 1.3), 'x', 0.8, 0.9, i * 2), 'y', 0.7, 1.1, i))).join('')
  out += at(0, place('yellow')[1], swimming('yellow', yellow, 1.3, true))
  out += at(0, place('tang')[1], swimming('tang', wave(css, draw(F.tang[0], 3, 5), 'y', 0.5, 1.4), 2, true))
  ;['clownA', 'clownB'].forEach((name, i) => {
    const [x, y] = place(name)
    const body = turning(css, draw(F[name][0], 4 + i, 5, i * 2), draw(F[name][1], 4 + i, 5, i * 2), 0.7, i * 2.2)
    out += at(x, y, wave(css, wave(css, body, 'x', 2.5, 0.7, i * 2.2), 'y', 0.6, 1.3, i))
  })
  ;['idolA', 'idolB'].forEach((name, i) => {
    const [x, y] = place(name)
    const body = turning(css, draw(F[name][1], 8 + i, 3, i * 2), draw(F[name][0], 8 + i, 3, i * 2), 0.45, i * 1.7)
    out += at(x, y, wave(css, wave(css, body, 'x', 1.5, 0.45, i * 1.7), 'y', 0.8, 0.8, i))
  })
  const [cx, cy] = place('crab')
  out += at(cx, cy, wave(css, draw(F.crab, 6, 6), 'x', 4, 0.9))
  const bubbles = times(9, i => {
    const v = 1.8 * (1 + U.hash(i, 32))
    const span = ROWS + 4
    const body = wave(css, paint([{ x: 0, y: 0, ch: 'o', fg: '#e8fbff', a: 0.65 }]), 'x', 1, 1, i)
    return at(Math.floor(U.hash(i, 31) * COLS), 0, track(css, body, t => [0, ROWS - ((t * v + U.hash(i, 33) * ROWS) % span)], span / v, 6))
  }).join('')
  // (the bubbles move above, so the grid leaves them out)
  return { grid: [6, 1], skip: c => c.ch === 'o' && c.fg === '#e8fbff', body: out + bubbles }
}

/** One carp laid straight, head at the origin facing right: the scene's own tables, without its curved spine. */
const straightCarp = (i, t) => {
  const { CARP_R, CARP_LEN, CARP_KINDS, CARP_PAL: P } = U.koiPond
  const z = 0.75
  const kind = CARP_KINDS[i]
  const x0 = -Math.ceil(CARP_LEN * z) - 2
  const swish = u => (Math.sin(t * 3.2 + i * 2) * 1.3 * Math.max(0, u - 9)) / 11
  const paddle = 4.8 + 0.7 * Math.sin(t * 2.4 + i)
  const field = (gx, gy) => {
    const wx = (x0 + gx + 0.5) / z
    const u = Math.max(0, Math.min(CARP_LEN - 1, Math.round(-wx)))
    const d = Math.hypot(wx + u, (gy - 8 + 0.5) / z)
    const v = (gy - 8 + 0.5) / z - swish(u)
    const av = Math.abs(v)
    const seed = { sx: u + i * 40, sy: Math.round(v * 1.5) }
    if (u < CARP_R.length && av <= CARP_R[u] && d <= CARP_R[u] + 1) {
      if (u >= 1 && u <= 2 && Math.abs(av - 1.8) < 0.55) return { c: P.e, ...seed }
      const spot = kind.spots.find(([su, sv, sr]) => Math.hypot(u - su, v - sv) < sr)
      let key = spot ? spot[3] : kind.base
      if (kind.base === 'g' && av < 0.9 && u > 1) key = 'l'
      return { c: av > CARP_R[u] - 0.8 ? P[`${key.toUpperCase()}_`] : P[key], ...seed }
    }
    if (u >= CARP_R.length) {
      const a = u - CARP_R.length
      if (av <= 0.7 + Math.min(a, 4.5) * 0.5 && a <= 4 + av * 0.8 && !(a > 4 && av < (a - 4) * 1.4 + 0.5)) return { c: P[kind.fin], ...seed }
    }
    if (u >= 3 && u <= 8 && ((u - 5.5) / 2.2) ** 2 + ((av - paddle) / 1.6) ** 2 <= 1) return { c: P[kind.fin], ...seed }
    if (u >= 9 && u <= 12 && ((u - 10.5) / 1.3) ** 2 + ((av - 3) / 1.1) ** 2 <= 1) return { c: P[kind.fin], ...seed }
    return undefined
  }
  const cells = fieldCells(3 - x0, 16, field, i)
  const shadow = cells.filter(c => c.bg).map(c => ({ x: c.x + 0.8, y: c.y + 0.8, ch: '', fg: '#0b3430', bg: '#0b3430', a: 0.4 }))
  return at(x0, -8, paint(shadow) + paint(cells))
}

const koiPond = css => {
  const S = U.koiPond
  const carp = times(3, i => {
    const rate = 0.06 + i * 0.01
    const frames = times(4, k => straightCarp(i, (k * Math.PI) / 2 / 3.2))
    const period = (2 * Math.PI) / rate
    const steps = 48
    let heading
    const body = times(steps + 1, n => {
      const s = (rate * period * n) / steps
      const [x, y] = S.carpPath(COLS, ROWS, i, s)
      const [px, py] = S.carpPath(COLS, ROWS, i, s - 0.002)
      let angle = (Math.atan2(y - py, x - px) * 180) / Math.PI
      // (kept continuous, so a turn never spins the long way round)
      if (heading !== undefined) angle -= 360 * Math.round((angle - heading) / 360)
      heading = angle
      return `${r2((100 * n) / steps)}%{transform:translate(${r1(x * CELL)}px,${r1(y * CELL)}px) rotate(${r1(angle)}deg)}`
    }).join('')
    return css.add(body, name =>
      `<g style="animation:${name} ${r2(period)}s steps(8) infinite">${flipbook(css, frames, 3.2 * (2 / Math.PI))}</g>`)
  }).join('')
  return { grid: [6, 1.05], body: carp }
}

const neonRain = (css, lights) => {
  const S = U.neonRain
  // The rain falls as one sheet that repeats every 12 rows, behind the city.
  const PERIOD = 12
  const drops = []
  for (let y = -PERIOD; y < ROWS; y++)
    for (let x = 0; x < COLS + 5; x++) {
      const m = ((y % 3) + 3) % 3
      const row = ((Math.floor(y / 3) % (PERIOD / 3)) + PERIOD / 3) % (PERIOD / 3)
      if (m < 2 && U.hash(Math.floor(x + y * S.RAIN_K), row, 27) < 0.09)
        drops.push({ x, y, ch: '/', fg: '#a9c4f0', a: m ? 0.6 : 0.28 })
    }
  const rain = track(css, paint(drops), t => [-S.RAIN_K * S.RAIN_V * t, S.RAIN_V * t], PERIOD / S.RAIN_V, 4)
  const signs = S.signs(COLS, ROWS, 0).map((sign, i) => {
    const frames = times(12, k => S.signs(COLS, ROWS, k / 4 + 0.01)[i].art)
    return at(sign.x, sign.y, sprite(css, lights, { ...sign, a: 1 }, frames, 4))
  }).join('')
  const walkers = S.WALKERS.map(([f, v, left, pal], i) => {
    const body = sprite(css, lights, { art: S.WALK[0], pal, key: 90 + i }, S.WALK, 3, i % 2)
    const crossingStreet = left ? leftward(css, body, f, v, 7, -3.5) : crossing(css, body, f, v, 7, -3.5)
    return at(0, ROWS - S.STREET - 8, crossingStreet)
  }).join('')
  const bolts = [0, 1].map(k => {
    const [bolt] = S.lightning(COLS, ROWS, k * S.STORM + 0.05)
    if (!bolt) return ''
    const total = 2 * S.STORM
    const pct = s => r2((100 * s) / total)
    const body = `0%{opacity:1}${pct(0.1)}%{opacity:0}${pct(0.2)}%{opacity:1}${pct(0.32)}%,100%{opacity:0}`
    return css.add(body, name =>
      `<g opacity="0" style="animation:${name} ${total}s step-end ${k ? r2(k * S.STORM - total) : 0}s infinite">${at(bolt.x, bolt.y, sprite(css, lights, bolt))}</g>`)
  }).join('')
  return { grid: [4, 0.5], skip: c => c.ch === '/' && c.fg === '#a9c4f0', under: rain, body: bolts + signs + walkers }
}

const SCENES = {
  clawd,
  cloudDrift,
  honuLagoon,
  koiPond,
  neonRain,
  moonlit(css, lights) {
    const S = U.moonlit
    const meteors = shooters(css, lights, t => S.meteor(COLS, ROWS, t), S.SKYFALL, S.FALL)
    const clouds = S.CLOUDS.map(([fx, fy, w, v], i) => {
      const art = S.cloudArt(w)
      const body = sprite(css, lights, { art, pal: S.NIGHT, halo: '#8ea2e6', key: i })
      return at(0, fy * ROWS - 3, crossing(css, body, fx, v, w, -w / 2))
    }).join('')
    return { grid: [8, 0.7], body: meteors + clouds }
  },
  fireflies(css, lights) {
    const flies = times(18, i => {
      const s = U.SCENES.fireflies.sprites(COLS, ROWS, 0)[i]
      const h = U.hash
      const body = sprite(css, lights, { ...s, a: 1, glow: { ...s.glow, a: 0.45 } })
      const blink = `<g class="blink" style="animation-duration:${r2((2 * Math.PI) / (0.6 + 0.5 * h(i, 5)))}s;animation-delay:-${r2(i * 0.9)}s">${body}</g>`
      const moved = wave(css, wave(css, blink, 'x', 6, 0.2 * (1 + h(i, 2)), i), 'y', 3.5, 0.17 * (1 + h(i, 4)), i * 2 + Math.PI / 2)
      return at(h(i, 1) * COLS - 1, ROWS * (0.08 + 0.65 * h(i, 3)) - 1, moved)
    }).join('')
    css.rules.push('.blink{animation:blink 6s steps(5) infinite}@keyframes blink{0%,100%{opacity:.12}35%,65%{opacity:1}}')
    return { grid: [6, 1.6], body: flies }
  },
  lanternNight(css, lights) {
    const S = U.lanternNight
    const lanterns = S.LANTERNS.map(([fx, depth, v], i) => {
      // The six frames of the original: two flickers of three reflections.
      const frames = times(6, k => S.lantern(COLS, ROWS, (k - i * 1.7 + 600) / 2.2 + 0.01, i, [fx, depth, v]).art)
      const s = S.lantern(COLS, ROWS, 0, i, [fx, depth, v])
      const width = s.art[0].length
      const top = ROWS * S.BANK + 1 + depth * (ROWS * (1 - S.BANK) - 16)
      const body = sprite(css, lights, s, frames, 2.2, (i * 1.7) % 6)
      return at(0, top, crossing(css, wave(css, body, 'y', 0.5, 0.8, i * 2), fx, v, width, 0))
    }).join('')
    return { grid: [16, 0.5], body: lanterns }
  },
  sakuraDusk(css, lights) {
    const S = U.sakuraDusk
    const branches = [false, true].map(right => {
      const frames = times(3, k => S.branch(COLS, ROWS, (k - (right ? 1 : 0) + 300) / 1.4 + 0.01, right).art)
      const s = S.branch(COLS, ROWS, 0, right)
      const body = sprite(css, lights, s, frames, 1.4, right ? 1 : 0)
      return at(s.x, 0, wave(css, body, 'y', 0.4, 0.5, right ? 2 : 0))
    }).join('')
    const petals = times(Math.round(8 + COLS / 8), i => {
      const h = U.hash
      const v = 0.8 + 1.2 * h(i, 1)
      const span = ROWS + 4
      const rate = 2 + 2 * h(i, 6)
      const side = h(i, 3) < 0.5
      const x0 = side ? COLS * (0.02 + 0.3 * h(i, 5)) : COLS * (0.68 + 0.3 * h(i, 5))
      const s = S.petal(COLS, ROWS, 0, i)
      const frames = times(4, k => S.petal(COLS, ROWS, (k - i + 400) / rate + 0.001, i).art)
      const body = wave(css, sprite(css, lights, s, frames, rate, i % 4), 'x', 3, 0.9, i)
      return at(x0, 0, track(css, body, t => {
        const y = ((h(i, 2) * span + t * v) % span) - 2
        return [y * 0.35, y]
      }, span / v, 8))
    }).join('')
    return { grid: [12, 0.8], body: branches + petals }
  },
  jellyfish(css, lights) {
    const S = U.jellyfish
    const jellies = S.JELLY.map(([fx, pal, v, a], i) => {
      const span = ROWS + 34
      const body = sprite(css, lights, { art: S.JELLIES[0], pal, a, key: i }, S.JELLIES, 1.1, i * 0.5)
      const swaying = wave(css, body, 'x', 2.5, 0.35, i)
      return at(fx * COLS - 6.5, 0, track(css, swaying, t => [0, ROWS + 4 - ((t * v + (i * span) / 4) % span)], span / v, 8))
    }).join('')
    return { grid: [12, 0.4], body: jellies }
  },
  snowCabin(css, lights) {
    const S = U.snowCabin
    const c = S.cabinAt(COLS, ROWS)
    const cabin = at(c.x, c.y, sprite(
      css, lights,
      { art: S.CABIN_ARTS[0], pal: S.CABIN_PAL, key: 1, shadow: '#0a1020', glow: { r: 7, color: '#ffb85c', a: 0.34 } },
      S.CABIN_ARTS, 1.6,
    ))
    const trees = S.TREES.map(([fx, size], i) => {
      const x = Math.round(COLS * fx)
      const y = S.groundAt(x + 4, ROWS) - 11 + Math.round((1 - size) * 3)
      return at(x, y, sprite(css, lights,
        { art: S.PINES[0], pal: S.PINE_PAL, key: 10 + i, a: 0.6 + 0.4 * size, halo: '#dfe8f6' }, S.PINES, 0.8, i * 1.3))
    }).join('')
    return { grid: [20, 0.3], body: cabin + trees }
  },
  starVoyage(css, lights) {
    const S = U.starVoyage
    const { cx, cy, R } = S.planetOf(COLS, ROWS)
    const planetGlow = lights.circle('#9b5fd6', 0.22, R * 2.2, cx, cy)
    const moon = track(css,
      sprite(css, lights, { art: S.MOON, pal: S.MOON_PAL, key: 2, halo: '#c9cde0', shadow: '#05040d' }),
      t => [cx + Math.cos(t * 0.35) * R * 2.8 - 2, cy + Math.sin(t * 0.35) * R * 0.9 - 1.5],
      (2 * Math.PI) / 0.35, 24)
    // The trail travels with the rocket: puffs behind it, the farther the fainter.
    const puffs = times(3, f =>
      paint(times(16, d => {
        if (U.hash(d, f, 5) >= 0.8 - d * 0.04) return undefined
        const near = d < 5
        return { x: -d - 1, y: 2, ch: near ? 'o' : '.', fg: near ? '#ffb347' : '#ffd1ea', a: 0.6 * (1 - d / 16) }
      }).filter(Boolean)))
    const rocket = sprite(css, lights,
      { art: S.ROCKET[0], pal: S.ROCKET_PAL, key: 3, shadow: '#05040d', glow: { r: 5, color: '#ffb347', a: 0.32 } },
      S.ROCKET, 8)
    const flying = crossing(css,
      wave(css, flipbook(css, puffs, 5) + rocket, 'y', 1.5, 0.9), 0.3, S.SPEED, S.ROCKET_W, -S.ROCKET_W / 2)
    const falling = shooters(css, lights, t => S.shooting(COLS, ROWS, t), S.EVERY, 1.3)
    // The rocket's own trail is drawn above, so the grid leaves it out.
    const skip = c => !c.bg && (c.ch === 'o' || c.ch === '.') && (c.fg === '#ffb347' || c.fg === '#ffd1ea')
    return { grid: [12, 0.5], skip, body: planetGlow + moon + at(0, ROWS * 0.12, flying) + falling }
  },
}

const skies = () => ({
  clawd: radial(0.7, 0.3, 0.9, 0.8, [[0, '#3a2219'], [0.55, '#1f1714'], [1, '#150f0d']]),
  'cloud-drift': linear([[0, '#4fa3e8'], [0.55, '#86c3f0'], [1, '#b6dbf6']]),
  'honu-lagoon': linear([[0, '#35a6f0'], [0.45, '#1d7ad8'], [1, '#1650b2']]),
  'koi-pond': linear([[0, '#4aa08c'], [0.5, '#2f8070'], [1, '#1f6156']]),
  'neon-rain': linear([[0, '#05070f'], [0.4, '#0b1024'], [0.75, '#1e1838'], [1, '#34203f']]),
  moonlit: radial(0.75, 0.1, 1.2, 0.9, [[0, '#1a2a5e'], [0.6, '#0d1530'], [0.9, '#090f24']]),
  fireflies: radial(0.5, 1.1, 1.2, 0.8, [[0, '#1b3522'], [0.6, '#0c1710'], [1, '#070c09']]),
  'lantern-night': linear([[0, '#070c1c'], [0.29, '#24305e'], [0.3, '#0e1a30'], [0.6, '#08111f'], [1, '#050a14']]),
  'sakura-dusk': linear([[0, '#17112b'], [0.4, '#2a1c44'], [0.72, '#523058'], [1, '#8c4a5e']]),
  jellyfish: linear([[0, '#174784'], [0.5, '#0c2b58'], [1, '#071a3a']]),
  'snow-cabin': linear([[0, '#060b18'], [0.55, '#101c38'], [1, '#1c2a4a']]),
  'star-voyage': radial(0.85, 0.2, 1.1, 0.9, [[0, '#2a1a52'], [0.5, '#120d2e'], [1, '#08061a']]),
})

// The white bands of light some skies have (the original themes' `bands`).
const BANDS = { clawd: 0.04, 'cloud-drift': 0.22, 'honu-lagoon': 0.14, 'koi-pond': 0.12, jellyfish: 0.07 }

const drawn = new Map()

/** Shortens or lengthens every CSS time in the drawing. */
const paced = (svg, speed) =>
  speed === 1 ? svg : svg.replace(/<style>[^<]*<\/style>|style="[^"]*"/g, css =>
    css.replace(/(-?\d*\.?\d+)s\b/g, (_, n) => `${r2(Number(n) / speed)}s`))

/** `count` small shapes falling the height of the window, each its own way. */
const falling = (css, count, shape, seconds, slant = 0.35) =>
  times(count, i => {
    const span = H + 40
    const total = seconds * (0.7 + 0.6 * U.hash(i, 2))
    const x = U.hash(i, 1) * W
    const body = `0%{transform:translate(${r1(x)}px,-20px) rotate(0deg)}100%{transform:translate(${r1(x + span * slant)}px,${r1(span)}px) rotate(300deg)}`
    return css.add(body, name =>
      `<g style="animation:${name} ${r2(total)}s steps(${Math.round(total * 10)}) -${r2(total * U.hash(i, 3))}s infinite">${shape(i)}</g>`)
  }).join('')

const radialFill = (id, color, a, cx, cy, rx, ry) =>
  `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(${r1(cx * W)} ${r1(cy * H)}) scale(${r1(rx * W)} ${r1(ry * H)})"><stop offset="0" stop-color="${color}" stop-opacity="${a}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`
const cover = (fill, more = '') => `<rect width="${W}" height="${H}" fill="${fill}"${more}/>`

// The colour themes: their stylesheets drew these layers over the app (themes/<id>.css in the original); here the
// same motifs are drawn behind it.
const GROUNDS = {
  'sunset-cloud': css => {
    css.rules.push('@keyframes drift{to{transform:translateX(600px)}}')
    const clouds = times(12, i =>
      `<ellipse cx="${r1((i % 4) * 600 - 480 + U.hash(i, 4) * 200)}" cy="${r1(90 + Math.floor(i / 4) * 230)}" rx="${r1(90 + U.hash(i, 5) * 60)}" ry="34" fill="url(#puff)"/>`).join('')
    return {
      defs: radialFill('glow', '#ff8a6b', 0.34, 0.5, 1.15, 1.2, 0.55) +
        '<radialGradient id="puff"><stop offset="0" stop-color="#f7e8e2" stop-opacity=".14"/><stop offset="1" stop-color="#f7e8e2" stop-opacity="0"/></radialGradient>',
      body: cover('#2b2030') + cover('url(#glow)') +
        [0, 1].map(k => `<g transform="translate(${-k * 600},0)" style="animation:drift 90s steps(600) infinite">${clouds}</g>`).join(''),
    }
  },
  sakura: css => ({
    defs: '',
    body: cover('#fff4f6') + falling(css, 34, i =>
      `<ellipse rx="${r1(5 + 3 * U.hash(i, 6))}" ry="${r1(3 + 1.5 * U.hash(i, 7))}" fill="${i % 4 ? '#f4a6bd' : '#e0567f'}" opacity="${i % 4 ? 0.6 : 0.4}"/>`, 22),
  }),
  terminal: css => {
    css.rules.push('@keyframes sweep{from{transform:translateY(-160px)}to{transform:translateY(100%)}}')
    return {
      defs: '<pattern id="scan" width="4" height="4" patternUnits="userSpaceOnUse"><rect y="3" width="4" height="1" fill="#000" opacity=".4"/></pattern>' +
        '<linearGradient id="beam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#39e87a" stop-opacity="0"/><stop offset="1" stop-color="#39e87a" stop-opacity=".09"/></linearGradient>' +
        '<radialGradient id="edge"><stop offset=".6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".6"/></radialGradient>',
      body: cover('#0a110c') +
        `<rect width="${W}" height="160" fill="url(#beam)" style="animation:sweep 7s steps(70) infinite"/>` +
        cover('url(#scan)') + cover('url(#edge)'),
    }
  },
  'night-sea': css => {
    css.rules.push('@keyframes roll{to{transform:translateX(-400px)}}')
    const stars = times(90, i => {
      const dot = `<circle cx="${r1(U.hash(i, 8) * W)}" cy="${r1(U.hash(i, 9) * H * 0.85)}" r="${r1(0.8 + 1.4 * U.hash(i, 10))}" fill="${i % 3 ? '#dce6fa' : '#9cc8ff'}"/>`
      return `<g class="p" style="animation-duration:${r2(3 + 4 * U.hash(i, 11))}s;animation-delay:-${r2(5 * U.hash(i, 12))}s">${dot}</g>`
    }).join('')
    const wave = (y, a) => {
      const crests = times(Math.ceil(W / 400) + 2, k => `Q${k * 400 + 50} ${y - 16} ${k * 400 + 100} ${y}T${k * 400 + 200} ${y}T${k * 400 + 300} ${y}T${k * 400 + 400} ${y}`).join('')
      return `<path d="M0 ${y}${crests}V${H}H0Z" fill="#5aaeff" opacity="${a}"/>`
    }
    return {
      defs: '',
      body: cover('#0f1a2c') + stars +
        `<g style="animation:roll 14s steps(140) infinite">${wave(H - 70, 0.18)}</g>` +
        `<g style="animation:roll 23s steps(200) infinite">${wave(H - 42, 0.22)}</g>`,
    }
  },
  'old-paper': () => ({
    defs: '<radialGradient id="edge"><stop offset=".55" stop-color="#8c5f32" stop-opacity="0"/><stop offset="1" stop-color="#8c5f32" stop-opacity=".34"/></radialGradient>' +
      `<pattern id="grain" width="120" height="120" patternUnits="userSpaceOnUse">${times(70, i =>
        `<circle cx="${r1(U.hash(i, 13) * 120)}" cy="${r1(U.hash(i, 14) * 120)}" r="${r1(0.4 + U.hash(i, 15))}" fill="#8c6a47" opacity="${r2(0.1 + 0.2 * U.hash(i, 16))}"/>`).join('')}</pattern>`,
    body: cover('#f2e9d6') + cover('url(#grain)') + cover('url(#edge)'),
  }),
}

const ground = id => {
  const css = sheet()
  const { defs, body } = GROUNDS[id](css)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice">` +
    `<style>.p{animation:p 5s steps(4) infinite}@keyframes p{0%,100%{opacity:1}50%{opacity:.25}}${css.rules.join('')}</style>` +
    `<defs>${defs}</defs>${body}</svg>`
}

const still = id => {
  if (GROUNDS[id]) return ground(id)
  const css = sheet()
  const lights = glows()
  const camel = id.replace(/-(\w)/g, (_, c) => c.toUpperCase())
  const parts = SCENES[camel](css, lights)
  const cells = grid(css, U.SCENES[id], parts.grid[0], parts.grid[1], parts.skip)
  const band = BANDS[id] ? bands(BANDS[id]) : undefined
  return finish(css, lights, skies()[id], (parts.under ?? '') + cells + parts.body, band)
}

/** The ids `draw` takes. */
export const SCENE_IDS = [...Object.keys(skies()), ...Object.keys(GROUNDS)]

// How much a backdrop costs to draw: `fine` is the original's look; `light` has bigger cells and no twinkling;
// `still` is the light drawing, not moving.
const CALM = '<style>.p{animation:none}</style>'
const PAUSED = '<style>*{animation-play-state:paused!important}</style>'

// the finest drawing of a scene that fits in a backdrop at every speed
const fitted = (id, isLight) => {
  const key = `${id}${isLight ? ':light' : ''}`
  let svg = drawn.get(key)
  if (!svg) {
    for (const cell of isLight || Object.hasOwn(GROUNDS, id) ? [22] : [14, 18, 22]) {
      size(cell)
      svg = still(id)
      // (a margin: a change of pace rewrites the times, which may add a few characters)
      if (svg.length <= LIMIT - 1500) break
    }
    drawn.set(key, svg)
  }
  return svg
}

/** The SVG of one theme's scene, by its id, `speed` times as fast. The colour themes keep their own pace. */
export const draw = (id, speed = 1, detail = 'fine') => {
  const svg = paced(fitted(id, detail !== 'fine'), Object.hasOwn(GROUNDS, id) ? 1 : speed)
  const extra = detail === 'fine' ? '' : detail === 'light' ? CALM : CALM + PAUSED
  return extra ? svg.replace('</svg>', `${extra}</svg>`) : svg
}
