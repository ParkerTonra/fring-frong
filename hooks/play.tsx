// The band's surface module: the frogs' match as a game (both frogs by themselves until the person takes the right
// paddle with the mouse), else the stage's own picture (rally.ts has both, pure). It runs on the terminal's drawing
// thread (a Client, see playmode.tsx), so the paddle answers the pointer with no round trip to the hooks. The picture,
// whether the show is a plain rally, and what lies under the ball are the hooks': the band asks for them a few times a
// second (a post), and the answer comes back as its next props. The digits are the turn score and the fly gag is the show's
// (both handed in); the same post carries the game's own play score, which the hooks keep for the session and hand back
// when the band is drawn again.

import type { ClientModule } from 'claude-code'

import type { Cell } from './pong'
import type { Fly, Score } from './show'
import { type Band, type PlayScore, type Run, PLAY_COLUMNS, drawsGame, newBand, playCells, pointer, restRuns, runs, tick } from './rally'

/** What the hooks hand in: the session's play score so far, a seed, the show's picture and what lies under a game's ball. */
export type PlayProps = { score?: PlayScore; seed?: number; fail?: boolean; show?: Run[][]; under?: Cell[] | null; rally?: boolean; idle?: boolean; turn?: Score; fly?: Fly | null }
type State = { b: Band }

// Whether the show is a plain rally, from the latest props (the frame clock reads it; there is one band at a time).
let rallyNow = false
let idleNow = false // between turns: no game

/** The game's frame time, ms. */
export const PLAY_FRAME_MS = 40
/** How often the band asks the hooks for the picture, ms. */
export const FEED_MS = 80

const PlayBand: ClientModule<any, State> = (props, surface) => {
  const p = (props ?? {}) as PlayProps
  if (p.fail) throw new Error('the game fails on purpose (FRING_FRONG_PLAY_FAULT)')
  rallyNow = p.rally === true
  idleNow = p.idle === true
  if (surface.state === undefined) {
    const first: State = { b: newBand(p.seed ?? 1, p.score) }
    let asked = FEED_MS
    surface.every(PLAY_FRAME_MS, () => {
      const cur = surface.state ?? first
      const b = tick(cur.b, PLAY_FRAME_MS, rallyNow, idleNow)
      asked += PLAY_FRAME_MS
      if (asked >= FEED_MS) {
        asked = 0
        surface.post({ ask: true, score: b.score })
      }
      if (b !== cur.b) surface.setState({ b })
    })
    surface.onPointer((e) => {
      const cur = surface.state ?? first
      if (idleNow) return
      const b = pointer(cur.b, e)
      if (b !== cur.b) surface.setState({ b })
    })
    surface.setState(first)
  }
  const b = (surface.state ?? { b: newBand(p.seed ?? 1, p.score) }).b
  const rows = !idleNow && drawsGame(b, rallyNow) ? runs(playCells(b.r!, Array.isArray(p.under) ? p.under : null, p.turn, p.fly)) : Array.isArray(p.show) ? p.show : restRuns()
  const { Box, Text } = surface.elements
  return (
    <Box flexDirection="column" width={PLAY_COLUMNS}>
      {rows.map((row, i) => (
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
