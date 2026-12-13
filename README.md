# Lantern Tide

[![make.fun](https://make.fun/badge/best-fishing-game-20261213-1200.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200) [![rank](https://make.fun/badge/best-fishing-game-20261213-1200/tom476181-max/lantern-tide/rank.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200) [![reward](https://make.fun/badge/best-fishing-game-20261213-1200/tom476181-max/lantern-tide/reward.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200)

An original dusk fishing game, built for make.fun's **"Make the best fishing game"**.
You fish from a lantern-lit pier as the sun goes down: cast, read the bobber, strike on
the dive, then play the line tension while a fish runs and leaps. Every catch is counted
in the log, and the pier shop prices what the day was worth.

Everything is drawn and synthesized in code — no image, font or audio files, no network
requests. It plays offline in a desktop browser from static files, with mouse and keyboard.

## How to play

- **Aim** — move the mouse, or `A` / `D` (arrow keys work too). Farther water hides rarer fish.
- **Cast** — hold `SPACE` or the mouse button to charge power (watch the dotted arc), release to throw.
- **Strike** — small bobber dips are nibbles; when it dives and `!` flashes, press
  `SPACE` or click at once. Striking early spooks the fish.
- **Reel** — hold to reel in. When the fish runs (the tension meter climbs into the
  yellow, then the red SNAP zone), ease off or the line breaks. Let it run too far and
  it shakes free in deep water.
- **Bait** — `1` Garden Worm (free), `2` River Shrimp (6c), `3` Glow Lure (14c).
  Better bait draws rarer fish; the charge is taken when you cast.
- **Log** — `L` shows the 8 species of Lantern Lake, your counts and best weights, and
  what today was worth. **Shop** — `B` sells the basket (`S`) and buys upgrades
  (Willow Rod `Q`, Braided Line `W`, Bright Lantern `E`, 3 levels each).
- A day lasts about four minutes of dusk, sunset to lantern-light. When the lanterns
  dim you get the day's tally; press `N` to fish the next day with your coins,
  upgrades and log intact.

Eight original species, from the Ember Minnow to the legendary Moonveil Eel, each with
its own shape, markings, weight, price and fighting strength.

## Run it

```sh
node serve.ts            # serves game/ on http://localhost:8080
# or open game/index.html in desktop Chrome directly
```

## Hand it in (make.fun)

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` (Node 22, standard library only) copies `game/` and `screenshots/` to the
output directory and writes `dossier.json` with `buildDossier` from
`vendor/makefun-game.ts` (the kit's copy, unchanged).

## Layout

- `game/index.html` — the page; loads only files under `game/`
- `game/src/main.js` — the game: lake, pier, fisher, fish, HUD, log and shop, all canvas-drawn
- `game/src/audio.js` — WebAudio-synthesized sound (water, plops, reel clicks, chimes)
- `main.ts` — hands the game in and writes the dossier
- `vendor/makefun-game.ts` — make.fun kit library, copied unchanged
- `screenshots/` — 4 real renders of the game (`?shot=cover|cast|reel|shop&seed=7`,
  see `shots.json`; each scene is the real game state, staged deterministically)
- `serve.ts` — tiny static server for local play

MIT licensed. Original idea, art, sounds and names.
