// Play mode's surface module: the band's frogs, paddles, table and ball as a game the person plays with the mouse.
// It runs on the drawing thread (a Client, see playmode.tsx), so the paddle answers the pointer with no round trip to
// the hooks: the game (rally.ts) steps on the surface's own frame clock and never stops (with the pointer away both
// frogs play by themselves; the pointer over the band takes the right frog's paddle). Each point that counts is
// posted to the hooks, which keep the session's play score and hand it back as props when the band is drawn again.

import type { ClientModule } from 'claude-code'

import { type PlayScore, type Rally, PLAY_COLUMNS, advance, back, follow, leave, newRally, playCells, runs } from './rally'

/** What the hooks hand in: the session's play score so far, and a seed. */
export type PlayProps = { score?: PlayScore; seed?: number; fail?: boolean }
type State = { r: Rally }

/** The game's frame time, ms. */
export const PLAY_FRAME_MS = 40

const PlayBand: ClientModule<any, State> = (props, surface) => {
  const p = (props ?? {}) as PlayProps
  if (p.fail) throw new Error('the game fails on purpose (FRING_FRONG_PLAY_FAULT)')
  if (surface.state === undefined) {
    const first: State = { r: newRally(p.seed ?? 1, p.score) }
    surface.every(PLAY_FRAME_MS, () => {
      const cur = surface.state ?? first
      const { rally, events } = advance(cur.r, PLAY_FRAME_MS)
      if (events.some((e) => e.kind === 'point') && (rally.score.you !== cur.r.score.you || rally.score.claude !== cur.r.score.claude)) surface.post({ score: rally.score })
      surface.setState({ r: rally })
    })
    surface.onPointer((e) => {
      const cur = surface.state ?? first
      const r = e.type === 'leave' ? leave(cur.r, e.y) : e.type === 'enter' ? back(cur.r) : follow(cur.r, e.y, e.fine?.y)
      if (r !== cur.r) surface.setState({ r })
    })
    surface.setState(first)
  }
  const r = (surface.state ?? { r: newRally(p.seed ?? 1, p.score) }).r
  const { Box, Text } = surface.elements
  return (
    <Box flexDirection="column" width={PLAY_COLUMNS}>
      {runs(playCells(r)).map((row, i) => (
        <Text key={'row' + i} wrap="clip">
          {row.map((run) => (
            <Text color={run.color ?? undefined} backgroundColor={run.bg ?? undefined}>
              {run.text}
            </Text>
          ))}
        </Text>
      ))}
    </Box>
  )
}

export default PlayBand
