// The band's game, pure. The frogs' match is the game: while the show is a plain rally the band plays it, both frogs
// by themselves, and the person takes the right frog's paddle whenever they choose by bringing the pointer over the band
// (it follows the pointer); Claude's by the left frog always plays by itself, and a ball flies between them over the
// table (the stage's live meter, where it has one). The pointer gone a while, the right frog plays on by itself. No $,
// no clock: every call is handed the time that passed. The surface module (play.tsx) runs it on the drawing thread.

import { type Cell, BALL, Canvas, DEFAULT_COLOR, TABLE } from './pong'
import { COLUMNS, CLAUDE, FROG_COLUMNS, ROWS, type Fly, type FrogLook, type Score, type Side, T, USER, frogCells, layFly, withScore } from './show'

/** The play band's region in cells: left frog, its paddle's column, the table, the user's paddle column, right frog. */
export const PLAY_COLUMNS = FROG_COLUMNS + 1 + COLUMNS + 1 + FROG_COLUMNS
export const PLAY_ROWS = ROWS
/** Where the table and the two paddles' columns start in the region. */
export const TABLE_AT = FROG_COLUMNS + 1
export const LEFT_PADDLE_AT = FROG_COLUMNS
export const RIGHT_PADDLE_AT = FROG_COLUMNS + 1 + COLUMNS

/** The paddles' brown, a warm wood that reads on a dark terminal beside the frogs' green and their mouths' brown. */
export const PADDLE = 0xa0692f

/** The field in braille dots (2 x 4 a cell): the ball is 2 x 2 dots, one "pixel" of the frogs' half-block sprites. */
const FIELD_W = COLUMNS * 2
const FIELD_H = ROWS * 4
const BALL_MAX_X = FIELD_W - 2
const BALL_MAX_Y = FIELD_H - 2
/** A paddle is 2 pixels (one cell) tall; its top is in pixels (half cells), 0..PADDLE_MAX. */
export const PADDLE_PX = 2
export const PADDLE_MAX = ROWS * 2 - PADDLE_PX

/** Speeds in dots a second; times in ms. */
export const P = {
  serveSpeed: 26, // across the table in about 1.8 s
  speedUp: 1.07, // each hit
  maxSpeed: 58,
  maxVy: 16,
  spin: 10, // how far the hit point on the paddle bends the ball
  serveWait: 1200, // the first serve
  pointWait: 1000, // after a point, before the next serve
  hitPose: 260, // arms up after a hit
  // Claude's paddle: tuned so it returns about 5 balls in 6 from a player who tracks the ball (test/play.test.ts)
  aiSpeed: 6, // pixels a second
  aiLook: 160, // how often Claude looks at the ball again (its lag)
  aiError: 1.6, // how far off Claude may aim, in pixels
  awayWait: 2000, // how long the user's paddle waits where the pointer left the band, before their frog takes it back
  joinWait: 300, // how long the pointer stays over the band before a game starts (crossing it starts none)
  stillWait: 10_000, // a pointer over the band that has not moved for this long has left too
  step: 20, // the longest physics step
} as const

export type PlayScore = { claude: number; you: number }

export type Rally = {
  x: number // the ball's top-left, in dots
  y: number
  vx: number
  vy: number
  you: number // the user's paddle top, in pixels (half cells)
  claude: number // Claude's paddle top, in pixels
  aim: number // where Claude means to put its paddle (top, pixels)
  aimErr: number // its error for this approach
  lookIn: number // ms until Claude looks again
  score: PlayScore
  serveIn: number // ms until the serve; 0 while the ball is in play
  serveTo: Side
  hit: { side: Side; ago: number } | null // the frog whose paddle hit last, and how long ago
  point: { side: Side; ago: number } | null // the frog that scored last
  away: number | null // ms since the pointer left the band, up to P.awayWait; null while it is over the band
  youAim: number // where the user's frog means to put its paddle while it plays by itself
  youLookIn: number // ms until it looks again
  seed: number
}

function rand(r: Rally): number {
  let x = r.seed | 0 || 1
  x ^= x << 13
  x ^= x >>> 17
  x ^= x << 5
  r.seed = x >>> 0
  return r.seed / 0x100000000
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))
const MID_TOP = PADDLE_MAX / 2

/**
 * A new game: the ball in the middle, served to the user first, both frogs playing by themselves until the pointer
 * comes over the band. A score carried in (the session's) is kept.
 */
