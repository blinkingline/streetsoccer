// A random-but-legal player, used by the tests to play whole games.
import { createRequire } from "node:module";
import type { Action, State, Team } from "../src/protocol";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const Game: any = createRequire(import.meta.url)("../game.js");

/** A deterministic random generator so a failing game can be replayed. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Every action `team` may legally make now (empty when it is not its move or nothing is possible). */
export function legalActions(state: State, team: Team): Action[] {
  if (!Game.whoActs(state).includes(team)) return [];
  const { phase } = state.turn;
  if (phase === "setup_choose_first" || phase === "kickoff_roll" || phase === "roll") return [{ t: "roll" }];
  if (phase === "setup_place") {
    const out: Action[] = [];
    for (let col = 0; col <= 9; col++) for (let row = 0; row <= 5; row++) if (Game.isValidPlacement(state, team, col, row)) out.push({ t: "place", col, row });
    return out;
  }
  if (phase === "select_player") {
    const out: Action[] = [];
    for (const p of state.players[team]) {
      for (const key of Game.getReachableCells(state, p.id, state.turn.pipsLeft).keys()) {
        const [col, row] = key.split(",").map(Number);
        out.push({ t: "move", id: p.id, col, row });
      }
    }
    return out;
  }
  if (phase === "kick_ball") {
    const trajs = Game.getBallTrajectories(state, state.ball.col, state.ball.row, state.turn.kickPipsLeft, team, state.turn.curveUsed);
    return trajs.filter((t: { cells: unknown[] }) => t.cells.length).map((t: { cells: { col: number; row: number }[] }) => ({ t: "kick", ...t.cells[t.cells.length - 1] }));
  }
  if (phase === "post_goal") {
    const spaces = team === "yellow" ? Game.BOARD.yellowKeeperSpaces : Game.BOARD.blueKeeperSpaces;
    return spaces.map((s: { col: number; row: number }) => ({ t: "keeper", col: s.col, row: s.row }));
  }
  return [];
}

export const pick = <T>(xs: T[], r: () => number): T => xs[Math.floor(r() * xs.length)];
