import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { WebSocket } from "ws";
import { RunningServer, startServer } from "./index";
import { EXPIRE_MS, type C2S, type S2C, type State, type Team } from "../src/protocol";
import { COOKIE, signSession } from "../vendor/geebkit/session";
import type { GameEvent } from "../vendor/geebkit/hub-client";
import { Game, legalActions, pick, rng } from "../test/bot";

const dirs: string[] = []; const servers: RunningServer[] = [];
afterEach(async () => { for (const s of servers.splice(0)) await s.close(); for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

async function boot(o: { dir?: string; now?: () => number; geeb?: Parameters<typeof startServer>[0]["geeb"]; maxMsgPerSec?: number } = {}) {
  const d = o.dir ?? mkdtempSync(path.join(tmpdir(), "ss-")); if (!o.dir) dirs.push(d);
  const s = await startServer({ port: 0, dataDir: d, host: "127.0.0.1", now: o.now, geeb: o.geeb, maxMsgPerSec: o.maxMsgPerSec }); servers.push(s);
  return { s, d };
}
function client(port: number, headers?: Record<string, string>) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers }); const inbox: S2C[] = [];
  const waiters: ((m: S2C) => boolean)[] = [];
  ws.on("message", (raw) => { const m = JSON.parse(raw.toString()) as S2C; inbox.push(m); for (let i = waiters.length - 1; i >= 0; i--) if (waiters[i](m)) waiters.splice(i, 1); });
  const open = new Promise<void>((r) => ws.on("open", () => r()));
  return {
    ws, inbox, open, state: null as State | null,
    send: (m: C2S) => ws.send(JSON.stringify(m)),
    next: <T extends S2C["t"]>(t: T) => new Promise<Extract<S2C, { t: T }>>((res) => {
      const hit = inbox.find((m) => m.t === t); if (hit) { inbox.splice(inbox.indexOf(hit), 1); res(hit as never); return; }
      waiters.push((m) => { if (m.t !== t) return false; inbox.splice(inbox.indexOf(m), 1); res(m as never); return true; });
    }),
  };
}
const room = "abcdefgh12";

