// Fring Frong's stage: while Claude works (a turn, or a subagent running) the two frogs play ping pong on a band above
// the prompt, and the band goes when the match does. The terminal gets three Rasters, repainted by $.ui.blit on every
// tick. The desktop app has no Raster and no blit, so it gets one Svg flipbook (svg.ts) of the frames show.ts works out
// ahead (reel): the app plays it with SMIL, and the band redraws only when the show changes course or the reel runs out.
// On the terminal the band is a Client instead (playmode.tsx): the same picture, and a game when the pointer comes over
// it; the Rasters are the fallback when the game cannot run there. The desktop app only ever gets the drawn frogs.

import type { CoreEngineInterface, RenderElement } from 'claude-code'

import { bumpReels, game, readReels, readScore, readShown, refreshAgents, sessionScore, working, writeShown } from './game'
import { Canvas, encodeTriplets } from './pong'
import { COLUMNS, FROG_COLUMNS, ROWS, type Reel, atRest, course, flyOf, frame, layFans, rallying, reel, renewDue, setWorking, step, withScore, type FrameOptions } from './show'
import { playClient, playing } from './playmode'
import { type Feed, showRuns } from './rally'
import { HEIGHT_PX, WIDTH_PX, svgFlipbook } from './svg'

type $ = CoreEngineInterface

const FRAME_MS = 66
/** The band stays between turns: the sad frogs (show.ts) say the session is idle, the match says it works. */
const REST: FrameOptions = { rest: true }
/** A turn's start goes through the tick before the engine sees it, and the tick after a turn's start or end is awaited. */
export const MATCH_EAGER = true

let bandId: string | null = null
let desk: Reel | null = null // the reel the desktop band plays, while it shows one
let deskSvg = '' // its drawing
let deskKey = '' // the score it was drawn with
let last = { left: '', table: '', right: '' }
let busy = false

export async function matchTick($: $): Promise<void> {
  if (busy) return
  busy = true
  try {
    const now = await $.clock.now()
    game.st = step(setWorking(game.st, working(), now), now)
    const shown = await readShown($) // the band stays once the session starts (matchStart)
    if (shown && desk && renewDue(desk, now, course(game.st, now))) {
      desk = null
      await bumpReels($)
    }
    if (!shown || !bandId) return
    const f = frame(game.st, now, REST)
    const table = layFans(withScore(f.table, game.score), f.crowd)
    const next = { left: encodeTriplets(f.left), table: encodeTriplets(table), right: encodeTriplets(f.right) }
    if (next.table !== last.table) await $.ui.blit({ requestId: bandId, key: 'table', cells: next.table })
    if (next.left !== last.left) await $.ui.blit({ requestId: bandId, key: 'frogL', cells: next.left })
    if (next.right !== last.right) await $.ui.blit({ requestId: bandId, key: 'frogR', cells: next.right })
    last = next
  } catch {
    // not mounted right now (a resize, the band redrawing): the next draw remounts it
  } finally {
    busy = false
  }
}

/**
 * The match's picture at a time, for the band as a Client, and whether it is a plain rally (then the band plays it as
 * the game); under the game's ball the plain table with Claude's fans on it (this stage has no meter).
 */
export function matchFeed(now: number): Feed {
  const f = frame(game.st, now, REST)
  const rally = rallying(game.st, now)
  const plain = new Canvas(COLUMNS, ROWS)
  plain.table()
  return { show: showRuns(f.left, layFans(withScore(f.table, game.score), f.crowd), f.right), under: rally && f.crowd ? layFans(plain.cells(), f.crowd) : null, rally, turn: game.score, fly: rally ? flyOf(game.st, now) : null, ...(atRest(game.st) ? { idle: true } : {}) }
}

export async function matchStart($: $): Promise<void> {
  await writeShown($, true) // the band is there from the session's start, the sad frogs between turns
  $.clock.every(FRAME_MS, () => void matchTick($))
  $.clock.every(1000, () => refreshAgents($)) // background agents start and end without a turn event here
}

export async function matchRender($: $, e: any, next: (e: any) => any): Promise<RenderElement> {
  await readScore($) // redraws when the score moves
  await sessionScore($, false).catch(() => game.score) // a render never writes: the next turn's point stores it
  const now = await $.clock.now()
  // The atom makes the band redraw when it comes and goes; the clock decides, so a late tick shows nothing stale.
  const shown = await readShown($)
  if (shown && playing(e)) {
    // the terminal's band as a Client: the match's picture, and a game when the pointer comes
    bandId = null
    desk = null
    if (e.props.hasSurvey) return next(e)
    const { Box } = $.ui.resolve(e)
    return <Box flexDirection="row" alignItems="center">{playClient($, e, matchFeed(now))}</Box>
  }
  if (e.surface === 'desktop') {
    await readReels($)
    if (!shown || e.props.hasSurvey) {
      desk = null
      return next(e)
    }
    // A render while the reel still holds (the score, another plugin's redraw) keeps the same drawing: a new source
    // starts the picture over.
    const key = JSON.stringify(game.score)
    if (!desk || !deskSvg || deskKey !== key || renewDue(desk, now, course(game.st, now))) {
      desk = reel(game.st, now, game.score, REST)
      deskSvg = svgFlipbook(desk.frames, desk.loop)
      deskKey = key
    }
    const { Box, Svg } = $.ui.resolve(e)
    // an image, not isInteractive: the app makes a new sandboxed frame on every draw, which blanks and reloads
    return (
      <Box flexDirection="row" alignItems="center">
        <Svg source={deskSvg} alt="Two frogs playing ping pong" width={WIDTH_PX} height={HEIGHT_PX} />
      </Box>
    )
  }
  if (!shown || e.props.hasSurvey || e.surface !== 'terminal') {
    bandId = null
    return next(e)
  }
  bandId = e.requestId
  const f = frame(game.st, now, REST)
  const table = layFans(withScore(f.table, game.score), f.crowd)
  last = { left: '', table: '', right: '' }
  const { Box, Text, Raster } = $.ui.resolve(e)
  return (
    <Box flexDirection="row" alignItems="center">
      <Raster key="frogL" columns={FROG_COLUMNS} rows={ROWS} cells={encodeTriplets(f.left)} />
      <Text> </Text>
      <Raster key="table" columns={COLUMNS} rows={ROWS} cells={encodeTriplets(table)} />
      <Text> </Text>
      <Raster key="frogR" columns={FROG_COLUMNS} rows={ROWS} cells={encodeTriplets(f.right)} />
    </Box>
  )
}
