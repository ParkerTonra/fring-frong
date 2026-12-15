// Fring Frong's state machine, pure: what the frogs are doing, moved on by events and by time, and the three
// pictures (left frog, table, right frog) for any moment. No $, no clock of its own: every call is handed `now`.

import {
  BALL,
  BALL_HI,
  Canvas,
  EMPTY,
  FLY,
  FROG_DOWN,
  FROG_FACE,
  FROG_FLAT,
  FROG_SAD,
  FROG_SHRUG,
  FROG_SLEEP,
  FROG_TAP,
  FROG_TONGUE,
  FROG_UP,
  FROG_YAWN,
  FROGLET,
  SCORE,
  STAR,
  TABLE,
  TONGUE,
  type Cell,
  ballAt,
  ballPath,
  flipped,
  hopped,
  letters,
  quadCells,
  spriteCells,
  starred,
  starsAbove,
  swings,
} from './pong'

/** A fan of Claude's: one running subagent, seated since `at`, hopping off since `goneAt`. */
export type Fan = { id: string; at: number; goneAt: number | null }

export const COLUMNS = 24 // the table, in cells
export const ROWS = 3
export const FROG_COLUMNS = 8

/** Timings, in ms. */
export const T = {
  cycle: 1600, // one rally: left hit, right hit, left hit
  slowCycle: 2600, // the rally of a long turn
  longTurn: 120_000,
  yawnEvery: 9000,
  yawn: 1400,
  dash: 400, // the bonk: both run to the middle
  bonk: 1500, // seeing stars
  back: 300, // and back to their places
  beanFly: 350, // the ball on its way to a frog's head
  bean: 1200, // flipped over, dizzy
  getUp: 300,
  shrug: 1500, // an interrupted turn: the frogs shrug, then the band goes
  win: 900, // the winner's hop, then the band goes
  hop: 400,
  pop: 400, // back up after the squish
  squishMax: 60_000, // a compaction that never said it ended
  roll: 1500, // the ball rolling to a stop as they fall asleep
  wake: 900,
  fly: 1600,
  flySnap: 900, // when the tongue goes out
  flyOdds: 40, // one rally in this many
  arrive: 600, // a fan dropping in to its seat
  leave: 600, // a fan hopping off when its agent is done
  bob: 800, // a fan's bob, a whole number of them in one rally (the looped reel)
  cheer: 150, // a cheering fan's hop
} as const

/**
 * Claude's fan club (one tiny frog per running subagent): how many show; past that, "+N". Claude is the left frog, so
 * four seats of 3 columns, one apart, take columns 2..16: the score's corners stay clear on the left, and "+N" (up to
 * "+99") fits in 18..20 with the user's (the right frog's) end of the table free.
 */
export const MAX_FANS = 4
/** A fan's width in table columns (two quadrant pixels a column). */
export const FAN_W = 3
/** The columns each side's number takes in the table's top row, next to its frog (99 at most). */
export const SCORE_W = 2
/**
 * Where fan `k` sits (0 the one next to Claude's frog, the left one): its left column on the table. Three columns
 * wide, one apart, and clear of the score's two corner columns, so a hopping head never meets Claude's number.
 */
export const fanColumn = (k: number): number => SCORE_W + (FAN_W + 1) * k

export type Side = 'left' | 'right'
/** Who is who: the right frog is the user, the left one Claude (its fans sit at its end). */
export const USER: Side = 'right'
export const CLAUDE: Side = 'left'
export type Score = { left: number; right: number; session?: string }

export type Show = {
  working: boolean // a main-loop turn or a subagent runs: the match is on
  p: number // the rally, 0..2 (0 the left frog's hit, 1 the right's)
  lastAt: number // when p last moved
  turnAt: number | null // the main-loop turn running since, or null
  bonkAt: number | null
  beanAt: number | null
  beanSide: Side
  waitAt: number | null // a permission prompt waiting since
  endAt: number | null // the turn ended at: the outro runs, then the band goes
  endKind: 'shrug' | 'win'
  winner: Side
  sleepAt: number | null // asleep since (a limit), until the next turn
  sleepX: number // where the ball was when they fell asleep, in dots
  wakeAt: number | null
  squishAt: number | null
  squishEndAt: number | null
  flyAt: number | null
  flySide: Side
  fans: Fan[] // Claude's fan club: one per running subagent, oldest first, leaving ones until they are off
  seed: number
}

