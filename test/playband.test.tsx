import { expect, mock, test } from 'claude-code/testing'
import type { MockClock } from 'claude-code/testing'

import { PLUGIN } from '../hooks/game'
import { PLAY_OFF_TEXT, PLAY_ON_TEXT } from '../hooks/playmode'
import { LEFT_PADDLE_AT, PLAY_COLUMNS, PLAY_ROWS, RIGHT_PADDLE_AT, TABLE_AT } from '../hooks/rally'
import { COLUMNS } from '../hooks/show'

// Play mode through the engine: /frong, the band as a Client on the terminal and the desktop app, the pointer, the
// game's clock, its points reaching the hooks, and the fallback when the game fails. Whichever stage this build draws.

const SURFACES = ['terminal', 'desktop'] as const
const BAND = { plugin: PLUGIN, component: 'AbovePrompt', requestId: 'band', props: { hasSurvey: false, isCollapsed: false, bodyColumns: 100 } } as const
const BROWN = '#a0692f'

async function setup($: any, on: any, env: Record<string, string> = {}): Promise<MockClock> {
  const clock = mock.clock(on, { now: 10_000 })
  on('session.id', () => ({ value: 's1' }))
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('turn.start', (_: unknown, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('command.register', (_: unknown, e: any) => ({ value: { command: e.name } }))
  on('env.get', (_: unknown, e: any) => ({ value: env[e.name] }))
  on('ui.log', () => ({ value: undefined }))
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  return clock
}
const frong = ($: any, args = '') => $.command.run({ command: 'frong', args })

/** What the game's module drew, as rows of [glyph, colour] per cell. */
async function grid(ui: any): Promise<[string, string | undefined][][]> {
  const tree: any = await ui.drawn({ in: 'play' })
  return tree.children.map((row: any) => {
    const out: [string, string | undefined][] = []
    for (const run of row.children) for (const ch of [...run.children.join('')]) out.push([ch, run.props?.color])
    return out
  })
}
const column = (g: [string, string | undefined][][], at: number) => g.map((row) => row[at]!)
const paddle = (g: [string, string | undefined][][], at: number) => column(g, at).map(([ch, c]) => (ch !== ' ' && c === BROWN ? ch : '.')).join('')

test('/frong toggles play mode, off by default, and says how to play', async ($, on) => {
  await setup($, on)
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect(await ui.find({ type: 'Client' } as any)).toBeUndefined() // off: no turn, no band
    await ui.unmount()
  }
  expect((await frong($)).text).toBe(PLAY_ON_TEXT)
  expect((await frong($)).text).toBe(PLAY_OFF_TEXT)
  expect((await frong($, 'on')).text).toBe(PLAY_ON_TEXT)
  expect((await frong($, 'on')).text).toBe(PLAY_ON_TEXT)
  expect((await frong($, 'off')).text).toBe(PLAY_OFF_TEXT)
  expect(PLAY_ON_TEXT.split('\n').length).toBe(1)
})

test('play on: the band is there between turns, one Client over both frogs and the table, on the terminal and the desktop', async ($, on) => {
  await setup($, on)
  await frong($)
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...BAND, surface })
    const c: any = await ui.find({ type: 'Client' } as any)
    expect(c?.key).toBe('play')
    expect(c.props.width).toBe(PLAY_COLUMNS)
    expect(c.props.height).toBe(PLAY_ROWS)
    const g = await grid(ui)
    expect(g.length).toBe(PLAY_ROWS)
    for (const row of g) expect(row.length).toBe(PLAY_COLUMNS)
    expect(g.flat().some(([, col]) => col === '#4e9a3a')).toBe(true) // the frogs' green
    expect(paddle(g, LEFT_PADDLE_AT)).toBe('.█.') // both paddles start in the middle
    expect(paddle(g, RIGHT_PADDLE_AT)).toBe('.█.')
    expect(column(g, TABLE_AT)[0]![0]).toBe('0') // the play score by each frog
    expect(column(g, TABLE_AT + COLUMNS - 1)[0]![0]).toBe('0')
    await ui.unmount()
  }
  // a survey takes the band, as ever
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal', props: { ...BAND.props, hasSurvey: true } })
  expect(await ui.find({ type: 'Client' } as any)).toBeUndefined()
  await ui.unmount()
})

