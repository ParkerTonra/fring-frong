import { expect, mock, test } from 'claude-code/testing'
import type { MockClock } from 'claude-code/testing'

import { PLUGIN } from '../hooks/game'
import { PLAY_OFF_TEXT, PLAY_ON_TEXT } from '../hooks/playmode'
import { LEFT_PADDLE_AT, PLAY_COLUMNS, PLAY_ROWS, RIGHT_PADDLE_AT, TABLE_AT } from '../hooks/rally'
import { COLUMNS } from '../hooks/show'
import { DESKTOP_GAME } from '../hooks/stage'

// The band as a game through the engine: /frong (auto, on, off), the band as a Client on the terminal (and on the desktop
// by default where the stage says so, DESKTOP_GAME: the public match's; else after /frong on), the show it draws until the pointer stays over it, the pointer, the game's clock, its points reaching
// the hooks, and the fallback when the game fails. Whichever stage this build draws.
// In auto this build's band comes with a turn (the public match stage has no band at rest), so default-mode checks start one.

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

test('/frong: auto by default (the terminal band is the game; the desktop app\'s too where the stage says so, else its drawn band), on and off, and says how to play', async ($, on) => {
  const clock = await setup($, on)
  await working($, clock)
  const term = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(((await term.find({ type: 'Client' } as any)) as any)?.key).toBe('play') // no /frong needed
  await term.unmount()
  const desk = await $.ui.mount({ ...BAND, surface: 'desktop' })
  if (DESKTOP_GAME) expect(((await desk.find({ type: 'Client' } as any)) as any)?.key).toBe('play') // the public match: the game there too
  else expect(await desk.find({ type: 'Client' } as any)).toBeUndefined() // an add-on's stage: the desktop app's band stays as drawn
  await desk.unmount()
  expect((await frong($)).text).toBe(PLAY_OFF_TEXT) // no argument: from auto it turns off
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect(await ui.find({ type: 'Client' } as any)).toBeUndefined() // off: the band as the stage draws it
    await ui.unmount()
  }
  expect((await frong($)).text).toBe(PLAY_ON_TEXT)
  expect((await frong($)).text).toBe(PLAY_OFF_TEXT)
  expect((await frong($, 'on')).text).toBe(PLAY_ON_TEXT)
  expect((await frong($, 'on')).text).toBe(PLAY_ON_TEXT)
  const desktop = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(((await desktop.find({ type: 'Client' } as any)) as any)?.key).toBe('play') // on: the desktop app too
  await desktop.unmount()
  expect((await frong($, 'off')).text).toBe(PLAY_OFF_TEXT)
  expect(PLAY_ON_TEXT.split('\n').length).toBe(1)
})

test('the band is one Client over both frogs and the table; with no match on it shows the stage\'s own picture (no paddles) until a pointer stays', async ($, on) => {
  await setup($, on)
  await frong($, 'on')
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...BAND, surface })
    const c: any = await ui.find({ type: 'Client' } as any)
    expect(c?.key).toBe('play')
    expect(c.props.width).toBe(PLAY_COLUMNS)
    expect(c.props.height).toBe(PLAY_ROWS)
    await ui.advance(200) // the band asks for the picture and gets it
    const g = await grid(ui)
    expect(g.length).toBe(PLAY_ROWS)
    for (const row of g) expect(row.length).toBe(PLAY_COLUMNS)
    expect(g.flat().some(([, col]) => col === '#4e9a3a')).toBe(true) // the frogs' green
    expect(paddle(g, LEFT_PADDLE_AT)).toBe(BLANK) // the show has no paddles
    expect(paddle(g, RIGHT_PADDLE_AT)).toBe(BLANK)
    await ui.unmount()
  }
  // a survey takes the band, as ever
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal', props: { ...BAND.props, hasSurvey: true } })
  expect(await ui.find({ type: 'Client' } as any)).toBeUndefined()
  await ui.unmount()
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