export function newRally(seed = 1, score: PlayScore = { claude: 0, you: 0 }): Rally {
  return {
    x: FIELD_W / 2 - 1,
    y: FIELD_H / 2 - 1,
    vx: 0,
    vy: 0,
    you: MID_TOP,
    claude: MID_TOP,
    aim: MID_TOP,
    aimErr: 0,
    lookIn: 0,
    score: { claude: score.claude, you: score.you },
    serveIn: P.serveWait,
    serveTo: USER,
    hit: null,
    point: null,
    away: P.awayWait, // nobody at the mouse yet: both frogs play by themselves
    youAim: MID_TOP,
    youLookIn: 0,
    seed: (Math.imul(seed | 0, 0x9e3779b1) ^ 0x85ebca6b) >>> 0 || 1,
  }
}

/**
 * The pointer over the band (its row in the region, and the row with its fraction where the surface knows it): the
 * user's paddle centres on it, in whole cells without the fraction and in half cells with it, clamped to the table.
 */
export function follow(r: Rally, row: number, fineRow?: number): Rally {
  const top = fineRow !== undefined && Number.isFinite(fineRow) ? Math.round(fineRow * 2 - PADDLE_PX / 2) : Math.round(row) * 2
  const you = clamp(top, 0, PADDLE_MAX)
  return you === r.you && r.away === null ? r : { ...r, you, away: null }
}

/**
 * The pointer left the band (`row`: the row it is on now, where the surface says; above the band is negative). The
 * band is three rows tall, so chasing a high or low ball overshoots it all the time: the paddle stays at the edge it
 * left by and the game plays on. A pointer that stays away for P.awayWait hands the paddle to the user's frog, which
 * then plays by itself (advance); the game never stops.
 */
export function leave(r: Rally, row?: number): Rally {
  const you = row === undefined || !Number.isFinite(row) ? r.you : row < 0 ? 0 : row >= ROWS ? PADDLE_MAX : r.you
  return you === r.you && r.away !== null ? r : { ...r, you, away: r.away ?? 0 }
}

/** The pointer is over the band again: the paddle is the user's from where it stands. */
export const back = (r: Rally): Rally => (r.away !== null ? { ...r, away: null } : r)

/** The user's frog plays by itself: the pointer has been off the band for P.awayWait, or never came. */
export const selfPlay = (r: Rally): boolean => r.away !== null && r.away >= P.awayWait

export type PlayEvent = { kind: 'hit' | 'point'; side: Side }

function serve(r: Rally): void {
  const dir = r.serveTo === 'right' ? 1 : -1
  r.x = FIELD_W / 2 - 1
  r.y = 2 + rand(r) * (BALL_MAX_Y - 4)
  r.vx = dir * P.serveSpeed
  r.vy = (rand(r) < 0.5 ? -1 : 1) * (3 + rand(r) * 5)
  r.aimErr = (rand(r) * 2 - 1) * P.aiError
}

/** Does a paddle (top in pixels) meet the ball at dot row y? A dot of slack either way. */
const meets = (top: number, y: number): boolean => y + 1 >= top * 2 - 1 && y <= top * 2 + PADDLE_PX * 2 - 1 + 1

// The ball off a paddle: back the other way a little faster, bent by where on the paddle it hit.
function bounce(r: Rally, top: number, side: Side): void {
  const speed = Math.min(P.maxSpeed, Math.abs(r.vx) * P.speedUp)
  r.vx = side === 'left' ? speed : -speed
  const off = (r.y + 1 - (top * 2 + PADDLE_PX)) / PADDLE_PX // -1.5 (top edge) .. 1.5 (bottom edge)
  r.vy = clamp(r.vy * 0.5 + off * P.spin, -P.maxVy, P.maxVy)
  r.aimErr = (rand(r) * 2 - 1) * P.aiError * (0.6 + speed / P.maxSpeed)
  r.hit = { side, ago: 0 }
}

// A frog playing by itself: it looks at the ball now and then (its lag), aims where the ball is, a little off, and
// moves there at its own speed. While the ball flies away it drifts back to the middle.
const aimOf = (r: Rally, side: Side, err: number): number => {
  const coming = side === 'left' ? r.vx < 0 : r.vx > 0
  return r.serveIn > 0 || !coming ? MID_TOP : clamp((r.y + 1) / 2 - PADDLE_PX / 2 + err, 0, PADDLE_MAX)
}
const toward = (from: number, to: number, dt: number): number => {
  const d = to - from
  const most = (P.aiSpeed * dt) / 1000
  return Math.abs(d) <= most ? to : from + Math.sign(d) * most
}

