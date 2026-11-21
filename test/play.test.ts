import { expect, test } from 'claude-code/testing'

import { type Cell, Canvas, DEFAULT_COLOR } from '../hooks/pong'
import {
  LEFT_PADDLE_AT,
  P,
  PADDLE,
  PADDLE_MAX,
  PLAY_COLUMNS,
  PLAY_ROWS,
  RIGHT_PADDLE_AT,
  TABLE_AT,
  type Rally,
  advance,
  back,
  follow,
  gone,
  leave,
  newBand,
  newRally,
  playCells,
  playLook,
  pointer,
  restRuns,
  runs,
  showRuns,
  tick,
} from '../hooks/rally'
import { COLUMNS, FROG_COLUMNS, ROWS, T, frogCells } from '../hooks/show'

// The band's game, pure: the user's paddle (by the right frog) follows the pointer, Claude's (by the left) plays itself.
// The band is a game only while a pointer is on it (Band); otherwise it is the show.

/** The game `ms` on, a frame (40 ms) at a time as the surface runs it, with every event on the way. */
const run = (r: Rally, ms: number) => {
  const events: { kind: string; side: string }[] = []
  for (let t = 0; t < ms; t += 40) {
    const o = advance(r, Math.min(40, ms - t))
    r = o.rally
    events.push(...o.events)
  }
  return { rally: r, events }
}
/** A rally with the ball in flight, a player at the mouse: at (x, y) in dots, moving (vx, vy) dots a second. */
const flying = (o: Partial<Rally>): Rally => ({ ...newRally(7), serveIn: 0, away: null, ...o })
/** The paddle column's cells in the region (left or right) as one string of glyphs. */
const paddleGlyphs = (r: Rally, at: number) => {
  const cells = playCells(r)
  return Array.from({ length: PLAY_ROWS }, (_, row) => cells[row * PLAY_COLUMNS + at]!)
}

test('the play band covers both frogs, their paddles\' columns and the table: 42 x 3 cells', () => {
  expect(PLAY_COLUMNS).toBe(FROG_COLUMNS * 2 + COLUMNS + 2)
  expect(PLAY_ROWS).toBe(ROWS)
  expect(playCells(newRally()).length).toBe(PLAY_COLUMNS * PLAY_ROWS)
  expect([LEFT_PADDLE_AT, TABLE_AT, RIGHT_PADDLE_AT]).toEqual([8, 9, 33])
  // the runs put the same characters back, a row each
  const rows = runs(playCells(newRally()))
  expect(rows.length).toBe(PLAY_ROWS)
  for (const row of rows) expect([...row.map((x) => x.text).join('')].length).toBe(PLAY_COLUMNS)
})

test('the paddle is two brown pixels, one cell (a full block) or two half cells, following the pointer\'s row', () => {
  // without the fraction: whole cells, the pointer's row
  for (const row of [0, 1, 2]) {
    const r = follow(newRally(), row)
    expect(r.you).toBe(row * 2)
    const col = paddleGlyphs(r, RIGHT_PADDLE_AT)
    expect(col.map((c) => c[0])).toEqual([0, 1, 2].map((k) => (k === row ? 0x2588 : 0x20)))
    expect(col[row]![1]).toBe(PADDLE)
    expect(col[row]![2]).toBe(DEFAULT_COLOR)
  }
  // with it (a terminal that reports pixels): half-cell steps, centred on the pointer
  const r = follow(newRally(), 1, 1.0)
  expect(r.you).toBe(1)
  expect(paddleGlyphs(r, RIGHT_PADDLE_AT).map((c) => c[0])).toEqual([0x2584, 0x2580, 0x20])
  // clamped to the table, past its edges too
  expect(follow(newRally(), -3).you).toBe(0)
  expect(follow(newRally(), 9).you).toBe(PADDLE_MAX)
  expect(follow(newRally(), 2, 2.95).you).toBe(PADDLE_MAX)
  // Claude's paddle is the same brown, by the left frog
  expect(paddleGlyphs(newRally(), LEFT_PADDLE_AT).some((c) => c[1] === PADDLE && c[0] !== 0x20)).toBe(true)
})