export const initial = (seed = 1): Show => ({
  working: false,
  p: 0,
  lastAt: 0,
  turnAt: null,
  bonkAt: null,
  beanAt: null,
  beanSide: 'left',
  waitAt: null,
  endAt: null,
  endKind: 'win',
  winner: 'left',
  sleepAt: null,
  sleepX: 0,
  wakeAt: null,
  squishAt: null,
  squishEndAt: null,
  flyAt: null,
  flySide: 'left',
  fans: [],
  seed: (Math.imul(seed | 0, 0x9e3779b1) ^ 0x85ebca6b) >>> 0 || 1, // spread small seeds out
})

export const within = (at: number | null, now: number, ms: number): boolean => at !== null && now >= at && now - at < ms
export const BONK_MS = T.dash + T.bonk + T.back
export const BEAN_MS = T.beanFly + T.bean + T.getUp

/** Who touched the ball last: the left frog while it flies right (p 0..1), else the right. */
export const lastTouch = (p: number): Side => ((((p % 2) + 2) % 2) < 1 ? 'left' : 'right')

// A small seeded random number (xorshift32): the same seed, the same flies.
function rand(s: Show): number {
  let x = s.seed
  x ^= x << 13
  x ^= x >>> 17
  x ^= x << 5
  s.seed = x >>> 0
  return s.seed / 0x100000000
}

// ---- events ----

/** Work started or stopped (a main-loop turn or a subagent): the match is on while it runs. */
export function setWorking(s: Show, working: boolean, now: number): Show {
  if (working === s.working) return s
  return working ? { ...s, working, lastAt: now } : { ...s, working, bonkAt: null, beanAt: null, waitAt: null, flyAt: null }
}

export function turnStart(s: Show, now: number): Show {
  const asleep = s.sleepAt !== null
  return { ...s, working: true, turnAt: now, lastAt: now, p: 0, endAt: null, waitAt: null, sleepAt: null, wakeAt: asleep ? now : null, bonkAt: null, beanAt: null, flyAt: null }
}

/** A main-loop turn ended: `reason` as turn.complete says. A normal answer scores a point for whoever touched last. */
export function turnEnd(s: Show, now: number, reason: string): { show: Show; point: Side | null } {
  if (s.turnAt === null) return { show: s, point: null }
  const base = { ...s, turnAt: null, waitAt: null, bonkAt: null, beanAt: null, flyAt: null, wakeAt: null }
  if (s.sleepAt !== null) return { show: base, point: null } // a limit ended it: they sleep on
  if (reason === 'aborted') return { show: { ...base, endAt: now, endKind: 'shrug' }, point: null }
  if (reason === 'answer') {
    const w = lastTouch(s.p)
    return { show: { ...base, endAt: now, endKind: 'win', winner: w }, point: w }
  }
  return { show: base, point: null }
}

/** A prompt typed while the turn runs (queued): both dash to the middle and bonk. */
export const queued = (s: Show, now: number): Show =>
  s.turnAt === null || s.sleepAt !== null || within(s.bonkAt, now, BONK_MS) ? s : { ...s, bonkAt: now }

/** A tool call failed: the ball beans the frog it was flying at. */
export function toolError(s: Show, now: number): Show {
  if (!s.working || s.sleepAt !== null || within(s.beanAt, now, BEAN_MS) || within(s.bonkAt, now, BONK_MS)) return s
  return { ...s, beanAt: now, beanSide: lastTouch(s.p) === 'left' ? 'right' : 'left' }
}

export const permissionAsked = (s: Show, now: number): Show => (s.working ? { ...s, waitAt: s.waitAt ?? now } : s)
export const permissionDone = (s: Show): Show => (s.waitAt === null ? s : { ...s, waitAt: null })

/** A usage, token or rate limit: they lie down until the next turn starts. */
export function limit(s: Show, now: number): Show {
  if (s.sleepAt !== null) return s
  return { ...s, sleepAt: now, sleepX: ballAt(s.p, COLUMNS, ROWS).x, waitAt: null, bonkAt: null, beanAt: null, flyAt: null, endAt: null }
}

