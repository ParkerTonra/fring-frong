import { expect, mock, test } from 'claude-code/testing'
import type { MockClock } from 'claude-code/testing'

import { PLUGIN } from '../hooks/game'
import { LEFT_PADDLE_AT, PLAY_COLUMNS, PLAY_ROWS, RIGHT_PADDLE_AT, TABLE_AT } from '../hooks/rally'
import { COLUMNS } from '../hooks/show'

// The band as a game through the engine: no command at all; the band as a Client on the terminal while it shows (the
// desktop app only ever gets the drawn Svg frogs), the show it draws until the pointer stays over it, the pointer, the
// game's clock, its points reaching the hooks, and the fallback when the game fails. Whichever stage this build draws.
// Both builds have a band at rest (the public one: the sad frogs; the music add-on's: the frogs by the meter); only the music add-on's starts a game there.

const registered: string[] = []
const logs: string[] = []
const BAND = { plugin: PLUGIN, component: 'AbovePrompt', requestId: 'band', props: { hasSurvey: false, isCollapsed: false, bodyColumns: 100 } } as const
const BROWN = '#a0692f'

async function setup($: any, on: any, env: Record<string, string> = {}): Promise<MockClock> {
  const clock = mock.clock(on, { now: 10_000 })
  on('session.id', () => ({ value: 's1' }))
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('turn.start', (_: unknown, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('command.register', (_: unknown, e: any) => {
    registered.push(e.name)
    return { value: { command: e.name } }
  })
  on('env.get', (_: unknown, e: any) => ({ value: env[e.name] }))
  on('ui.log', (_: unknown, e: any) => {
    logs.push(JSON.stringify(e))
    return { value: undefined }
  })
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  return clock
}
/** Whether this build's band shows with no turn running (both do). */
async function bandAtRest($: any, surface: 'terminal' | 'desktop' = 'terminal'): Promise<boolean> {
  const ui = await $.ui.mount({ ...BAND, surface })
  const there = (await ui.find({ type: 'Client' } as any)) !== undefined || (await ui.find({ type: 'Svg' } as any)) !== undefined || (await ui.find({ type: 'Raster' } as any)) !== undefined
  await ui.unmount()
  return there
}
/** A turn running, as the band's show wants it (the match is on). */
const working = async ($: any, clock: MockClock) => {
  await $.turn.start({ text: 'hi', turnId: 't1' } as any)
  await clock.advance(300)
}
/** The pointer on the band, long enough to start a game (it has to stay P.joinWait). */
const join = async (ui: any, y = 1) => {
  await ui.pointer({ type: 'move', x: 20, y, in: 'play' })
  await ui.advance(340)
}
const BLANK = '...'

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

test('no slash command: nothing is registered; while Claude works the terminal band is the game, the desktop app\'s the drawn frogs (an Svg flipbook, no Client)', async ($, on) => {
  registered.length = 0
  const clock = await setup($, on)
  expect(registered).toEqual([])
  await working($, clock)
  const term = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(((await term.find({ type: 'Client' } as any)) as any)?.key).toBe('play')
  expect(await term.find({ type: 'Svg' } as any)).toBeUndefined()
  await term.unmount()
  const desk = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await desk.find({ type: 'Client' } as any)).toBeUndefined()
  const svg: any = await desk.find({ type: 'Svg' } as any)
  expect(svg?.props.source.startsWith('<svg')).toBe(true)
  expect(svg?.props.isInteractive).toBeUndefined() // an image the app plays by itself (a sandboxed frame reloads on every draw)
  // a second draw while the reel holds keeps the same source, so the picture does not start over
  await desk.unmount()
  const desk2 = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const again: any = await desk2.find({ type: 'Svg' } as any)
  expect(again?.props.source).toBe(svg?.props.source)
  await desk2.unmount()
})

test('the band is one Client over both frogs and the table; with no match on (where it shows at rest) it draws the stage\'s own picture (no paddles) until a pointer stays', async ($, on) => {
  const clock = await setup($, on)
  const atRest = await bandAtRest($)
  if (!atRest) await working($, clock)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const c: any = await ui.find({ type: 'Client' } as any)
  expect(c?.key).toBe('play')
  expect(c.props.width).toBe(PLAY_COLUMNS)
  expect(c.props.height).toBe(PLAY_ROWS)
  await ui.advance(200) // the band asks for the picture and gets it
  const g = await grid(ui)
  expect(g.length).toBe(PLAY_ROWS)
  for (const row of g) expect(row.length).toBe(PLAY_COLUMNS)
  expect(g.flat().some(([, col]) => col === '#4e9a3a')).toBe(true) // the frogs' green
  if (atRest) {
    expect(paddle(g, LEFT_PADDLE_AT)).toBe(BLANK) // the show has no paddles
    expect(paddle(g, RIGHT_PADDLE_AT)).toBe(BLANK)
  }
  await ui.unmount()
  // a survey takes the band, as ever
  const sv = await $.ui.mount({ ...BAND, surface: 'terminal', props: { ...BAND.props, hasSurvey: true } })
  expect(await sv.find({ type: 'Client' } as any)).toBeUndefined()
  await sv.unmount()
})

test('while Claude works the match is the game, played by both frogs until the person takes the paddle; nobody\'s points count', async ($, on) => {
  const clock = await setup($, on)
  await working($, clock)
  const ui: any = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const tables = new Set<string>()
  const rights = new Set<string>()
  for (let i = 0; i < 40; i++) {
    await clock.advance(250) // the hooks' clock, which the show is worked out at
    await ui.advance(250)
    const g = await grid(ui)
    expect(paddle(g, LEFT_PADDLE_AT)).not.toBe(BLANK) // both paddles are there: it is the game
    rights.add(paddle(g, RIGHT_PADDLE_AT))
    tables.add(g.map((row) => row.slice(TABLE_AT, TABLE_AT + COLUMNS).map(([ch]) => ch).join('')).join('\n'))
    const l = g[0]![TABLE_AT]![0]
    const r = g[0]![TABLE_AT + COLUMNS - 1]![0]
    if (/^\d$/.test(l)) expect(l).toBe('0')
    if (/^\d$/.test(r)) expect(r).toBe('0')
  }
  expect(tables.size).toBeGreaterThan(5) // the ball flies
  expect(rights.size).toBeGreaterThan(1) // the right frog plays by itself
  // the person takes the paddle in that same rally
  await ui.pointer({ type: 'move', x: 20, y: 0, in: 'play' })
  await ui.advance(340)
  expect(paddle(await grid(ui), RIGHT_PADDLE_AT)).toBe('█..')
  await ui.pointer({ type: 'move', x: 20, y: 2, in: 'play' })
  expect(paddle(await grid(ui), RIGHT_PADDLE_AT)).toBe('..█')
  // and hands it back: gone 2 s, the right frog plays on by itself and the match goes on
  await ui.pointer({ type: 'leave', x: 20, y: -1, in: 'play' })
  const back = new Set<string>()
  for (let i = 0; i < 24; i++) {
    await clock.advance(250)
    await ui.advance(250)
    back.add(paddle(await grid(ui), RIGHT_PADDLE_AT))
  }
  expect(back.has(BLANK)).toBe(false)
  expect(back.size).toBeGreaterThan(1)
  await ui.unmount()
})

test('with no match on, where the band shows at rest, the pointer staying on the band starts the game: the user\'s paddle (by the right frog) follows its row (hover moves, no button), clamped', async ($, on) => {
  await setup($, on)
  if (PLUGIN === 'fring-frong') return // the public build: between turns the sad frogs, no game (its own test below)
  {
    const ui: any = await $.ui.mount({ ...BAND, surface: 'terminal' })
    await ui.advance(200)
    expect(paddle(await grid(ui), RIGHT_PADDLE_AT)).toBe(BLANK)
    await ui.pointer({ type: 'move', x: 20, y: 0, in: 'play' }) // a hover move: no button
    await ui.advance(200)
    expect(paddle(await grid(ui), RIGHT_PADDLE_AT)).toBe(BLANK) // not yet: a pointer crossing starts no game
    await ui.advance(140)
    expect(paddle(await grid(ui), RIGHT_PADDLE_AT)).toBe('█..') // the game, the paddle where the pointer is
    expect(paddle(await grid(ui), LEFT_PADDLE_AT)).toContain('█') // Claude's too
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

test('with no match on, a pointer only crossing the band starts no game', async ($, on) => {
  await setup($, on)
  if (PLUGIN === 'fring-frong') return // the public build: between turns the sad frogs, no game (its own test below)
  const ui: any = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.pointer({ type: 'enter', x: 20, y: 1, in: 'play' })
  await ui.advance(150)
  await ui.pointer({ type: 'leave', x: 20, y: 3, in: 'play' })
  await ui.advance(1500)
  expect(paddle(await grid(ui), RIGHT_PADDLE_AT)).toBe(BLANK)
  await ui.unmount()
})

test('with no agent thinking, where the band shows at rest, bringing the mouse onto it still starts pong', async ($, on) => {
  await setup($, on)
  if (PLUGIN === 'fring-frong') return // the public build: between turns the sad frogs, no game (its own test below)
  const ui: any = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.advance(200)
  expect(paddle(await grid(ui), RIGHT_PADDLE_AT)).toBe(BLANK)
  await join(ui, 2)
  expect(paddle(await grid(ui), RIGHT_PADDLE_AT)).toBe('..█')
  await ui.unmount()
})

test('on the game\'s own clock the ball flies, Claude\'s paddle plays, and its points stay off the digits', async ($, on) => {
  const clock = await setup($, on)
  await working($, clock)
  const ui: any = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await join(ui, 0)
  const before = JSON.stringify(await grid(ui))
  await ui.advance(1600) // the serve
  expect(JSON.stringify(await grid(ui))).not.toBe(before)
  // the user's paddle parked at the top (the pointer moving a little, as a held mouse does): sooner or later a ball gets past it
  const lefts = new Set<string>()
  let digits = ''
  for (let i = 0; i < 60; i++) {
    await ui.pointer({ type: 'move', x: 20, y: 0, in: 'play' })
    await ui.advance(250)
    const g = await grid(ui)
    lefts.add(paddle(g, LEFT_PADDLE_AT))
    const l = g[0]![TABLE_AT]![0]
    const r = g[0]![TABLE_AT + COLUMNS - 1]![0]
    if (/^\d$/.test(l) || /^\d$/.test(r)) digits = l + ':' + r
  }
  expect(digits).toBe('') // the game's own points are not on screen: the digits are the turn score, and no turn has scored
  expect(lefts.size).toBeGreaterThan(1) // Claude's paddle moved
  await ui.unmount()
})

test('with no match on the game ends when the pointer is gone: 2 s after it left, or 10 s parked; then the show again; a moving pointer holds it', async ($, on) => {
  await setup($, on)
  if (PLUGIN === 'fring-frong') return // the public build: between turns the sad frogs, no game (its own test below)
  {
    const ui: any = await $.ui.mount({ ...BAND, surface: 'terminal' })
    const tableOf = (g: [string, string | undefined][][]) => g.map((row) => row.slice(TABLE_AT, TABLE_AT + COLUMNS).map(([ch]) => ch).join('')).join('\n')
    /** The band over `ms`, looked at 4 times a second: the user's paddles and the tables seen. */
    const watch = async (ms: number) => {
      const tables = new Set<string>()
      const paddles = new Set<string>()
      for (let t = 0; t < ms; t += 250) {
        await ui.advance(250)
        const g = await grid(ui)
        tables.add(tableOf(g))
        paddles.add(paddle(g, RIGHT_PADDLE_AT))
      }
      return { tables, paddles }
    }
    await join(ui, 2)
    await ui.pointer({ type: 'leave', x: 20, y: 3, in: 'play' }) // past the bottom edge
    expect(paddle(await grid(ui), RIGHT_PADDLE_AT)).toBe('..█') // the paddle waits at the bottom
    const waiting = await watch(1500)
    expect([...waiting.paddles]).toEqual(['..█'])
    expect(waiting.tables.size).toBeGreaterThan(1) // the game goes on
    await watch(750) // 2 s since it left
    expect(paddle(await grid(ui), RIGHT_PADDLE_AT)).toBe(BLANK) // the show again
    // back on the band, it is a game again, and a pointer that moves now and then holds it
    await join(ui, 0)
    expect(paddle(await grid(ui), RIGHT_PADDLE_AT)).toBe('█..')
    for (let i = 0; i < 6; i++) {
      await watch(4000)
      await ui.pointer({ type: 'move', x: 20, y: i % 2, in: 'play' })
    }
    expect(paddle(await grid(ui), RIGHT_PADDLE_AT)).not.toBe(BLANK) // 24 s on, still a game
    // parked: 10 s, then the 2 s wait
    const parked = await watch(9000)
    expect(parked.paddles.has(BLANK)).toBe(false)
    await watch(3500)
    expect(paddle(await grid(ui), RIGHT_PADDLE_AT)).toBe(BLANK)
    await ui.unmount()
  }
})

test('during the game the digits are the turn score: a turn\'s point shows, the game\'s own points never do', async ($, on) => {
  const clock = await setup($, on)
  await $.turn.start({ text: 'hi', turnId: 't1' } as any)
  await clock.advance(400)
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: '', durationMs: 1, isAborted: false } as any)
  await clock.advance(3000)
  await working($, clock)
  const ui: any = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await join(ui)
  const digits = async () => {
    const g = await grid(ui)
    return (g[0]![TABLE_AT]![0] + g[0]![TABLE_AT + COLUMNS - 1]![0]).replace(/\s/g, '')
  }
  const first = await digits()
  expect(first).toMatch(/^[01]{1,2}$/) // one point to a frog: 1 and 0, in the corners
  expect([...first].reduce((n, c) => n + Number(c), 0)).toBe(1)
  for (let i = 0; i < 40; i++) {
    await ui.pointer({ type: 'move', x: 20, y: 0, in: 'play' })
    await ui.advance(250)
  }
  expect(await digits()).toBe(first) // the game played on, the digits stayed
  await ui.unmount()
})

test('the fly gag shows in the game picture when the show has one, and only then', async ($, on) => {
  const clock = await setup($, on)
  await working($, clock)
  const ui: any = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const FLY = '#b8b8b8'
  const flies = async () => (await grid(ui)).flat().filter(([ch, c]) => c === FLY && ch !== ' ').length
  expect(await flies()).toBe(0) // a rally with no fly
  let seen = 0
  for (let i = 0; i < 4000 && !seen; i++) {
    await clock.advance(100)
    await ui.advance(100)
    seen = await flies()
  }
  expect(seen).toBeGreaterThan(0) // the fly came in the game's picture
  for (let i = 0; i < 40; i++) await ui.advance(100) // and goes again
  await clock.advance(4000)
  await ui.advance(100)
  await ui.unmount()
})

test('a game that fails on the terminal sends the band back to its Rasters for the session, said once; the desktop app keeps its drawn frogs', async ($, on) => {
  logs.length = 0
  const clock = await setup($, on, { FRING_FRONG_PLAY_FAULT: '1' })
  await working($, clock)
  const failed = await $.ui.mount({ ...BAND, surface: 'terminal' }).then(
    (ui: any) => ui.drawn({ in: 'play' }).then(() => 'drawn', () => 'fault'),
    () => 'fault',
  )
  expect(failed).toBe('fault')
  for (let i = 0; i < 2; i++) {
    const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
    expect(await ui.find({ type: 'Client' } as any)).toBeUndefined()
    expect(await ui.find({ type: 'Raster', key: 'frogL' } as any)).toBeDefined()
    await ui.unmount()
  }
  expect(logs.filter((l) => l.includes('Fring Frong')).length).toBe(1)
  const desk = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await desk.find({ type: 'Client' } as any)).toBeUndefined()
  expect(await desk.find({ type: 'Svg' } as any)).toBeDefined()
  await desk.unmount()
})

test('on the desktop app the band is only ever the drawn frogs: no Client while Claude works or after, and the pointer plays nothing', async ($, on) => {
  const clock = await setup($, on)
  await working($, clock)
  for (let i = 0; i < 6; i++) {
    await clock.advance(500)
    const ui: any = await $.ui.mount({ ...BAND, surface: 'desktop' })
    expect(await ui.find({ type: 'Client' } as any)).toBeUndefined()
    expect(((await ui.find({ type: 'Svg' } as any)) as any)?.props.source.startsWith('<svg')).toBe(true)
    await ui.unmount()
  }
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: '', durationMs: 1, isAborted: false } as any)
  await clock.advance(5000)
  const rest: any = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await rest.find({ type: 'Client' } as any)).toBeUndefined()
  await rest.unmount()
})

test('the public build: between turns the pointer on the band starts no game, and a paddle held when the turn ends is handed back', async ($, on) => {
  if (PLUGIN !== 'fring-frong') return
  const clock = await setup($, on)
  const ui: any = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await join(ui, 1)
  await ui.advance(1000)
  expect(paddle(await grid(ui), RIGHT_PADDLE_AT)).toBe(BLANK) // sad frogs, no paddle
  await ui.unmount()
  await working($, clock)
  const w: any = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await join(w, 0)
  expect(paddle(await grid(w), RIGHT_PADDLE_AT)).toBe('█..')
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: '', durationMs: 1, isAborted: false } as any)
  await clock.advance(1500)
  await w.advance(1000)
  expect(paddle(await grid(w), RIGHT_PADDLE_AT)).toBe(BLANK)
  await w.unmount()
})
