# Fring Frong

**Terminal and desktop app.** On both, while Claude works the band is a game you can join (see "Play it yourself"),
drawn in the terminal's own pixel cells. With `/frong off` the terminal draws the show with `Raster` cells and the
Claude desktop app as one `Svg` of detailed 16-bit-style pixel-art frogs. The IDE extensions and mobile show nothing.

A Claude Code mod: while Claude works, two pixel-art frogs play ping pong on a small band above the prompt. The right
frog is you, the left one is Claude. The ball arcs across the table and each frog raises its arms as it hits. When
the work is done, the band goes away (between turns it takes no room at all).

- Works on macOS, Linux and Windows. It starts no processes, uses no network and reads no files.
- A match runs while your prompt's turn runs, and also while any subagent is running (background ones too), checked
  once a second. A subagent that only waits on its own background shells does not count.

## What the frogs do

- **A turn runs, or a subagent:** they rally.
- **You queue a message while Claude is busy:** both dash to the middle, bonk heads, see stars for 1.5 s, then go back
  to the rally.
- **A usage, token or rate limit:** they lie down asleep, "z Z z" floating up, the ball rolling to a stop. They stay
  asleep until the next turn starts; then one wakes with a start.
- **A tool call fails:** the ball beans a frog on the head; it flips over with dizzy stars, then gets back up.
- **A turn runs longer than 2 minutes:** the rally slows and the frogs take turns yawning.
- **A permission prompt waits on you:** both stop and turn to face you, Claude's frog tapping its foot.
- **You interrupt (Esc):** the ball freezes in mid-air, both shrug, and the band leaves.
- **A turn finishes:** whoever touched the ball last scores and the winner hops. Each number sits by its frog, in red, in
  the table's top corners: Claude's on the left, yours on the right. The score belongs to the session: it starts at 0
  for each new session and after `/clear`, and a reload of the mod keeps it.
- **The conversation is compacted:** both get squished flat, then pop back up.
- **Subagents run:** each running subagent seats one of Claude's fans on the table, at Claude's (left) end, a tiny frog whose eyes follow
  the ball. Fans drop in, bob in turn, cheer with star-yellow eyes when Claude's frog wins a point, and hop off when
  their agent is done (a fan the agent list stops naming leaves after 3 s). Four seats, then a dim "+N".
- **Now and then (about 1 rally in 40):** a fly buzzes past and a frog snaps at it with its tongue, missing the ball.

## Play it yourself

The frogs' match is a game you can join. While Claude works, the band plays it, in the terminal and in the desktop app
alike: both frogs have a brown
paddle, two big pixels tall, and rally by themselves. Take the right frog's paddle whenever you like: bring the mouse
over the band and leave it there a moment (a third of a second; just crossing the band takes nothing), and the paddle
follows the mouse up and down. Claude's frog on the left keeps playing by itself, a little late and a little off, so it
can be beaten. Where the ball meets your paddle bends its flight, and it speeds up a little with each hit. A miss is a
point to the other frog (the numbers by the frogs), and the next serve goes to whoever lost it. Only the points you play
count.

The band is only three rows tall, so the pointer may overshoot it: your paddle waits at the edge it left by and the
game plays on. When the pointer has been off the band for 2 seconds, or has sat still on it for 10, your frog takes
its paddle back and plays on by itself. With no match on (no turn running) the band shows the frogs as ever, and
bringing the mouse over it starts a game all the same, which lasts until you leave.

`/frong` picks how the band treats the mouse: `/frong off` leaves it alone (the band as it always was: the terminal's
cells, and the desktop app's drawn sprites), `/frong on` keeps the game on screen between turns as well; `/frong`
alone turns it off, or on again from off. The play score is kept for the session, apart from
the turn score. While the match is a game, the frogs' reactions (the bonk, the bean, the shrug) still show when they
happen, and Claude's fans sit on the table; while you hold the paddle the reactions wait. The game needs a surface that
draws a `Client`; if it fails to run on one, the band turns the game off and the normal band comes back (on the
desktop app, the drawn sprites). Whether
a plain mouse move (no button held) reaches the band depends on the terminal.

## How the desktop app draws it

By default the desktop app's band is the same game as the terminal's, with the same timings, reactions, fans and
scores. A game has to answer the mouse at once, and on the desktop app only a `Client` (a surface module that runs on
the drawing thread) hears the pointer; a `Client` draws with the terminal's elements on every surface (`Box` and
`Text`, no `Svg`), so the game shows the terminal's pixel cells there too. The drawn sprites below are the desktop
band with `/frong off`, and the band that comes back if the game cannot run.