export const compactStart = (s: Show, now: number): Show => ({ ...s, squishAt: now, squishEndAt: null })
export const compactEnd = (s: Show, now: number): Show => (s.squishAt === null ? s : { ...s, squishEndAt: now })
/** A subagent running (`id` its agent id): its fan arrives. One already seated stays as it is. */
export function agentStart(s: Show, id: string, now: number): Show {
  if (s.fans.some((f) => f.id === id && f.goneAt === null)) return s
  return { ...s, fans: [...s.fans.filter((f) => f.id !== id), { id, at: now, goneAt: null }] }
}
/** A subagent done: its fan hops off. */
export function agentStop(s: Show, id: string, now: number): Show {
  if (!s.fans.some((f) => f.id === id && f.goneAt === null)) return s
  return { ...s, fans: s.fans.map((f) => (f.id === id && f.goneAt === null ? { ...f, goneAt: now } : f)) }
}
/**
 * The agent list as it stands: `running` the ids running a turn (they arrive if not seated), `done` the ids it
 * names doing anything else, ended or waiting on its own background shells (they leave). A seated fan the list does
 * not name at all leaves once it has sat `grace` ms (the list can lag behind SubagentStart, and an agent can start
 * and end between two looks with its SubagentStop missed): the fans settle to the list's running count.
 */
export function syncFans(s: Show, running: readonly string[], done: readonly string[], now: number, grace = 3000): Show {
  let out = s
  for (const id of running) out = agentStart(out, id, now)
  for (const f of out.fans)
    if (f.goneAt === null && !running.includes(f.id) && (done.includes(f.id) || now - f.at >= grace)) out = agentStop(out, f.id, now)
  return out
}
/** The fans still there (not hopping off). */
export const fanCount = (s: Show): number => s.fans.filter((f) => f.goneAt === null).length
/** Fans that finished hopping off are gone. */
const prune = (s: Show, now: number): Show =>
  s.fans.some((f) => f.goneAt !== null && now - f.goneAt >= T.leave) ? { ...s, fans: s.fans.filter((f) => f.goneAt === null || now - f.goneAt < T.leave) } : s

// ---- time ----

export const squishing = (s: Show, now: number): boolean =>
  s.squishAt !== null && (s.squishEndAt === null ? now - s.squishAt < T.squishMax : now - s.squishEndAt < T.pop)

/** The outro of the turn that just ended (the shrug or the winner's hop) is still playing. */
export const outro = (s: Show, now: number): boolean =>
  s.turnAt === null && s.endAt !== null && now - s.endAt < (s.endKind === 'shrug' ? T.shrug : T.win)

/** Where the band is drawn at all: work running (a turn or a subagent), sleep, an outro or a squish. */
export const visible = (s: Show, now: number): boolean => s.working || s.turnAt !== null || s.sleepAt !== null || outro(s, now) || squishing(s, now)

/** No work, no turn, nothing playing out: the band at rest shows the sad frogs (FrameOptions.rest). */
export const atRest = (s: Show): boolean => !s.working && s.turnAt === null

export const rallying = (s: Show, now: number): boolean =>
  s.working && s.sleepAt === null && s.waitAt === null && !squishing(s, now) && !outro(s, now) &&
  !within(s.bonkAt, now, BONK_MS) && !within(s.beanAt, now, BEAN_MS) && !within(s.wakeAt, now, T.wake)

/** The fly gag at a moment: how long ago it came and which frog snaps it. */
export type Fly = { t: number; side: Side }

/** The fly gag now (the show's flyAt), or null when there is none. */
export const flyOf = (s: Show, now: number): Fly | null => (s.flyAt !== null && now - s.flyAt < T.fly ? { t: now - s.flyAt, side: s.flySide } : null)

/** Draws the fly (then the snapper's tongue) on a table canvas; the snapper's look once it is busy with the fly, else null. */
export function layFly(c: Canvas, fl: Fly): FrogLook | null {
  const { t, side } = fl
  const k = t / T.fly
  const fx = side === 'right' ? k * COLUMNS * 2 : (1 - k) * COLUMNS * 2 // it flies toward the frog that snaps it
  const snap = t >= T.flySnap && t < T.flySnap + 300
  if (t < T.flySnap) {
    c.dot(fx, 1 + (Math.floor(t / 100) % 2), FLY)
    c.dot(fx + 1, 1, FLY)
  }
  if (snap) {
    const reach = Math.round(COLUMNS * 2 * 0.35)
    for (let i = 0; i < reach; i++) c.dot(side === 'left' ? i : COLUMNS * 2 - 1 - i, 5, TONGUE)
  }
  return t >= T.flySnap ? { pose: snap ? 'tongue' : 'down' } : null
}