function claudeMoves(r: Rally, dt: number): void {
  r.lookIn -= dt
  if (r.lookIn <= 0) {
    r.lookIn += P.aiLook
    r.aim = aimOf(r, CLAUDE, r.aimErr)
  }
  r.claude = toward(r.claude, r.aim, dt)
}

// The user's frog while the pointer is away: the same player as Claude's, its error mirrored.
function youMove(r: Rally, dt: number): void {
  r.youLookIn -= dt
  if (r.youLookIn <= 0) {
    r.youLookIn += P.aiLook
    r.youAim = aimOf(r, USER, -r.aimErr)
  }
  r.you = toward(r.you, r.youAim, dt)
}

/**
 * The game `dt` ms on: the ball flies, bounces off the table's top and bottom and the paddles, and a miss is a point.
 * A point counts for the score only while the user plays (the pointer over the band, or just off it); with both frogs
 * playing by themselves they rally and hop, and the score stays.
 */
export function advance(r0: Rally, dt: number): { rally: Rally; events: PlayEvent[] } {
  const events: PlayEvent[] = []
  if (dt <= 0) return { rally: r0, events }
  const r: Rally = { ...r0, score: { ...r0.score } }
  let left = Math.min(dt, 1000)
  while (left > 0) {
    const h = Math.min(P.step, left)
    left -= h
    if (r.away !== null && r.away < P.awayWait) {
      r.away = Math.min(P.awayWait, r.away + h)
      if (r.away >= P.awayWait) r.youLookIn = 0 // their frog takes the paddle: it looks at once
    }
    if (r.hit) r.hit = { ...r.hit, ago: r.hit.ago + h }
    if (r.point) r.point = { ...r.point, ago: r.point.ago + h }
    claudeMoves(r, h)
    if (selfPlay(r)) youMove(r, h)
    if (r.serveIn > 0) {
      r.serveIn -= h
      if (r.serveIn <= 0) {
        r.serveIn = 0
        serve(r)
      }
      continue
    }
    r.x += (r.vx * h) / 1000
    r.y += (r.vy * h) / 1000
    if (r.y < 0) {
      r.y = -r.y
      r.vy = Math.abs(r.vy)
    } else if (r.y > BALL_MAX_Y) {
      r.y = 2 * BALL_MAX_Y - r.y
      r.vy = -Math.abs(r.vy)
    }
    const leftTop = CLAUDE === 'left' ? r.claude : r.you
    const rightTop = CLAUDE === 'left' ? r.you : r.claude
    if (r.vx < 0 && r.x <= 0 && r.x > -2) {
      if (meets(Math.round(leftTop), r.y)) {
        r.x = -r.x
        bounce(r, Math.round(leftTop), 'left')
        events.push({ kind: 'hit', side: 'left' })
      }
    } else if (r.vx > 0 && r.x >= BALL_MAX_X && r.x < BALL_MAX_X + 2) {
      if (meets(Math.round(rightTop), r.y)) {
        r.x = 2 * BALL_MAX_X - r.x
        bounce(r, Math.round(rightTop), 'right')
        events.push({ kind: 'hit', side: 'right' })
      }
    }
    // past a paddle: a point to the other frog, a pause, then the serve goes to whoever lost it
    if (r.x < -4 || r.x > BALL_MAX_X + 4) {
      const winner: Side = r.x < 0 ? 'right' : 'left'
      if (selfPlay(r)) {
        // nobody at the mouse: the frogs play for fun
      } else if (winner === USER) r.score.you++
      else r.score.claude++
      r.point = { side: winner, ago: 0 }
      r.hit = null
      r.serveTo = winner === 'left' ? 'right' : 'left'
      r.serveIn = P.pointWait
      r.x = FIELD_W / 2 - 1
      r.y = FIELD_H / 2 - 1
      r.vx = 0
      r.vy = 0
      events.push({ kind: 'point', side: winner })
    }
  }
  return { rally: r, events }
}

/** A frog's pose in play: it hops for a point it just won, raises its arms just after its paddle hits, else waits. */
export function playLook(r: Rally, side: Side): FrogLook {
  if (r.point?.side === side && r.point.ago < T.hop) return { pose: 'up', hop: true }
  if (r.hit?.side === side && r.hit.ago < P.hitPose) return { pose: 'up' }
  return { pose: 'down' }
}