test('the first serve goes to the user, after a short wait', () => {
  let r = newRally(3)
  r = run(r, P.serveWait - 40).rally
  expect(r.vx).toBe(0)
  r = run(r, 80).rally
  expect(r.vx).toBeGreaterThan(0) // toward the right frog, the user
})

test('a hit: the ball comes back faster, the hit point bends it, and the hitter raises its arms', () => {
  const at = (y: number, top: number) => {
    const r = flying({ x: 44, y, vx: 30, vy: 0, you: top })
    return advance(r, 120)
  }
  const mid = at(5, 2) // the ball at the paddle's middle (dots 4..7)
  expect(mid.events).toEqual([{ kind: 'hit', side: 'right' }])
  expect(mid.rally.vx).toBeLessThan(0)
  expect(Math.abs(Math.abs(mid.rally.vx) - 30 * P.speedUp)).toBeLessThan(1e-9)
  expect(Math.abs(mid.rally.vy)).toBeLessThan(1)
  expect(playLook(mid.rally, 'right')).toEqual({ pose: 'up' })
  expect(playLook(mid.rally, 'left')).toEqual({ pose: 'down' })
  // off the top edge it goes up, off the bottom edge down
  expect(at(3, 2).rally.vy).toBeLessThan(-3)
  expect(at(7, 2).rally.vy).toBeGreaterThan(3)
  // the speed is capped
  const fast = advance(flying({ x: 45, y: 5, vx: P.maxSpeed, vy: 0, you: 2 }), 60).rally
  expect(Math.abs(fast.vx)).toBe(P.maxSpeed)
  // the arms come down again
  expect(playLook(advance(mid.rally, P.hitPose + 40).rally, 'right')).toEqual({ pose: 'down' })
})

test('a miss is a point to the other frog: it hops, a pause, then the serve goes to whoever lost the point', () => {
  const r = flying({ x: 40, y: 1, vx: 30, vy: 0, you: PADDLE_MAX }) // the ball high, the user's paddle low
  const o = run(r, 440) // the ball goes past the paddle: x 40 to past 50 at 30 dots a second
  expect(o.events).toEqual([{ kind: 'point', side: 'left' }])
  expect(o.rally.score).toEqual({ claude: 1, you: 0 })
  expect(playLook(o.rally, 'left')).toEqual({ pose: 'up', hop: true })
  expect(o.rally.vx).toBe(0) // the pause
  const served = run(o.rally, P.pointWait + 40).rally
  expect(served.vx).toBeGreaterThan(0) // to the user, who lost it
  expect(playLook(served, 'left')).toEqual({ pose: 'down' }) // the hop is over
  // and the user's point the other way: Claude's paddle nowhere near
  const mine = run(flying({ x: 6, y: 10, vx: -40, vy: 0, claude: 0, aim: 0, lookIn: 10_000 }), 400)
  expect(mine.events).toEqual([{ kind: 'point', side: 'right' }])
  expect(mine.rally.score).toEqual({ claude: 0, you: 1 })
  expect(run(mine.rally, P.pointWait + 40).rally.vx).toBeLessThan(0) // to Claude
  // the score sits by each frog: Claude's top-left, the user's top-right
  const cells = playCells({ ...mine.rally, score: { claude: 3, you: 12 } })
  const ch = (i: number) => String.fromCodePoint(cells[TABLE_AT + i]![0])
  expect(ch(0)).toBe('3')
  expect(ch(COLUMNS - 2) + ch(COLUMNS - 1)).toBe('12')
})