/** Moves the rally on to `now`: slower in a long turn, still while anything else plays out. A new rally may bring the fly. */
export function step(s: Show, now: number): Show {
  s = prune(s, now)
  const dt = Math.max(0, Math.min(500, now - s.lastAt))
  if (!rallying(s, now)) return s.lastAt === now ? s : { ...s, lastAt: now }
  const long = s.turnAt !== null && now - s.turnAt >= T.longTurn
  const p = s.p + (2 * dt) / (long ? T.slowCycle : T.cycle)
  const next = { ...s, lastAt: now, p: p % 2 }
  if (p >= 2 && next.flyAt === null) {
    if (Math.floor(rand(next) * T.flyOdds) === 0) {
      next.flyAt = now
      next.flySide = rand(next) < 0.5 ? 'left' : 'right'
    }
  } else if (next.flyAt !== null && now - next.flyAt >= T.fly) next.flyAt = null
  return next
}

// ---- pictures ----

/** A big frog's pose by name: the terminal's sprite in pong.ts, and the desktop's detailed one in sprites.ts. */
export type PoseName = 'up' | 'down' | 'face' | 'tap' | 'shrug' | 'yawn' | 'sleep' | 'flat' | 'tongue' | 'sad'
const POSES: Readonly<Record<PoseName, readonly string[]>> = {
  up: FROG_UP,
  down: FROG_DOWN,
  face: FROG_FACE,
  tap: FROG_TAP,
  shrug: FROG_SHRUG,
  yawn: FROG_YAWN,
  sleep: FROG_SLEEP,
  flat: FROG_FLAT,
  tongue: FROG_TONGUE,
  sad: FROG_SAD,
}
/** A big frog at one moment: its pose, hopped a pixel up, flipped over, stars twinkling over it (their phase). */
export type FrogLook = { pose: PoseName; hop?: boolean; flip?: boolean; stars?: number }
/**
 * What a frame shows, by name rather than by cell: the frogs (null: off at the bonk), the ball (top-left, in dots)
 * and the bonk's froglets (left column, mirrored, stars phase). The desktop's detailed sprites draw from this; the
 * terminal and the plain desktop drawing use the cells.
 */
export type Look = {
  left: FrogLook | null
  right: FrogLook | null
  /** `ex`, `ey`: where the ball really is in the rally, unrounded, for the desktop's glide (x, y are the dots drawn). */
  ball: { x: number; y: number; hi?: boolean; ex?: number; ey?: number } | null
  froglets: { column: number; mirror: boolean; stars?: number }[]
  /** false: no little table under the frogs, the table's cells drawn as they are (an add-on's scene); else the table. */
  board?: boolean
}

/** `crowd`: Claude's fans, laid on the table as cells by layFans; `look`: the frame by name (see Look). */
export type Frame = { left: Cell[]; table: Cell[]; right: Cell[]; crowd?: Crowd; look?: Look }

/** How a frame is drawn: `high` the ball raised into the top row, clear of a living table top laid under the match
 * (see highBallAt); `squishFirst` the squish shown over everything, sleep and the outro too. Neither: Fring Frong's own. */
export type FrameOptions = { high?: boolean; squishFirst?: boolean; rest?: boolean }

/** A FrogLook's pixel rows, as the terminal draws it. */
export function frogPixels(l: FrogLook | null): readonly string[] {
  if (!l) return EMPTY
  let p: readonly string[] = POSES[l.pose]
  if (l.flip) p = flipped(p)
  if (l.stars !== undefined) p = starred(p, l.stars)
  if (l.hop) p = hopped(p)
  return p
}
/** A FrogLook as the terminal's cells, mirrored for the right frog. */
export const frogCells = (l: FrogLook | null, side: Side): Cell[] => spriteCells(frogPixels(l), side === 'right')
const zzz = (cells: Cell[], t: number): Cell[] => letters(cells, FROG_COLUMNS, 0, ['z Z z   ', ' z Z z  ', '  z Z z '][Math.floor(t / 400) % 3]!, 0x9aa8c8)

/** Braille colours that stay over the fans (and over a table top laid under the match): the ball, the fly, the tongue. */
export const ON_TOP: ReadonlySet<number> = new Set([BALL, BALL_HI, FLY, TONGUE])

/**
 * Where the ball flies in `high` frames: a low arc inside the top cell row, so a whole clear cell row keeps it apart
 * from what is laid on the bottom one, and clear of the score's corner columns.
 */
export function highBallAt(p: number): { x: number; y: number } {
  const q = ((p % 2) + 2) % 2
  const u = q < 1 ? q : 2 - q
  return { x: SCORE_W * 2 + Math.round(u * (HIGH_MAX_X - SCORE_W * 2)), y: HIGH_REST_Y - Math.round(4 * u * (1 - u) * HIGH_REST_Y) }
}
/** The same, unrounded (see ballPath). */
export function highBallPath(p: number): { x: number; y: number } {
  const q = ((p % 2) + 2) % 2
  const u = q < 1 ? q : 2 - q
  return { x: SCORE_W * 2 + u * (HIGH_MAX_X - SCORE_W * 2), y: HIGH_REST_Y - 4 * u * (1 - u) * HIGH_REST_Y }
}
/** The high ball's limits, in dots: its top-left's lowest y (resting, still in the top row) and its rightmost x. */
export const HIGH_REST_Y = 2
export const HIGH_MAX_X = (COLUMNS - SCORE_W) * 2 - 2

