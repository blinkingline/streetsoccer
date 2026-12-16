export const EXPIRE_MS = 7 * 24 * 3600 * 1000; // a game with no move for 7 days is cancelled

export type Team = "yellow" | "blue";
/** The moves of the game (see `applyAction` in game.js); the server rolls every die. */
export type Action =
  | { t: "roll" }
  | { t: "place"; col: number; row: number }
  | { t: "move"; id: string; col: number; row: number }
  | { t: "kick"; col: number; row: number }
  | { t: "keeper"; col: number; row: number };

/** The engine's game state (plain JSON; see createInitialState in game.js). Nothing in it is hidden from either player. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type State = any;

export interface Meta { lastMove: number; cancelled: boolean; expiresAt: number }
/** Names of the signed-in players by seat (null: a guest or an empty seat). */
export type SeatNames = [string | null, string | null];

export type C2S =
  | { t: "hello"; room: string; token?: string }
  | { t: "act"; action: Action }
  | { t: "rematch" };

export type S2C =
  | { t: "welcome"; seat: 0 | 1; token: string; colors: [Team, Team]; state: State; present: [boolean, boolean]; joined: [boolean, boolean]; names: SeatNames; meta: Meta; account: { name: string } | null }
  | { t: "presence"; present: [boolean, boolean]; joined: [boolean, boolean]; names: SeatNames }
  | { t: "update"; state: State; meta: Meta }
  | { t: "reset"; state: State; colors: [Team, Team]; meta: Meta }
  | { t: "cancelled"; meta: Meta }
  | { t: "rematch"; from: 0 | 1 }
  | { t: "full" }
  | { t: "err"; msg: string };

export const ROOM_RE = /^[a-z0-9]{8,24}$/;

/** Plain-JS check that a client action has the right shape (the engine then checks it is legal). */
export function cleanAction(a: unknown): Action | null {
  if (!a || typeof a !== "object") return null;
  const o = a as Record<string, unknown>;
  const int = (n: unknown): n is number => Number.isInteger(n) && Math.abs(n as number) < 100;
  switch (o.t) {
    case "roll": return { t: "roll" };
    case "place": case "kick": case "keeper":
      return int(o.col) && int(o.row) ? ({ t: o.t, col: o.col, row: o.row } as Action) : null;
    case "move":
      return typeof o.id === "string" && /^[yb][0-9]$/.test(o.id) && int(o.col) && int(o.row) ? { t: "move", id: o.id, col: o.col, row: o.row } : null;
    default: return null;
  }
}