test('the ball bounces off the table\'s top and bottom', () => {
  const up = advance(flying({ x: 20, y: 1, vx: 0.001, vy: -20 }), 200).rally
  expect(up.vy).toBeGreaterThan(0)
  expect(up.y).toBeGreaterThanOrEqual(0)
  const down = advance(flying({ x: 20, y: 9, vx: 0.001, vy: 20 }), 200).rally
  expect(down.vy).toBeLessThan(0)
  expect(down.y).toBeLessThanOrEqual(ROWS * 4 - 2)
})

test('Claude\'s paddle tracks the ball with a lag, at its own speed, and drifts home when the ball flies away', () => {
  // the ball coming at it low: the paddle goes down, not at once
  let r = flying({ x: 30, y: 10, vx: -20, vy: 0, claude: 0, aimErr: 0, lookIn: 0 })
  r = advance(r, 40).rally
  expect(r.claude).toBeGreaterThan(0)
  expect(r.claude).toBeLessThan(1) // a step at a time
  r = advance(r, 1000).rally
  expect(r.claude).toBeGreaterThan(PADDLE_MAX - 1)
  // the ball flying away: back to the middle
  r = advance({ ...r, x: 10, y: 10, vx: 20 }, 1500).rally
  expect(Math.abs(r.claude - PADDLE_MAX / 2)).toBeLessThan(0.01)
})

test('Claude returns most balls but can be beaten: about 5 in 6 against a player who tracks the ball', () => {
  let hits = 0
  let misses = 0
  for (let seed = 1; seed < 40; seed++) {
    let r = newRally(seed)
    for (let t = 0; t < 30_000; t += 40) {
      r = follow(r, 0, (r.y + 1) / 4) // the user keeps the paddle on the ball
      const o = advance(r, 40)
      r = o.rally
      for (const e of o.events) {
        if (e.kind === 'hit' && e.side === 'left') hits++
        if (e.kind === 'point' && e.side === 'right') misses++
      }
    }
  }
  const back = hits / (hits + misses)
  expect(back).toBeGreaterThan(0.7)
  expect(back).toBeLessThan(0.92)
})

test('the pointer overshooting the band does not stop the game: the paddle waits at the edge it left by, and points still count', () => {
  const r = leave(flying({ x: 20, y: 5, vx: 20, vy: 0 }), ROWS) // off the bottom, chasing a low ball
  expect(r.you).toBe(PADDLE_MAX)
  expect(r.away).toBe(0)
  expect(gone(r)).toBe(false)
  expect(leave(flying({}), -1).you).toBe(0) // off the top
  expect(leave(follow(flying({}), 1), 1).you).toBe(2) // off a side, or a surface that says the last row: it stays
  expect(leave(follow(flying({}), 1)).you).toBe(2)
  const on = advance(r, 500).rally
  expect(on.x).toBeGreaterThan(20) // the ball flies on
  expect(on.you).toBe(PADDLE_MAX) // and the paddle waits
  expect(on.away).toBe(500)
  // a ball past the waiting paddle is Claude's point, as with the pointer over the band
  const lost = run(leave(flying({ x: 40, y: 1, vx: 30, vy: 0, you: PADDLE_MAX }), ROWS), 440)
  expect(lost.events).toEqual([{ kind: 'point', side: 'left' }])
  expect(lost.rally.score).toEqual({ claude: 1, you: 0 })
  // back within the wait, by a move or by crossing the edge: the paddle is the user's, and the wait starts over
  const waited = run(r, P.awayWait - 200).rally
  expect(waited.you).toBe(PADDLE_MAX)
  expect(gone(waited)).toBe(false)
  for (const again of [follow(waited, 1), back(waited)]) {
    expect(again.away).toBe(null)
    expect(gone(run(again, P.awayWait).rally)).toBe(false)
    expect(leave(again, ROWS).away).toBe(0)
  }
  expect(back(flying({}))).toEqual(flying({})) // nothing to undo
})