/** One fan at one moment: its left column on the table, how many whole cell rows up (0..2), cheering, which way it looks. */
export type Pose = { column: number; lift: number; cheer: boolean; look: Side }
/** The fan club at one moment: the fans in their seats (at most MAX_FANS) and how many more there are. */
export type Crowd = { fans: Pose[]; more: number }

/**
 * Where each fan is at `now`: arriving drops in from the top row, seated bobs a cell up (each a beat after the one
 * beside it), leaving hops off to the left; all of them cheer while Claude's frog (the left) hops for a point it
 * won (star eyes, a quick hop a cell up), and sit still while the frogs sleep. Every move is by whole cells: a fan is
 * one cell row tall, and half a cell off would put see-through, eye and face colours in one cell (three colours).
 * Seated, bobbing and cheering they keep below the top row, the fly's.
 */
export function crowd(s: Show, now: number, high = false): Crowd {
  const shown = s.fans.slice(0, MAX_FANS)
  const more = fanCount(s) - shown.filter((f) => f.goneAt === null).length
  const cheering = outro(s, now) && s.endKind === 'win' && s.winner === CLAUDE
  const asleep = s.sleepAt !== null
  // the fans watch the ball: their eyes follow it while the rally runs (it is in cells here, its dots halved)
  const ballColumn = s.working && s.sleepAt === null ? (high ? highBallAt(s.p) : ballAt(s.p, COLUMNS, ROWS)).x / 2 : -1
  const fans = shown.map((f, k): Pose => {
    const column = fanColumn(k)
    const look: Side = ballColumn > column + FAN_W / 2 ? 'right' : 'left'
    if (f.goneAt !== null) {
      const t = Math.max(0, now - f.goneAt)
      const hop = Math.floor((t / T.leave) * 3) // three hops to the left, off the table
      return { column: column - 1 - hop, lift: hop % 2 === 0 ? 1 : 0, cheer: false, look: 'left' }
    }
    const t = now - f.at
    if (t >= 0 && t < T.arrive) return { column, lift: 2 - Math.floor((t / T.arrive) * 3), cheer: false, look }
    if (asleep) return { column, lift: 0, cheer: false, look: 'right' }
    if (cheering) return { column, lift: Math.floor(now / T.cheer + k) % 2 === 0 ? 1 : 0, cheer: true, look }
    const ph = (((now + k * (T.bob / 4)) % T.bob) + T.bob) % T.bob
    return { column, lift: ph < T.bob / 4 ? 1 : 0, cheer: false, look }
  })
  return { fans, more }
}

/**
 * A fan as quadrant pixels (half a cell wide, half a cell tall): the big frog made tiny, 6 wide and 2 tall, 3 x 1
 * cells. Black-dot eyes on top, to the side it looks (no whites: a white and a pupil over green would be three
 * colours in one cell), the brown mouth under them, no shirt. Cheering: star-yellow eyes and the mouth open black.
 * Each 2 x 2 block holds two colours, so every cell draws exactly.
 */
export const FAN: Readonly<Record<'left' | 'right' | 'cheer', readonly string[]>> = {
  left: ['KGGGKG', 'GGRRGG'],
  right: ['GKGGGK', 'GGRRGG'],
  cheer: ['GYGGYG', 'GGKKGG'],
}
const FAN_CELLS = { left: quadCells(FAN.left), right: quadCells(FAN.right), cheer: quadCells(FAN.cheer) }
const fanCells = (f: Pose): readonly Cell[] => FAN_CELLS[f.cheer ? 'cheer' : f.look]

/**
 * Claude's fans as tiny quadrant-pixel frogs laid over the table (the terminal's Raster and the desktop's Svg alike),
 * one cell row each, sitting on its bottom row `lift` rows up, with "+N" dimly right of the last seat. A fan covers
 * only plain table cells: the ball, the fly, the tongue, a froglet and the score stay on top.
 */
