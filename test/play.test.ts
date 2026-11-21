import { expect, test } from 'claude-code/testing'

import { DEFAULT_COLOR } from '../hooks/pong'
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
  follow,
  newRally,
  pause,
  playCells,
  playLook,
  runs,
} from '../hooks/rally'
import { COLUMNS, FROG_COLUMNS, ROWS, T } from '../hooks/show'

// Play mode's game, pure: the user's paddle (by the right frog) follows the pointer, Claude's (by the left) plays itself.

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
/** A rally with the ball in flight: at (x, y) in dots, moving (vx, vy) dots a second. */
const flying = (o: Partial<Rally>): Rally => ({ ...newRally(7), serveIn: 0, ...o })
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

test('the pointer leaving the band pauses the game; coming back goes on', () => {
  const r = pause(flying({ x: 20, y: 5, vx: 20, vy: 0 }))
  expect(advance(r, 500).rally).toBe(r)
  const back = follow(r, 1)
  expect(back.paused).toBe(false)
  expect(advance(back, 500).rally.x).toBeGreaterThan(20)
})

test('a hop lasts as long as the watch mode\'s', () => {
  const r = { ...newRally(), point: { side: 'right' as const, ago: T.hop - 1 } }
  expect(playLook(r, 'right').hop).toBe(true)
  expect(playLook({ ...r, point: { side: 'right', ago: T.hop } }, 'right').hop).toBe(undefined)
})