test('a pointer that stays off the band for P.awayWait has left the game: the paddle waits where it left, then the game is gone', () => {
  const left = leave(flying({ x: 24, y: 5, vx: 0, vy: 0 }), -1)
  expect(gone(left)).toBe(false)
  const waiting = run(left, P.awayWait - 40).rally
  expect(waiting.you).toBe(0) // it waited at the edge it left by
  expect(gone(waiting)).toBe(false)
  const out = run(waiting, 80).rally
  expect(gone(out)).toBe(true)
  expect(out.you).toBe(0) // and does not play on by itself
  // the pointer back in time, by a move or by crossing the edge: the paddle is the user's, the wait starts over
  for (const again of [follow(waiting, 0), back(waiting)]) {
    expect(again.away).toBe(null)
    expect(gone(run(again, 5000).rally)).toBe(false)
  }
  // points always count in a game
  const miss = run(flying({ x: 40, y: 1, vx: 30, vy: 0, you: PADDLE_MAX }), 440)
  expect(miss.rally.score).toEqual({ claude: 1, you: 0 })
})

test("a frog's number is laid over the table wherever the ball is not, a stage's picture under the ball or not", () => {
  const under: Cell[] = Array.from({ length: COLUMNS * ROWS }, () => [0x2588, 0x123456, 0x654321])
  const cell = (cells: Cell[], row: number, col: number) => cells[row * PLAY_COLUMNS + TABLE_AT + col]!
  const r = { ...flying({ x: 30, y: 5, vx: 0.001, vy: 0 }), score: { claude: 3, you: 12 } }
  const cells = playCells(r, under)
  // the picture shows through the table's dots, the numbers sit on top of it
  expect(cell(cells, 1, 10)[0]).toBe(0x2588)
  expect(String.fromCodePoint(cell(cells, 0, 0)[0])).toBe('3')
  expect(String.fromCodePoint(cell(cells, 0, COLUMNS - 2)[0]) + String.fromCodePoint(cell(cells, 0, COLUMNS - 1)[0])).toBe('12')
  // a ball in the corner is not hidden by the number
  const ball = playCells({ ...r, x: 0, y: 0 }, under)
  expect(String.fromCodePoint(cell(ball, 0, 0)[0])).not.toBe('3')
  // with no picture under it the table is the plain dotted one
  expect(playCells(r, null)).toEqual(playCells(r))
})

const textOf = (rows: ReturnType<typeof runs>) => rows.map((row) => row.map((x) => x.text).join(''))
const SEEN = { type: 'move', y: 1 }
/** The band `ms` on, a frame (40 ms) at a time as the surface runs it (one step covers at most a second). */
const after = (b: ReturnType<typeof newBand>, ms: number) => {
  for (let t = 0; t < ms; t += 40) b = tick(b, Math.min(40, ms - t))
  return b
}

test('the show laid out as the band is: 42 columns, a blank column where each paddle goes', () => {
  const c = new Canvas(COLUMNS, ROWS)
  c.table()
  for (const rows of [restRuns(), showRuns(frogCells({ pose: 'down' }, 'left'), c.cells(), frogCells({ pose: 'down' }, 'right'))]) {
    const lines = textOf(rows)
    expect(lines.length).toBe(PLAY_ROWS)
    for (const line of lines) {
      const chars = [...line]
      expect(chars.length).toBe(PLAY_COLUMNS)
      expect(chars[LEFT_PADDLE_AT]).toBe(' ')
      expect(chars[RIGHT_PADDLE_AT]).toBe(' ')
    }
  }
})

test('a band at rest is the same band: no pointer, no game, nothing changes', () => {
  const b = newBand()
  expect(tick(b, 1000)).toBe(b)
  expect(tick(b, 60_000)).toBe(b)
  expect(pointer(b, { type: 'leave', y: 1 })).toBe(b)
})

