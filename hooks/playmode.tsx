// The band as a game, the hooks' side (both stages call it). On the terminal the band is a Client (play.tsx) while it
// shows: it draws the stage's own picture, and when the pointer comes over it the frogs' ping pong is the person's to
// play. The desktop app never gets the Client: its band is the stage's drawn Svg flipbook. A Client that fails on the
// terminal sends the band back to the stage's Rasters for the rest of the session (in memory: a reload tries again).

import type { CoreEngineInterface, On, RenderElement } from 'claude-code'

import { game } from './game'
import { type Feed, PLAY_COLUMNS, PLAY_ROWS } from './rally'

type $ = CoreEngineInterface

// FRING_FRONG_PLAY_FAULT=1 in the environment makes the game's module fail on purpose, to see the fallback (the tests do).
let failOnPurpose = false
// The game failed to run here this session: the band is the stage's own Rasters.
let failed = false

/** The band is the game's Client: on the terminal only, unless the game failed there this session. */
export function playing(e: any): boolean {
  return !failed && e.surface === 'terminal'
}

// The props last handed to each drawing's Client, so an ask that would change nothing is answered with nothing.
const sent = new Map<string, string>()
const propsOf = (feed: Feed) => ({ score: game.play, seed: game.st.seed & 0xffff, show: feed.show, under: feed.under, rally: feed.rally, turn: feed.turn, fly: feed.fly, ...(feed.idle ? { idle: true } : {}), ...(failOnPurpose ? { fail: true } : {}) })
function remember(requestId: unknown, props: unknown): boolean {
  const id = String(requestId)
  const text = JSON.stringify(props)
  if (sent.get(id) === text) return false
  if (sent.size > 16) sent.clear()
  sent.set(id, text)
  return true
}

/** The band's Client, covering both frogs and the table (the pointer counts anywhere over them), with the stage's picture now. */
export function playClient($: $, e: any, feed: Feed): RenderElement {
  const { Client } = $.ui.resolve(e) as any
  const props = propsOf(feed)
  remember(e.requestId, props)
  return <Client key="play" module="./play.tsx" props={props} width={PLAY_COLUMNS} height={PLAY_ROWS} />
}

/** Once a session: whether the game is to fail on purpose (FRING_FRONG_PLAY_FAULT). */
export async function startPlay($: $): Promise<void> {
  failOnPurpose = !!(await $.env.get('FRING_FRONG_PLAY_FAULT').catch(() => undefined))
}

/** The band's asks (`feed`: the stage's picture at a time), its play score, and the fallback when it fails. */
export function registerPlay(on: On, feed: (now: number) => Feed): void {
  on('ui.message', async ($, e, next) => {
    if (e.element !== 'play') return next(e)
    const d = e.data as any
    const ok = d && typeof d === 'object'
    if (ok && d.score && Number.isFinite(d.score.claude) && Number.isFinite(d.score.you))
      game.play = { claude: Math.max(0, Math.floor(d.score.claude)), you: Math.max(0, Math.floor(d.score.you)) }
    const r = await next(e)
    if (!ok || !d.ask) return r
    const props = propsOf(feed(await $.clock.now()))
    return remember(e.requestId, props) ? { ...r, props } : r
  })

  on('ui.fault', async ($, e, next) => {
    if (e.element === 'play' && !failed) {
      failed = true
      $.ui.log('Fring Frong: the game could not run here (' + String(e.reason ?? e.phase) + '), so the band draws the frogs by themselves for the rest of this session.')
    }
    return next(e)
  })
}
