/** The match's score: a point to whoever touched the ball last when a turn answers, by frog (`left` Claude's, `right` the user's); `session` the session it belongs to. */
export type Score = { left: number; right: number; session?: string }
/** /frong: the band is a game the person plays with the mouse (`on`), is left as the stage draws it (`off`), or nobody said (`auto`: a game on the terminal). */
export type PlayMode = 'on' | 'off' | 'auto'

declare module 'claude-code' {
  interface PluginState {
    'fring-frong': { isShown: boolean; score: Score; reels: number; play: boolean; frong: PlayMode }
  }
}
