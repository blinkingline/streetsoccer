# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What This Is

A browser-based implementation of the Cwali board game **StreetSoccer** (BGG #3421). Human (Yellow) plays against an AI opponent (Blue). Served at `https://streetsoccer.geeb.us` from `/var/www/html/streetsoccer/`.

No build step — plain HTML/CSS/JS. Edit files in `/home/gee/streetsoccer/`, deploy by pulling to the web directory.

## Deployment

```bash
# Deploy latest from GitHub
sudo git -C /var/www/html/streetsoccer pull origin main

# Or copy directly from working directory
sudo cp /home/gee/streetsoccer/{index.html,style.css,game.js,ai.js,renderer.js} /var/www/html/streetsoccer/
```

Nginx config is in `streetsoccer.nginx.conf` (already installed at `/etc/nginx/sites-enabled/streetsoccer`).

## File Architecture

| File | Role |
|---|---|
| `game.js` | Rules engine and state machine — the source of truth |
| `ai.js` | AI opponent (Blue) — heuristic move selection |
| `renderer.js` | Canvas drawing — board, players, ball, UI panel |
| `index.html` | Controller — wires human input, AI turns, phase transitions |
| `style.css` | Overlay screens and button styling only (board is drawn on canvas) |

All JS is wrapped in IIFEs to avoid global namespace collisions. `game.js` exports `window.Game`, `ai.js` exports `window.AI`, `renderer.js` exports `window.Renderer`.

## Board Layout

- **Field**: 10 columns (0–9) × 6 rows (0–5), landscape orientation
- **Goals**: left (col −1, Yellow defends) and right (col 10, Blue defends), each spanning rows 2–3
- **Keeper spaces**: `(0,2)` & `(0,3)` for Yellow; `(9,2)` & `(9,3)` for Blue
- **Penalty areas**: cols 0–2 rows 1–4 (left), cols 7–9 rows 1–4 (right)
- **Yellow attacks right** (scores at col 10); **Blue attacks left** (scores at col −1)
- Outside rows (−1 and 6) are playable for players but not for the ball

## Game State Machine

Phases in order: `setup_choose_first` → `setup_place` → `kickoff_roll` → `kick_ball` (kickoff) → then each turn: `roll` → `select_player` → `move_player` → `kick_ball` → `end_turn` → (repeat). Special phases: `post_goal`, `end`.

State lives in a plain JS object, never mutated in place — all transitions return a new state via `deepClone`. The controller in `index.html` holds the single `state` variable.

## Key Rules Encoded

- **Player movement**: orthogonal only, must use all pips (except when stopping at ball), cannot return to starting position
- **Ball trajectory**: any direction including diagonal; one 45° direction change allowed per kick segment; blocked by opponent players; chains through own players (each chain resets the curve and adds +1 pip)
- **Scoring**: ball's last on-field cell before crossing the goal line must be a keeper space
- **Ball trajectory cells**: `trajectory.cells` includes the off-field exit cell for goals — use `cells[cells.length - 2]` (not `-1`) to get the last on-field position in `applyBallMove`
- **Anti-kill-joy**: only goalies may end a move on keeper spaces; max 1 outfielder per team in own penalty area

## AI

`ai.js` has two evaluation functions — `evaluateEasy` and `evaluateDifficult` — selected by `state.difficulty` ('easy' or 'hard'). `chooseBestMove(state)` does 1-ply search and is called from `index.html`'s `runAINormalTurn()`. The `evaluate` function is also exposed for chain-kick scoring in the controller.

## Common Tasks

**Change AI difficulty weights**: edit `evaluateEasy` / `evaluateDifficult` in `ai.js`.

**Change board dimensions or goal positions**: update the `BOARD` constant at the top of `game.js` — the renderer reads from it.

**Add a new game phase**: add the phase string to the `switch` in `syncUIState()` in `index.html`, handle it in `maybeRunAI()` if the AI needs to act, and add the transition function in `game.js`.

**Adjust starting positions for AI setup**: edit the `preferred` array in `runAISetupPlace()` in `index.html`.