With `/frong off` the desktop app has no `Raster` and no `$.ui.blit`, and redrawing an `Svg` 15 times a second would send the whole
picture across each time. So the mod works out the next stretch of the show ahead of time, with the same state
machine and the same frames the terminal ticks through, and sends it as one SVG flipbook of crisp pixel rects
(`shape-rendering="crispEdges"`) shown in turn by SMIL. Each part of the band (each frog, the ball, each fan, the rest
of the table) is its own track that changes only when that part does, so a reel stays well under the `Svg` size limit.
A plain rally is one 1.6 s loop the app plays by itself; anything else (a bonk, the sleep, the hop, a fan arriving) is
the next 2 s, played once. The band redraws only when the show changes course or that stretch runs out.

On the desktop the frogs, the ball, the bonk's little frogs and the fans are the terminal's own sprites scaled up
(`hooks/sprites.ts`): every terminal pixel becomes a 2 x 2 or 3 x 3 block, with only a light polish on top (a dark
outline, one highlight and one shade on the green, a catchlight in each pupil, rounded block corners at 3x), on a
little ping pong table with a net. `DESK_SIZE` in `hooks/sprites.ts` picks the scale (3 by default), and
`DESK_STYLE = 'cells'` in `hooks/svg.ts` draws the terminal's own cells instead. The band is 252 x 48 px with the
sprites, so each sprite pixel is whole screen pixels (210 x 30 as cells). `tools/make-sprites.ts` makes
`hooks/sprites.ts` from the terminal's frogs: `deno run --allow-read --allow-write tools/make-sprites.ts`.

## Requirements

A Claude Code build that loads plugin hooks modules (function hooks: a plugin whose `hooks/hooks.json` lists
`"modules"`). The API is marked early access and may change between releases.

## Try it for one session

Clone or download this repository, then start Claude Code with it:

```
claude --plugin-dir /path/to/fring-frong
```

## Try it in the desktop app

The desktop app takes no `--plugin-dir`. Install the mod from its folder at the user scope, in a terminal:

```
claude plugin install fring-frong --marketplace /path/to/fring-frong
```

then start a new session in the desktop app's Code tab. A marketplace that is a folder is read from that folder, so
an edit there reaches a session after `/reload-plugins` (in a terminal session) or a new session. To take it out
again: `claude plugin uninstall fring-frong@fring-frong` and `claude plugin marketplace remove fring-frong`.

## Install it

Inside Claude Code:

```
/plugin marketplace add ParkerTonra/fring-frong
/plugin install fring-frong@fring-frong
```

Start a new session, or run `/reload-plugins`, to see it.

## Develop

- `hooks/register.tsx`: the hooks: which events drive which reaction.
- `hooks/game.ts`: the game kept for the session (the show, the score, the work running) and the mod's `$.state`.
- `hooks/match.tsx`: the band itself (`hooks/stage.ts` names it): the terminal's Rasters and blits, the desktop's
  flipbook, the animation timer.
- `hooks/show.ts`: the pure state machine, timings and pictures for every reaction.
- `hooks/playmode.tsx`: play mode's hooks (`/frong`, the points the game posts, the fallback) and its `Client`.
- `hooks/play.tsx`: play mode's surface module, the game on the drawing thread; `hooks/rally.ts` its pure game.
- `hooks/pong.ts`: the pure drawing code (frog sprites, the braille table canvas, cell encoding).
- `hooks/svg.ts`: the pure desktop drawing: the sprites (or the cell grid) as pixel rects, and the SMIL flipbook.
- `hooks/sprites.ts`: the desktop's sprites, pure data with no imports, made by `tools/make-sprites.ts`.
- `claude plugin test .` runs the tests in `test/`; `claude plugin validate .` checks the manifest and hooks.

## License

MIT, see [LICENSE](LICENSE).