test('the user\'s paddle (by the right frog) follows the pointer\'s row (hover moves, no button), anywhere over the band, clamped', async ($, on) => {
  await setup($, on)
  await frong($)
  for (const surface of SURFACES) {
    const ui: any = await $.ui.mount({ ...BAND, surface })
    await ui.pointer({ type: 'move', x: 20, y: 0, in: 'play' }) // a hover move: no button
    expect(paddle(await grid(ui), RIGHT_PADDLE_AT)).toBe('█..')
    await ui.pointer({ type: 'move', x: 3, y: 2, in: 'play' }) // anywhere over the band counts, the frogs too
    expect(paddle(await grid(ui), RIGHT_PADDLE_AT)).toBe('..█')
    // (the kit reports whole cells only, as it says; the half-cell steps of e.fine are in test/play.test.ts)
    await ui.pointer({ type: 'move', x: 30, y: 1, in: 'play' })
    expect(paddle(await grid(ui), RIGHT_PADDLE_AT)).toBe('.█.')
    await ui.pointer({ type: 'move', x: 30, y: 7, in: 'play' }) // held past the edge
    expect(paddle(await grid(ui), RIGHT_PADDLE_AT)).toBe('..█')
    await ui.unmount()
  }
})

test('on the game\'s own clock the ball flies, Claude\'s paddle plays, and a point reaches the hooks and stays for the session', async ($, on) => {
  await setup($, on)
  await frong($)
  const ui: any = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const before = JSON.stringify(await grid(ui))
  await ui.advance(1600) // the serve
  expect(JSON.stringify(await grid(ui))).not.toBe(before)
  // the user's paddle parked at the top: sooner or later a ball gets past it, or past Claude's
  await ui.pointer({ type: 'move', x: 20, y: 0, in: 'play' })
  const lefts = new Set<string>()
  let scored = ''
  for (let i = 0; i < 60; i++) {
    await ui.advance(250)
    const g = await grid(ui)
    lefts.add(paddle(g, LEFT_PADDLE_AT))
    const l = g[0]![TABLE_AT]![0]
    const r = g[0]![TABLE_AT + COLUMNS - 1]![0]
    if (l !== '0' || r !== '0') scored = l + ':' + r
  }
  // (scored is the score at the end of the 15 s)
  expect(scored).not.toBe('')
  expect(lefts.size).toBeGreaterThan(1) // Claude's paddle moved
  await ui.unmount()
  // the band drawn again (a new instance) starts from the session's play score
  const again: any = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const g = await grid(again)
  expect(g[0]![TABLE_AT]![0] + ':' + g[0]![TABLE_AT + COLUMNS - 1]![0]).toBe(scored)
  await again.unmount()
})