/** A paddle's column: two pixels (one cell, or two half cells) of brown from its top, in half blocks. */
function paddleColumn(top: number): Cell[] {
  const t = Math.round(clamp(top, 0, PADDLE_MAX))
  const out: Cell[] = []
  for (let row = 0; row < ROWS; row++) {
    const up = t <= row * 2 && row * 2 < t + PADDLE_PX
    const low = t <= row * 2 + 1 && row * 2 + 1 < t + PADDLE_PX
    out.push(up && low ? [0x2588, PADDLE, DEFAULT_COLOR] : up ? [0x2580, PADDLE, DEFAULT_COLOR] : low ? [0x2584, PADDLE, DEFAULT_COLOR] : [0x20, DEFAULT_COLOR, DEFAULT_COLOR])
  }
  return out
}

/**
 * The game's cells, PLAY_COLUMNS x PLAY_ROWS row-major: the frogs, the paddles, the table with the ball and the turn
 * score (`turn`: the session's, as the drawn show shows it; the game's own points are not on screen). `under` (the
 * table's size) is what the stage has for a table, its live meter say: it shows wherever the ball is not. `fly` is the
 * show's fly gag (decoration only): the fly and the tongue over the table, the snapper busy with it.
 */
export function playCells(r: Rally, under?: readonly Cell[] | null, turn?: Score | null, fly?: Fly | null): Cell[] {
  const c = new Canvas(COLUMNS, ROWS)
  c.table()
  if (r.serveIn === 0 || r.point === null || r.point.ago >= 300) c.ball(Math.round(r.x), Math.round(r.y))
  const busy = fly ? layFly(c, fly) : null
  let table = c.cells()
  if (under && under.length === table.length)
    table.forEach((cell, i) => {
      const u = under[i]!
      if (cell[0] >= 0x2800 && cell[0] <= 0x28ff && cell[1] === TABLE) table[i] = [u[0], u[1], u[2]]
    })
  if (turn) {
    // the turn's digits by each frog, under the ball where they meet
    const lit = withScore(table, turn)
    table = lit.map((cell, i) => (table[i]![1] === BALL ? table[i]! : cell))
  }
  const lf = frogCells(fly && busy && fly.side === 'left' ? busy : playLook(r, 'left'), 'left')
  const rf = frogCells(fly && busy && fly.side === 'right' ? busy : playLook(r, 'right'), 'right')
  const lp = paddleColumn(CLAUDE === 'left' ? r.claude : r.you)
  const rp = paddleColumn(CLAUDE === 'left' ? r.you : r.claude)
  const out: Cell[] = []
  for (let row = 0; row < ROWS; row++) {
    out.push(...lf.slice(row * FROG_COLUMNS, (row + 1) * FROG_COLUMNS))
    out.push(lp[row]!)
    out.push(...table.slice(row * COLUMNS, (row + 1) * COLUMNS))
    out.push(rp[row]!)
    out.push(...rf.slice(row * FROG_COLUMNS, (row + 1) * FROG_COLUMNS))
  }
  return out
}

/** One run of Text: characters sharing a foreground and a background (null: the terminal's own). */
export type Run = { text: string; color: string | null; bg: string | null }
const hex = (c: number): string | null => (c === DEFAULT_COLOR ? null : '#' + (c & 0xffffff).toString(16).padStart(6, '0'))

/** Cells, `columns` a row, as rows of Text runs. */
export function runs(cells: readonly Cell[], columns = PLAY_COLUMNS): Run[][] {
  const rows: Run[][] = []
  for (let i = 0; i < cells.length; i += columns) {
    const row: Run[] = []
    for (const [code, fg, bg] of cells.slice(i, i + columns)) {
      const ch = String.fromCodePoint(code)
      const color = code === 0x20 ? null : hex(fg)
      const back = hex(bg)
      const last = row[row.length - 1]
      if (last && last.color === color && last.bg === back) last.text += ch
      else row.push({ text: ch, color, bg: back })
    }
    rows.push(row)
  }
  return rows
}

/** The show's picture (the frogs and the table between them, as the hooks draw them) laid out as the game is: a blank column where each paddle goes. */
export function showRuns(left: readonly Cell[], table: readonly Cell[], right: readonly Cell[]): Run[][] {
  const gap: Cell = [0x20, DEFAULT_COLOR, DEFAULT_COLOR]
  const out: Cell[] = []
  for (let row = 0; row < ROWS; row++) {
    out.push(...left.slice(row * FROG_COLUMNS, (row + 1) * FROG_COLUMNS), gap)
    out.push(...table.slice(row * COLUMNS, (row + 1) * COLUMNS), gap)
    out.push(...right.slice(row * FROG_COLUMNS, (row + 1) * FROG_COLUMNS))
  }
  return runs(out)
}