test('the pointer staying on the band starts the game: the user\'s paddle (by the right frog) follows its row (hover moves, no button), clamped', async ($, on) => {
  await setup($, on)
  await frong($, 'on') // no match on: the band shows the frogs until the pointer stays
  for (const surface of SURFACES) {
    const ui: any = await $.ui.mount({ ...BAND, surface })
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

test('a pointer only crossing the band starts no game', async ($, on) => {
  await setup($, on)
  await frong($, 'on')
  const ui: any = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.pointer({ type: 'enter', x: 20, y: 1, in: 'play' })
  await ui.advance(150)
  await ui.pointer({ type: 'leave', x: 20, y: 3, in: 'play' })
  await ui.advance(1500)
  expect(paddle(await grid(ui), RIGHT_PADDLE_AT)).toBe(BLANK)
  await ui.unmount()
})

test('with no agent thinking, bringing the mouse onto the band still starts pong', async ($, on) => {
  await setup($, on)
  await frong($, 'on') // the band stays all the time
  const ui: any = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.advance(200)
  expect(paddle(await grid(ui), RIGHT_PADDLE_AT)).toBe(BLANK)
  await join(ui, 2)
  expect(paddle(await grid(ui), RIGHT_PADDLE_AT)).toBe('..█')
  await ui.unmount()
})

test('on the game\'s own clock the ball flies, Claude\'s paddle plays, and a point reaches the hooks and stays for the session', async ($, on) => {
  const clock = await setup($, on)
  await working($, clock)
  const ui: any = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await join(ui, 0)
  const before = JSON.stringify(await grid(ui))
  await ui.advance(1600) // the serve
  expect(JSON.stringify(await grid(ui))).not.toBe(before)
  // the user's paddle parked at the top (the pointer moving a little, as a held mouse does): sooner or later a ball gets past it
  const lefts = new Set<string>()
  let scored = ''
  for (let i = 0; i < 60; i++) {
    await ui.pointer({ type: 'move', x: 20, y: 0, in: 'play' })
    await ui.advance(250)
    const g = await grid(ui)
    lefts.add(paddle(g, LEFT_PADDLE_AT))
    const l = g[0]![TABLE_AT]![0]
    const r = g[0]![TABLE_AT + COLUMNS - 1]![0]
    if (/^\d$/.test(l) && /^\d$/.test(r) && (l !== '0' || r !== '0')) scored = l + ':' + r
  }
  expect(scored).not.toBe('')
  expect(lefts.size).toBeGreaterThan(1) // Claude's paddle moved
  await ui.unmount()
  // the band drawn again (a new instance, the desktop's with /frong on) starts from the session's play score
  await frong($, 'on')
  const again: any = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await join(again, 0)
  const g = await grid(again)
  expect(g[0]![TABLE_AT]![0] + ':' + g[0]![TABLE_AT + COLUMNS - 1]![0]).toBe(scored)
  await again.unmount()
})

test('with no match on the game ends when the pointer is gone: 2 s after it left, or 10 s parked; then the show again; a moving pointer holds it', async ($, on) => {
  await setup($, on)
  await frong($, 'on')
  for (const surface of SURFACES) {
    const ui: any = await $.ui.mount({ ...BAND, surface })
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

test('the play score is its own: a turn\'s point does not move it, and /frong off brings the watch band back as it was', async ($, on) => {
  const clock = await setup($, on)
  await $.turn.start({ text: 'hi', turnId: 't1' } as any)
  await clock.advance(400)
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: '', durationMs: 1, isAborted: false } as any)
  await frong($, 'on')
  const ui: any = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await join(ui)
  const g = await grid(ui)
  expect(g[0]![TABLE_AT]![0] + g[0]![TABLE_AT + COLUMNS - 1]![0]).toBe('00')
  await ui.unmount()
  await frong($, 'off')
  await $.turn.start({ text: 'hi', turnId: 't2' } as any)
  await clock.advance(300)
  const watch: any = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await watch.find({ type: 'Client' } as any)).toBeUndefined()
  expect(await watch.find({ type: 'Raster', key: 'frogL' } as any)).toBeDefined()
  await watch.unmount()
})

test('a game that fails on a surface turns play mode off, and the normal band comes back', async ($, on) => {
  const clock = await setup($, on, { FRING_FRONG_PLAY_FAULT: '1' })
  await working($, clock)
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

test('on the desktop app, by default where the stage says so, the match is the game as on the terminal: the paddle is taken by a resting pointer and handed back; /frong off brings the Svg back', async ($, on) => {
  if (!DESKTOP_GAME) return // an add-on's stage keeps its drawn desktop band until /frong on (the tests above)
  const clock = await setup($, on)
  await working($, clock)
  const ui: any = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Svg' } as any)).toBeUndefined()
  const c: any = await ui.find({ type: 'Client' } as any)
  expect([c?.key, c?.props.width, c?.props.height]).toEqual(['play', PLAY_COLUMNS, PLAY_ROWS])
  await ui.advance(200)
  expect(paddle(await grid(ui), RIGHT_PADDLE_AT)).not.toBe(BLANK) // a plain rally: the game, both frogs by themselves
  await ui.pointer({ type: 'move', x: 20, y: 0, in: 'play' })
  await ui.advance(100) // only crossing: still the frog's
  await ui.pointer({ type: 'move', x: 20, y: 2, in: 'play' })
  await ui.advance(340) // resting: the person's
  expect(paddle(await grid(ui), RIGHT_PADDLE_AT)).toBe('..█')
  await ui.pointer({ type: 'move', x: 20, y: 0, in: 'play' })
  await ui.advance(80)
  expect(paddle(await grid(ui), RIGHT_PADDLE_AT)).toBe('█..') // it follows the mouse
  await ui.unmount()
  await frong($, 'off')
  const off: any = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await off.find({ type: 'Client' } as any)).toBeUndefined()
  expect(((await off.find({ type: 'Svg' } as any)) as any)?.props.source.startsWith('<svg')).toBe(true) // the flipbook
  await off.unmount()
})

test('on the desktop app a default game that fails turns play mode off there, and the Svg band comes back', async ($, on) => {
  if (!DESKTOP_GAME) return
  const clock = await setup($, on, { FRING_FRONG_PLAY_FAULT: '1' })
  await working($, clock)
  const failed = await $.ui.mount({ ...BAND, surface: 'desktop' }).then(
    (ui: any) => ui.drawn({ in: 'play' }).then(() => 'drawn', () => 'fault'),
    () => 'fault',
  )
  expect(failed).toBe('fault')
  const ui: any = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Client' } as any)).toBeUndefined()
  expect(await ui.find({ type: 'Svg' } as any)).toBeDefined()
  await ui.unmount()
})