test('the game never stops: past the band\'s edge the paddle waits 2 s, then the frog plays by itself, and the pointer takes the paddle back', async ($, on) => {
  await setup($, on)
  await frong($)
  for (const surface of SURFACES) {
    const ui: any = await $.ui.mount({ ...BAND, surface })
    const tableOf = (g: [string, string | undefined][][]) => g.map((row) => row.slice(TABLE_AT, TABLE_AT + COLUMNS).map(([ch]) => ch).join('')).join('\n')
    const scoreOf = (g: [string, string | undefined][][]) => g[0]![TABLE_AT]![0] + g[0]![TABLE_AT + COLUMNS - 1]![0]
    /** The band over `ms`, looked at 4 times a second: the tables and the user's paddles seen, and whether the score moved. */
    const watch = async (ms: number) => {
      const tables = new Set<string>()
      const paddles = new Set<string>()
      const scores = new Set<string>()
      for (let t = 0; t < ms; t += 250) {
        await ui.advance(250)
        const g = await grid(ui)
        tables.add(tableOf(g))
        paddles.add(paddle(g, RIGHT_PADDLE_AT))
        if (/^\d\d$/.test(scoreOf(g))) scores.add(scoreOf(g)) // (the ball may fly over a corner)
      }
      return { tables, paddles, counted: scores.size > 1 }
    }
    await ui.pointer({ type: 'move', x: 20, y: 2, in: 'play' })
    await ui.pointer({ type: 'leave', x: 20, y: 3, in: 'play' }) // past the bottom edge
    expect(paddle(await grid(ui), RIGHT_PADDLE_AT)).toBe('..█') // the paddle waits at the bottom
    const waiting = await watch(1750)
    expect([...waiting.paddles]).toEqual(['..█'])
    expect(waiting.tables.size).toBeGreaterThan(1) // the serve came: the game is on
    // the pointer stays away: the user's frog plays by itself, the ball keeps flying, and nothing is counted
    const alone = await watch(20_000)
    expect(alone.paddles.size).toBeGreaterThan(1)
    expect(alone.tables.size).toBeGreaterThan(20)
    expect(alone.counted).toBe(false)
    // a move takes the paddle, and it stays where the pointer is while the game goes on
    await ui.pointer({ type: 'move', x: 20, y: 0, in: 'play' })
    expect(paddle(await grid(ui), RIGHT_PADDLE_AT)).toBe('█..')
    const mine = await watch(2000)
    expect([...mine.paddles]).toEqual(['█..'])
    expect(mine.tables.size).toBeGreaterThan(3)
    // away again, then back across the edge without a move: the paddle is the user's from where the frog left it
    await ui.pointer({ type: 'leave', x: 20, y: -1, in: 'play' })
    await watch(4000)
    await ui.pointer({ type: 'enter', x: 20, y: 1, in: 'play' })
    const held = paddle(await grid(ui), RIGHT_PADDLE_AT)
    const back = await watch(2000)
    expect([...back.paddles]).toEqual([held])
    expect(back.tables.size).toBeGreaterThan(3)
    await ui.unmount()
  }
})

test('the play score is its own: a turn\'s point does not move it, and play off brings the watch band back as it was', async ($, on) => {
  const clock = await setup($, on)
  await frong($)
  await $.turn.start({ text: 'hi', turnId: 't1' } as any)
  await clock.advance(400)
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: '', durationMs: 1, isAborted: false } as any)
  const ui: any = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const g = await grid(ui)
  expect(g[0]![TABLE_AT]![0] + g[0]![TABLE_AT + COLUMNS - 1]![0]).toBe('00')
  await ui.unmount()
  await frong($) // off
  await $.turn.start({ text: 'hi', turnId: 't2' } as any)
  await clock.advance(300)
  const watch: any = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await watch.find({ type: 'Client' } as any)).toBeUndefined()
  expect(await watch.find({ type: 'Raster', key: 'frogL' } as any)).toBeDefined()
  await watch.unmount()
})

test('a game that fails on a surface turns play mode off, and the normal band comes back', async ($, on) => {
  await setup($, on, { FRING_FRONG_PLAY_FAULT: '1' })
  for (const surface of SURFACES) {
    expect((await frong($, 'on')).text).toBe(PLAY_ON_TEXT)
    const failed = await $.ui.mount({ ...BAND, surface }).then(
      (ui: any) => ui.drawn({ in: 'play' }).then(() => 'drawn', () => 'fault'),
      () => 'fault',
    )
    expect(failed).toBe('fault')
    const ui = await $.ui.mount({ ...BAND, surface })
    expect(await ui.find({ type: 'Client' } as any)).toBeUndefined()
    await ui.unmount()
    expect((await frong($)).text).toBe(PLAY_ON_TEXT) // it was off
    await frong($, 'off')
  }
})