export function layFans(table: readonly Cell[], c: Crowd | undefined): Cell[] {
  const out = table.map((x) => [...x] as Cell)
  if (!c || (c.fans.length === 0 && c.more <= 0)) return out
  const plain = (i: number) => {
    const x = out[i]!
    return x[0] >= 0x2800 && x[0] <= 0x28ff && !ON_TOP.has(x[1])
  }
  for (const f of c.fans) {
    const row = ROWS - 1 - Math.max(0, Math.min(ROWS - 1, f.lift))
    fanCells(f).forEach((cell, i) => {
      const col = f.column + i
      if (col < 0 || col >= COLUMNS || cell[0] === 0x20) return
      const at = row * COLUMNS + col
      if (plain(at)) out[at] = [...cell] as Cell
    })
  }
  if (c.more > 0) {
    const text = '+' + Math.min(99, c.more)
    const left = fanColumn(MAX_FANS - 1) + FAN_W + 1
    ;[...text].forEach((ch, i) => {
      const at = (ROWS - 1) * COLUMNS + left + i
      if (at >= (ROWS - 1) * COLUMNS && plain(at)) out[at] = [ch.codePointAt(0)!, TABLE, 0x01000000]
    })
  }
  return out
}

/** Each side's number (capped at 99), or '' for both before the first point. */
export const scoreText = (sc: Score): { left: string; right: string } =>
  sc.left + sc.right > 0 ? { left: String(Math.min(99, sc.left)), right: String(Math.min(99, sc.right)) } : { left: '', right: '' }

/**
 * The score by its frogs, in red: Claude's number in the table's top-left corner, beside the left frog's head, and
 * the user's in the top-right corner beside the right frog's. The ball never flies that high at the ends, the bonk's
 * stars twinkle in the middle, and the fans' seats keep clear of those columns.
 */
export function withScore(table: readonly Cell[], sc: Score): Cell[] {
  const text = scoreText(sc)
  const out = table.map((c) => [...c] as Cell)
  const lay = (s: string, at: number) => [...s].forEach((ch, i) => (out[at + i] = [ch.codePointAt(0)!, SCORE, 0x01000000]))
  lay(text.left, 0)
  lay(text.right, COLUMNS - text.right.length)
  return out
}

/** The pictures at `now`, from the most pressing thing going on down to the plain rally; Claude's fans with them. */
export function frame(s: Show, now: number, o: FrameOptions = {}): Frame {
  const f = matchFrame(s, now, o)
  return s.fans.length > 0 ? { ...f, crowd: crowd(s, now, o.high) } : f
}

/** The bonk at `now` (`at` when it began): the froglets dash to the middle, see stars, and go back; no big frogs. */
export function bonkFrame(now: number, at: number): Frame {
  const t = now - at
  const meet = COLUMNS / 2 - 4 // the left froglet's column when they touch
  const k = t < T.dash ? t / T.dash : t < T.dash + T.bonk ? 1 : 1 - (t - T.dash - T.bonk) / T.back
  const lc = Math.round(k * meet)
  const rc = COLUMNS - 4 - lc
  const dizzy = t >= T.dash && t < T.dash + T.bonk
  const blank = new Canvas(COLUMNS, ROWS)
  blank.table()
  // seeing stars: the froglets keep their row, a row of stars twinkles in the cell row over their heads
  const ph = Math.floor(t / 200)
  if (dizzy) {
    blank.sprite(spriteCells(starsAbove(FROGLET, ph)), 4, lc, 0)
    blank.sprite(spriteCells(starsAbove(FROGLET, ph + 1), true), 4, rc, 0)
  } else {
    blank.sprite(spriteCells(FROGLET), 4, lc, 1)
    blank.sprite(spriteCells(FROGLET, true), 4, rc, 1)
  }
  if (dizzy) blank.put(COLUMNS / 2 - 1 + (Math.floor(t / 200) % 2), 0, [0x2736, STAR, 0x01000000]) // ✶
  const stars = (p: number) => (dizzy ? { stars: p } : {})
  return {
    left: frogCells(null, 'left'),
    table: blank.cells(),
    right: frogCells(null, 'right'),
    look: { left: null, right: null, ball: null, froglets: [{ column: lc, mirror: false, ...stars(ph) }, { column: rc, mirror: true, ...stars(ph + 1) }] },
  }
}