describe("server", () => {
  it("seats two players, rolls the dice itself, refuses bad or out-of-turn moves, and survives a restart", async () => {
    let { s, d } = await boot();
    const a = client(s.port), b = client(s.port), c = client(s.port); await a.open; await b.open; await c.open;
    a.send({ t: "hello", room }); const wa = await a.next("welcome");
    expect(wa.seat).toBe(0); expect(wa.colors).toEqual(["yellow", "blue"]); expect(wa.joined).toEqual([true, false]);
    a.send({ t: "act", action: { t: "roll" } });
    expect((await a.next("err")).msg).toMatch(/waiting for your friend/i);
    b.send({ t: "hello", room }); const wb = await b.next("welcome");
    expect(wb.seat).toBe(1); await a.next("presence"); // a's own arrival
    expect((await a.next("presence")).joined).toEqual([true, true]);
    c.send({ t: "hello", room }); await c.next("full");

    // the server rolls: either player can ask, and the result is the same for both
    b.send({ t: "act", action: { t: "roll" } });
    const u = await a.next("update"); await b.next("update");
    expect(u.state.turn.phase).toBe("setup_place");
    expect(u.state.setup.yellowRoll).not.toBe(u.state.setup.blueRoll);
    const first: Team = u.state.setup.firstPlayer, second: Team = first === "yellow" ? "blue" : "yellow";
    const seatOf = (t: Team) => [a, b][wa.colors.indexOf(t)];

    // junk and out-of-turn moves are refused, and change nothing
    seatOf(second).send({ t: "act", action: { t: "place", col: 1, row: 1 } });
    expect((await seatOf(second).next("err")).msg).toMatch(/not allowed/i);
    seatOf(first).send({ t: "act", action: { t: "place", col: "x" } as never });
    expect((await seatOf(first).next("err")).msg).toMatch(/not allowed/i);
    seatOf(first).send({ t: "act", action: { t: "teleport" } as never });
    expect((await seatOf(first).next("err")).msg).toMatch(/not allowed/i);
    const goalie = first === "yellow" ? { col: 0, row: 2 } : { col: 9, row: 2 };
    seatOf(first).send({ t: "act", action: { t: "place", ...goalie } });
    const placed = await b.next("update"); await a.next("update");
    expect(placed.state.players[first]).toHaveLength(1);

    // a restart keeps the game and the seats
    await s.close(); servers.length = 0;
    ({ s } = await boot({ dir: d }));
    const a2 = client(s.port); await a2.open;
    a2.send({ t: "hello", room, token: wa.token });
    const back = await a2.next("welcome");
    expect(back.seat).toBe(0); expect(back.state.players[first]).toHaveLength(1); expect(back.joined).toEqual([true, true]);
  });

  it("plays a whole game between two clients, reports it to the hub, and rematches with the colours swapped", async () => {
    const sent: GameEvent[] = [];
    const geeb = { secret: "sekrit", send: (e: GameEvent) => sent.push(e) };
    const cookie = (n: string) => ({ cookie: `${COOKIE}=${signSession("sekrit", { sub: "u:" + n, name: n })}` });
    const { s } = await boot({ geeb, maxMsgPerSec: 100000 });
    const a = client(s.port, cookie("Ann")), b = client(s.port, cookie("Bob")); await a.open; await b.open;
    a.send({ t: "hello", room }); a.state = (await a.next("welcome")).state;
    b.send({ t: "hello", room }); const wb = await b.next("welcome"); b.state = wb.state;
    expect(wb.names).toEqual(["Ann", "Bob"]);
    const cs = [a, b];
    let colors: [Team, Team] = wb.colors, updates = 0;
    cs.forEach((c) => c.ws.on("message", (raw) => { const m = JSON.parse(raw.toString()) as S2C; if (m.t === "update" || m.t === "reset") { c.state = m.state; if (c === a) updates++; if (m.t === "reset") colors = m.colors; } }));

    const r = rng(3);
    for (let n = 0; n < 4000 && a.state!.turn.phase !== "end"; n++) {
      const acting = Game.whoActs(a.state) as Team[];
      const team = pick(acting, r);
      const options = legalActions(a.state!, team);
      expect(options.length).toBeGreaterThan(0);
      const from = updates;
      cs[colors.indexOf(team)].send({ t: "act", action: pick(options, r) });
      for (let w = 0; w < 500 && updates === from; w++) await new Promise((x) => setTimeout(x, 1));
      expect(updates).toBeGreaterThan(from); // every offered move was accepted
    }
    expect(a.state!.turn.phase).toBe("end");
    expect(b.state).toEqual(a.state);

    const last = sent.at(-1)!;
    expect(last.status).toBe("over"); expect(last.game).toBe("streetsoccer");
    const win = Game.winnerOf(a.state) as Team | null;
    expect(last.result?.winners).toEqual(win ? [colors.indexOf(win)] : []);
    expect(last.result?.scores).toEqual(colors.map((c) => a.state!.score[c]));
    expect(last.players.map((p) => p?.name)).toEqual(["Ann", "Bob"]);

    a.send({ t: "act", action: { t: "roll" } }); expect((await a.next("err")).msg).toMatch(/not allowed/i); // nothing after full time
    a.send({ t: "rematch" }); expect((await b.next("rematch")).from).toBe(0);
    b.send({ t: "rematch" });
    const reset = await a.next("reset"); await b.next("reset");
    expect(reset.colors).toEqual(["blue", "yellow"]);
    expect(reset.state.turn.phase).toBe("setup_choose_first"); expect(reset.state.score).toEqual({ yellow: 0, blue: 0 });
    expect(sent.at(-1)!.status).toBe("active");
  }, 120000);

  it("lists whose move it is for the hub's turn queue", async () => {
    const sent: GameEvent[] = [];
    const geeb = { secret: "sekrit", send: (e: GameEvent) => sent.push(e) };
    const cookie = (n: string) => ({ cookie: `${COOKIE}=${signSession("sekrit", { sub: "u:" + n, name: n })}` });
    const { s } = await boot({ geeb });
    const a = client(s.port, cookie("Ann")), b = client(s.port, cookie("Bob")); await a.open; await b.open;
    a.send({ t: "hello", room }); await a.next("welcome"); b.send({ t: "hello", room }); await b.next("welcome");
    expect(sent.at(-1)!.turns).toEqual([0, 1]); // both roll for the first placement
    a.send({ t: "act", action: { t: "roll" } }); await a.next("update");
    expect(sent.at(-1)!.turns).toHaveLength(1);
  });

  it("cancels an idle game and tells both players", async () => {
    let t = 1_000_000;
    const { s } = await boot({ now: () => t });
    const a = client(s.port), b = client(s.port); await a.open; await b.open;
    a.send({ t: "hello", room }); await a.next("welcome"); b.send({ t: "hello", room }); await b.next("welcome");
    t += EXPIRE_MS + 1000; s.sweepNow();
    expect((await a.next("cancelled")).meta.cancelled).toBe(true); await b.next("cancelled");
  });
});