/**
 * What the hooks hand the band to draw: the show's picture now, whether the show is a plain rally (the match while
 * Claude works, nothing else playing out: then the band plays it as the game, both frogs by themselves until the person
 * takes the paddle), what lies under the game's ball (the meter, Claude's fans; null: the plain table), the turn score the
 * digits show and the fly gag (the show's, if one is on).
 */
export type Feed = { show: Run[][]; under: Cell[] | null; rally: boolean; idle?: boolean; turn: Score; fly: Fly | null }

/**
 * The band as the surface runs it. The frogs' match is the game: while the show is a plain rally (`rally`), both frogs
 * play it by themselves; the person takes the right frog's paddle whenever they choose, by keeping the pointer on the
 * band P.joinWait (crossing it takes nothing), and hands it back by leaving for P.awayWait or not moving for
 * P.stillWait. A game the person holds goes on whatever the show does, so the mouse starts pong with no turn running
 * too. With no rally and nobody playing, the band draws the show's own picture (the sad frogs, a dance, a reaction).
 * Only the person's points count; the play score is kept between games.
 */
export type Band = {
  r: Rally | null
  score: PlayScore
  over: boolean // the pointer is over the band, as far as its events say
  hover: number // ms it has been over the band while the person is not playing
  still: number // ms since its last event, while they play
  row: number // where it was last seen
  fine: number | undefined
  games: number
  seed: number
}

export const newBand = (seed = 1, score: PlayScore = { claude: 0, you: 0 }): Band => ({
  r: null,
  score: { claude: score.claude, you: score.you },
  over: false,
  hover: 0,
  still: 0,
  row: 1,
  fine: undefined,
  games: 0,
  seed,
})

/** The person holds the right frog's paddle. */
export const playingNow = (b: Band): boolean => b.r !== null && !selfPlay(b.r)

/** One pointer event over the band, in its region's rows (ClientPointerEvent's `type`, `y` and `fine`). */
export type BandPointer = { type: string; y: number; fine?: { y: number } | undefined }

export function pointer(b: Band, e: BandPointer): Band {
  const held = playingNow(b)
  if (e.type === 'leave') {
    if (held) return { ...b, over: false, r: leave(b.r!, e.y) }
    return b.over ? { ...b, over: false, hover: 0 } : b
  }
  const at = { over: true, row: e.y, fine: e.fine?.y }
  if (!held) return { ...b, ...at, hover: b.over ? b.hover : 0 }
  return { ...b, ...at, still: 0, r: e.type === 'enter' ? back(b.r!) : follow(b.r!, e.y, e.fine?.y) }
}

/**
 * The band `dt` ms on; `rally`: the show is a plain rally now. With no rally, nobody playing and no pointer over it
 * nothing changes, and the same band comes back.
 */
export function tick(b: Band, dt: number, rally = false, idle = false): Band {
  // idle (between turns, the sad frogs): there is no game; a paddle held is handed back and the pointer starts nothing
  if (idle) return b.r === null && !b.over && b.hover === 0 ? b : { ...b, r: null, over: false, hover: 0, still: 0, score: b.r ? b.r.score : b.score }
  if (playingNow(b)) {
    const still = b.still + dt
    const held = still >= P.stillWait && b.r!.away === null ? leave(b.r!) : b.r!
    const r = advance(held, dt).rally
    if (selfPlay(r)) return { ...b, r: rally ? r : null, over: false, hover: 0, still: 0, score: r.score } // handed back
    return { ...b, r, still, score: r.score }
  }
  const hover = b.over ? b.hover + dt : 0
  if (b.over && hover >= P.joinWait) {
    const base = b.r ?? newRally(b.seed + b.games, b.score)
    return { ...b, hover: 0, still: 0, games: b.games + 1, r: follow(base, b.row, b.fine) }
  }
  if (!rally) return b.r === null && hover === b.hover ? b : { ...b, r: null, hover }
  const r = b.r ?? newRally(b.seed + b.games, b.score)
  return { ...b, r: advance(r, dt).rally, hover }
}

/** What the band draws: the game while the person plays or the show is a plain rally, else the show's own picture. */
export const drawsGame = (b: Band, rally: boolean): boolean => b.r !== null && (rally || playingNow(b))

/** The band before the hooks' first picture: the frogs waiting by a plain table. */
export function restRuns(): Run[][] {
  const c = new Canvas(COLUMNS, ROWS)
  c.table()
  return showRuns(frogCells({ pose: 'down' }, 'left'), c.cells(), frogCells({ pose: 'down' }, 'right'))
}
