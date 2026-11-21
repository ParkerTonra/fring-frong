// The band as a game, the hooks' side (both stages call it). By default the terminal's band is a Client (play.tsx): it
// shows the stage's own picture, and when the pointer comes over it the frogs' ping pong is the person's to play. The
// match's stage makes the desktop app's band the same Client by default; an add-on's stage may keep its drawn one until
// /frong on. /frong off leaves the mouse alone (the band as the stage draws it: the Svg flipbook on the desktop app);
// /frong on keeps a band that comes and goes there all the time. A Client that fails on a surface turns it off.

import type { CoreEngineInterface, On, RenderElement } from 'claude-code'

import { type PlayMode, game, readPlay, writePlay } from './game'
import { type Feed, PLAY_COLUMNS, PLAY_ROWS } from './rally'

type $ = CoreEngineInterface

// FRING_FRONG_PLAY_FAULT=1 in the environment makes the game's module fail on purpose, to see the fallback (the tests do).
let failOnPurpose = false

/** The command's name: /frong. */
export const PLAY_COMMAND = 'frong'
export const PLAY_ON_TEXT = 'Fring Frong: the band is yours to play. Bring the mouse over it: your paddle is the brown one by the right frog.'
export const PLAY_OFF_TEXT = 'Fring Frong: the band leaves the mouse alone, and the frogs play by themselves.'

/** /frong as it stands: `auto` until the person says on or off. */
export function playMode($: $): Promise<PlayMode> {
  return readPlay($)
}

/**
 * The band is a Client on this surface: on the terminal unless /frong off; on the desktop app too unless /frong off when
 * the stage says so (`desktop`, the match's stage), else only after /frong on (an add-on's stage may keep its drawn one).
 */
export async function playing($: $, e: any, desktop = false): Promise<boolean> {
  const mode = await readPlay($)
  if (mode === 'off') return false
  return e.surface === 'terminal' || (e.surface === 'desktop' && (mode === 'on' || desktop))
}

// The props last handed to each drawing's Client, so an ask that would change nothing is answered with nothing.
const sent = new Map<string, string>()
const propsOf = (feed: Feed) => ({ score: game.play, seed: game.st.seed & 0xffff, show: feed.show, under: feed.under, rally: feed.rally, ...(failOnPurpose ? { fail: true } : {}) })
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

/** /frong (registered at session.start), the band's asks (`feed`: the stage's picture at a time), its play score, and the fallback when it fails. */
export function registerPlay(on: On, feed: (now: number) => Feed): void {
  on('command.run', { command: 'frong' }, async ($, e) => {
    const arg = String(e.args ?? '').trim().toLowerCase()
    const next: PlayMode = arg === 'on' ? 'on' : arg === 'off' ? 'off' : (await readPlay($)) === 'off' ? 'on' : 'off'
    await writePlay($, next)
    return { text: next === 'on' ? PLAY_ON_TEXT : PLAY_OFF_TEXT, isTextDisplayOnly: true }
  })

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
    if (e.element === 'play') {
      await writePlay($, 'off')
      $.ui.log('Fring Frong: the game could not run here (' + String(e.reason ?? e.phase) + '), so the band leaves the mouse alone (/frong on to try again).')
    }
    return next(e)
  })
}

export async function registerPlayCommand($: $): Promise<void> {
  failOnPurpose = !!(await $.env.get('FRING_FRONG_PLAY_FAULT').catch(() => undefined))
  await $.command.register({ name: 'frong', description: 'Fring Frong: play the ping pong yourself with the mouse (on by default; toggles it)', argumentHint: '[on|off]', immediate: true })
}