function matchFrame(s: Show, now: number, o: FrameOptions): Frame {
  const high = !!o.high
  const c = new Canvas(COLUMNS, ROWS)
  c.table()
  const b = high ? highBallAt(s.p) : ballAt(s.p, COLUMNS, ROWS)
  const restY = high ? HIGH_REST_Y : ROWS * 4 - 3
  let ballPos: Look['ball'] = null
  const ball = (x: number, y: number, exact?: { x: number; y: number }) => {
    const at = exact ? { ex: exact.x, ey: exact.y } : {}
    if (high) {
      const hx = Math.max(SCORE_W * 2, Math.min(HIGH_MAX_X, x))
      const hy = Math.min(HIGH_REST_Y, y)
      c.ball(hx, hy, BALL_HI)
      ballPos = { x: Math.round(hx), y: Math.round(hy), hi: true, ...at }
    } else {
      c.ball(x, y)
      ballPos = { x: Math.round(x), y: Math.round(y), ...at }
    }
  }
  // the three pictures, the frogs by name: the cells follow from the names, a letter or two laid over them
  const out = (l: FrogLook | null, r: FrogLook | null, over?: { left?: (x: Cell[]) => Cell[]; right?: (x: Cell[]) => Cell[] }, table?: Canvas, froglets: Look['froglets'] = []): Frame => {
    const lc = frogCells(l, 'left')
    const rc = frogCells(r, 'right')
    return {
      left: over?.left ? over.left(lc) : lc,
      table: (table ?? c).cells(),
      right: over?.right ? over.right(rc) : rc,
      look: { left: l, right: r, ball: table ? null : ballPos, froglets },
    }
  }

  const squish = (): Frame => {
    ball(s.sleepAt !== null ? s.sleepX : b.x, restY)
    const pose: PoseName = s.squishEndAt !== null ? 'up' : 'flat' // popping back up, or flat
    return out({ pose }, { pose })
  }

  if (o.squishFirst && squishing(s, now)) return squish()
  if (s.sleepAt !== null) {
    const t = now - s.sleepAt
    const k = Math.min(1, t / T.roll)
    ball(Math.min(COLUMNS * 2 - 2, s.sleepX + 8 * (1 - (1 - k) * (1 - k))), restY) // rolls on, slowing to a stop
    return out({ pose: 'sleep' }, { pose: 'sleep' }, { left: (x) => zzz(x, t), right: (x) => zzz(x, t + 600) })
  }
  if (outro(s, now)) {
    const t = now - s.endAt!
    ball(b.x, b.y) // frozen in mid-air
    if (s.endKind === 'shrug') return out({ pose: 'shrug' }, { pose: 'shrug' })
    const hop = t < T.hop
    return out(
      s.winner === 'left' && hop ? { pose: 'up', hop: true } : { pose: 'down' },
      s.winner === 'right' && hop ? { pose: 'up', hop: true } : { pose: 'down' },
    )
  }
  if (squishing(s, now)) return squish()
  if (s.waitAt !== null) {
    ball(COLUMNS - 1, restY) // resting mid-table
    const tap = Math.floor((now - s.waitAt) / 250) % 2 === 1
    return out({ pose: tap ? 'tap' : 'face' }, { pose: 'face' }) // Claude's frog (the left) taps its foot, waiting on you
  }
  if (within(s.bonkAt, now, BONK_MS)) return bonkFrame(now, s.bonkAt!)
  if (within(s.beanAt, now, BEAN_MS)) {
    const t = now - s.beanAt!
    const side = s.beanSide
    if (t < T.beanFly) {
      const k = t / T.beanFly
      const tx = side === 'left' ? 0 : COLUMNS * 2 - 2
      ball(b.x + (tx - b.x) * k, b.y + (0 - b.y) * k)
      return out({ pose: 'down' }, { pose: 'down' })
    }
    const down = t < T.beanFly + T.bean
    const hit: FrogLook = down ? { pose: 'down', flip: true, stars: Math.floor(t / 200) } : { pose: 'up' }
    ball(side === 'left' ? 2 : COLUMNS * 2 - 4, restY)
    return side === 'left' ? out(hit, { pose: 'down' }) : out({ pose: 'down' }, hit)
  }
  if (within(s.wakeAt, now, T.wake)) {
    ball(b.x, restY)
    return out({ pose: 'up' }, { pose: 'sleep' }, {
      left: (x) => letters(x, FROG_COLUMNS, 0, '   !    ', STAR),
      right: (x) => zzz(x, now - s.wakeAt!),
    })
  }

  // Nothing runs (rest): the frogs sit sad at the table, no ball; the band stays so a glance tells the session is idle.
  if (o.rest && atRest(s)) return out({ pose: 'sad' }, { pose: 'sad' })

  // The rally, with its extras: the fly and the yawns of a long turn.
  ball(b.x, b.y, high ? highBallPath(s.p) : ballPath(s.p, COLUMNS, ROWS))
  const sw = swings(s.p)
  let left: FrogLook = { pose: sw.left ? 'up' : 'down' }
  let right: FrogLook = { pose: sw.right ? 'up' : 'down' }
  const fl = flyOf(s, now)
  if (fl) {
    // busy with the fly, the snapper misses the ball
    const busy = layFly(c, fl)
    if (busy) {
      if (fl.side === 'left') left = busy
      else right = busy
    }
  }
  if (s.turnAt !== null && now - s.turnAt >= T.longTurn) {
    const since = now - s.turnAt - T.longTurn
    if (since % T.yawnEvery < T.yawn) {
      const who: Side = Math.floor(since / T.yawnEvery) % 2 === 0 ? 'left' : 'right'
      if (who === 'left' && !sw.left) left = { pose: 'yawn' }
      if (who === 'right' && !sw.right) right = { pose: 'yawn' }
    }
  }
  return out(left, right)
}


