// Play mode, the hooks' side (both stages call it): /frong turns it on and off for the session; while it is on the
// band is always there and its frogs and table are a game the person plays (play.tsx, a Client drawn on the terminal
// and the desktop app). A Client that fails on a surface turns play mode off, so the normal band comes back.

import type { CoreEngineInterface, On, RenderElement } from 'claude-code'

import { game, readPlay, writePlay } from './game'
import { PLAY_COLUMNS, PLAY_ROWS } from './rally'

type $ = CoreEngineInterface

// FRING_FRONG_PLAY_FAULT=1 in the environment makes the game's module fail on purpose, to see the fallback (the tests do).
let failOnPurpose = false

/** The command's name: /frong. */
export const PLAY_COMMAND = 'frong'
export const PLAY_ON_TEXT = 'Fring Frong play mode is on: move the mouse over the band, your paddle is the brown one by the right frog.'
export const PLAY_OFF_TEXT = 'Fring Frong play mode is off: the frogs play by themselves again.'

/** Play mode is on and the surface draws a Client (the terminal and the desktop app). */
export async function playing($: $, e: any): Promise<boolean> {
  if (e.surface !== 'terminal' && e.surface !== 'desktop') return false
  return readPlay($)
}

/** The game's Client, covering both frogs and the table: the pointer counts anywhere over them. */
export function playClient($: $, e: any): RenderElement {
  const { Client } = $.ui.resolve(e) as any
  return <Client key="play" module="./play.tsx" props={{ score: game.play, seed: game.st.seed & 0xffff, ...(failOnPurpose ? { fail: true } : {}) }} width={PLAY_COLUMNS} height={PLAY_ROWS} />
}

/** /frong (registered at session.start), the points the game posts, and the fallback when the game fails. */
export function registerPlay(on: On): void {
  on('command.run', { command: 'frong' }, async ($, e) => {
    const arg = String(e.args ?? '').trim().toLowerCase()
    const next = arg === 'on' ? true : arg === 'off' ? false : !(await readPlay($))
    await writePlay($, next)
    return { text: next ? PLAY_ON_TEXT : PLAY_OFF_TEXT, isTextDisplayOnly: true }
  })

  on('ui.message', async ($, e, next) => {
    const d = e.data as any
    if (e.element === 'play' && d && typeof d === 'object' && d.score && Number.isFinite(d.score.claude) && Number.isFinite(d.score.you))
      game.play = { claude: Math.max(0, Math.floor(d.score.claude)), you: Math.max(0, Math.floor(d.score.you)) }
    return next(e)
  })

  on('ui.fault', async ($, e, next) => {
    if (e.element === 'play') {
      await writePlay($, false)
      $.ui.log('Fring Frong: the game could not run here (' + String(e.reason ?? e.phase) + '), so play mode is off.')
    }
    return next(e)
  })
}

export async function registerPlayCommand($: $): Promise<void> {
  failOnPurpose = !!(await $.env.get('FRING_FRONG_PLAY_FAULT').catch(() => undefined))
  await $.command.register({ name: 'frong', description: 'Fring Frong: play the ping pong yourself (toggles play mode)', argumentHint: '[on|off]', immediate: true })
}