test('a pointer crossing the band starts no game; one that stays P.joinWait does', () => {
  // in and out again before the wait
  let b = pointer(newBand(), { type: 'enter', y: 1 })
  b = tick(b, P.joinWait - 100)
  expect(b.r).toBe(null)
  b = pointer(b, { type: 'leave', y: 1 })
  b = tick(b, 1000)
  expect(b.r).toBe(null)
  expect(b.over).toBe(false)
  // staying: the wait counts from the first event over the band, moves do not restart it
  b = pointer(newBand(), { type: 'enter', y: 1 })
  b = tick(b, 200)
  b = pointer(b, { type: 'move', y: 2 })
  b = tick(b, 99)
  expect(b.r).toBe(null)
  b = tick(b, 2)
  expect(b.r).not.toBe(null)
  expect(b.games).toBe(1)
  expect(b.r!.you).toBe(PADDLE_MAX) // the paddle starts where the pointer is (row 2)
  expect(b.r!.away).toBe(null)
})

test('a game ends P.awayWait after the pointer leaves, back to the show with the score kept', () => {
  let b = pointer(newBand(1, { claude: 2, you: 5 }), SEEN)
  b = tick(b, P.joinWait + 10)
  expect(b.r).not.toBe(null)
  b = pointer(b, { type: 'leave', y: -1 })
  b = after(b, P.awayWait - 100)
  expect(b.r).not.toBe(null) // still a game, the paddle waits at the top
  expect(b.r!.you).toBe(0)
  // back in time: the game goes on
  const back = pointer(b, { type: 'enter', y: 1 })
  expect(after(back, P.awayWait).r).not.toBe(null)
  // not back: the show again, the score kept
  const ended = after(b, 200)
  expect(ended.r).toBe(null)
  expect(ended.over).toBe(false)
  expect(ended.score.claude + ended.score.you).toBeGreaterThanOrEqual(7)
  expect(ended.score.claude).toBeGreaterThanOrEqual(2)
  expect(ended.score.you).toBeGreaterThanOrEqual(5)
})

test('a pointer parked on the band counts as gone after P.stillWait, then P.awayWait; a move keeps it', () => {
  let b = tick(pointer(newBand(), SEEN), P.joinWait + 10)
  expect(b.r).not.toBe(null)
  const frames = (n: number) => {
    for (let i = 0; i < n; i++) b = tick(b, 40)
  }
  frames(Math.floor(P.stillWait / 40) - 2)
  expect(b.r!.away).toBe(null)
  frames(4)
  expect(b.r).not.toBe(null)
  expect(b.r!.away).not.toBe(null) // it has left, the wait runs
  frames(Math.ceil(P.awayWait / 40) + 1)
  expect(b.r).toBe(null)
  // a pointer that keeps moving holds the game as long as it likes
  b = tick(pointer(newBand(), SEEN), P.joinWait + 10)
  for (let i = 0; i < 40; i++) {
    b = pointer(b, { type: 'move', y: i % 3 })
    for (let k = 0; k < 125; k++) b = tick(b, 40) // 5 s a round
  }
  expect(b.r).not.toBe(null)
  expect(b.r!.away).toBe(null)
})

test('a new game is a new game: its own seed, and the score carries in', () => {
  let b = tick(pointer(newBand(4, { claude: 1, you: 1 }), SEEN), P.joinWait + 10)
  const first = b.r!
  expect(first.score).toEqual({ claude: 1, you: 1 })
  b = after(pointer(b, { type: 'leave', y: -1 }), P.awayWait + 40)
  expect(b.r).toBe(null)
  b = tick(pointer(b, SEEN), P.joinWait + 10)
  expect(b.games).toBe(2)
  expect(b.r!.seed).not.toBe(first.seed)
  expect(b.r!.score.claude).toBeGreaterThanOrEqual(1)
})

test('a hop lasts as long as the watch mode\'s', () => {
  const r = { ...newRally(), point: { side: 'right' as const, ago: T.hop - 1 } }
  expect(playLook(r, 'right').hop).toBe(true)
  expect(playLook({ ...r, point: { side: 'right', ago: T.hop } }, 'right').hop).toBe(undefined)
})