// ---- the desktop reel ----

/**
 * What the show is doing, as a key: it changes whenever the pictures take a turn no reel could foresee (an event,
 * the fly, a long turn starting, a reaction ending, a fan coming or going). The desktop band redraws when it changes.
 */
export const course = (s: Show, now: number, prefix: readonly unknown[] = []): string =>
  JSON.stringify([
    ...prefix,
    s.working, s.turnAt, s.sleepAt, s.endAt, s.endKind, s.winner, s.squishAt, s.squishEndAt, s.waitAt, s.bonkAt, s.beanAt, s.wakeAt, s.flyAt, s.fans,
    squishing(s, now), within(s.bonkAt, now, BONK_MS), within(s.beanAt, now, BEAN_MS), within(s.wakeAt, now, T.wake), outro(s, now),
    s.turnAt !== null && now - s.turnAt >= T.longTurn,
  ])

export const REEL_MS = 2000 // how far ahead a reel that does not loop is drawn
export const REEL_STEP = 66 // its frame time, the terminal's tick
/**
 * A reel is renewed this long before it runs out, so the next one is on screen before the band would hold on the
 * last frame for the round trip of a redraw.
 */
export const RENEW_MS = 300
/** Time to ask for the next reel: the show changed course, or the reel is about to run out. */
export const renewDue = (r: Reel, now: number, course: string): boolean => now >= r.until - RENEW_MS || course !== r.course

export type Timed = { frame: Frame; ms: number }
export type Reel = { frames: Timed[]; loop: boolean; until: number; course: string }
/**
 * How a reel is drawn beside its frames' options: `under` lays something under the match's table at reel time `t`
 * (a reel with one never loops: what it lays cannot be told ahead), `course` heads the reel's course key.
 */
export type ReelOptions = FrameOptions & { under?: (t: number, table: Cell[]) => Cell[]; course?: readonly unknown[] }

/**
 * The pictures from `now` on (the score by its frogs, the fans on the table), worked out ahead with the same step
 * and frame the terminal ticks through: one rally looped while nothing else goes on, else the next REEL_MS played
 * once (`until`: when it runs out).
 */
export function reel(s: Show, now: number, sc: Score = { left: 0, right: 0 }, o: ReelOptions = {}): Reel {
  const settled = s.fans.every((f) => f.goneAt === null && now - f.at >= T.arrive) // no fan coming or going
  const still = !!o.rest && atRest(s) && s.sleepAt === null && !squishing(s, now) && !outro(s, now) && settled // the sad frogs: one still
  if (still) {
    const f = frame(s, now, o)
    return { frames: [{ frame: { ...f, table: layFans(withScore(f.table, sc), f.crowd) }, ms: REEL_STEP }], loop: true, until: Infinity, course: course(s, now, o.course) }
  }
  const plain = !o.under && rallying(s, now) && s.flyAt === null && settled && !(s.turnAt !== null && now - s.turnAt + T.cycle >= T.longTurn)
  const span = plain ? T.cycle : REEL_MS
  const frames: Timed[] = []
  let st = { ...s, lastAt: now }
  for (let t = 0; t < span; t += REEL_STEP) {
    st = step(st, now + t)
    // a looped rally keeps the fly out: if one comes, the show changes course and the band redraws then
    const f = frame(plain ? { ...st, flyAt: null } : st, now + t, o)
    const table = o.under ? o.under(t, f.table) : f.table
    frames.push({ frame: { ...f, table: layFans(withScore(table, sc), f.crowd) }, ms: Math.min(REEL_STEP, span - t) })
  }
  return { frames, loop: plain, until: plain ? Infinity : now + span, course: course(s, now, o.course) }
}
