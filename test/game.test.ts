import { describe, expect, it } from "vitest";
import { Game, legalActions, pick, rng } from "./bot";
import type { Team } from "../src/protocol";

/** Plays a whole game with random legal moves; returns the final state and how many moves it took. */
function playOut(seed: number) {
  const r = rng(seed);
  Game.setRandom(r);
  let s = Game.startGame("expert");
  let moves = 0;
  while (s.turn.phase !== "end") {
    const acting = Game.whoActs(s) as Team[];
    expect(acting.length).toBeGreaterThan(0);
    const team = pick(acting, r);
    const options = legalActions(s, team);
    if (!options.length) throw new Error(`seed ${seed}: ${team} has nothing legal in phase ${s.turn.phase} (minute ${s.turn.minute})`);
    const next = Game.applyAction(s, team, pick(options, r));
    if (!next) throw new Error(`seed ${seed}: a move offered as legal was refused (${s.turn.phase})`);
    s = next; moves++;
    if (moves > 5000) throw new Error(`seed ${seed}: game never ended`);
  }
  return { s, moves };
}

describe("the shared engine", () => {
  it("plays 40 random games to the end with every offered move accepted", () => {
    for (let seed = 1; seed <= 60; seed++) {
      const { s } = playOut(seed);
      expect(s.turn.minute).toBeGreaterThanOrEqual(26);
      const w = Game.winnerOf(s);
      if (s.score.yellow !== s.score.blue) expect(w).toBe(s.score.yellow > s.score.blue ? "yellow" : "blue");
    }
  });

  it("refuses moves from the wrong team, in the wrong phase, or off the legal list", () => {
    Game.setRandom(rng(7));
    let s = Game.startGame("expert");
    expect(Game.applyAction(s, "yellow", { t: "kick", col: 1, row: 1 })).toBeNull();
    expect(Game.applyAction(s, "yellow", { t: "place", col: 1, row: 1 })).toBeNull();
    s = Game.applyAction(s, "blue", { t: "roll" });
    expect(s.turn.phase).toBe("setup_place");
    const first = s.setup.currentPlayer as Team, second = first === "yellow" ? "blue" : "yellow";
    expect(Game.applyAction(s, second, legalActions(s, first)[0])).toBeNull(); // not your placement
    expect(Game.applyAction(s, first, { t: "place", col: 20, row: 1 })).toBeNull();
    expect(Game.applyAction(s, first, { t: "place", col: "1", row: 1 })).toBeNull();
    expect(Game.applyAction(s, first, { t: "frob" })).toBeNull();
    expect(Game.applyAction(s, first, null)).toBeNull();
    const before = JSON.stringify(s);
    expect(Game.applyAction(s, first, legalActions(s, first)[0])).not.toBeNull();
    expect(JSON.stringify(s)).toBe(before); // the old state is never changed
  });

  it("only lets the player to move roll, move and kick", () => {
    const r = rng(11);
    Game.setRandom(r);
    let s = Game.startGame("expert");
    while (s.turn.phase !== "roll") {
      const t = pick(Game.whoActs(s) as Team[], r);
      s = Game.applyAction(s, t, pick(legalActions(s, t), r));
    }
    const mover = s.turn.coach as Team, idle = mover === "yellow" ? "blue" : "yellow";
    expect(Game.applyAction(s, idle, { t: "roll" })).toBeNull();
    s = Game.applyAction(s, mover, { t: "roll" });
    expect(s.turn.phase).toBe("select_player");
    const mv = legalActions(s, mover)[0] as { t: "move"; id: string; col: number; row: number };
    expect(Game.applyAction(s, idle, mv)).toBeNull();
    const theirs = s.players[idle][0].id;
    expect(Game.applyAction(s, mover, { ...mv, id: theirs })).toBeNull(); // can't move the other side's player
    expect(Game.applyAction(s, mover, { ...mv, col: 99 })).toBeNull();
  });
});
