import fs from "node:fs";
import path from "node:path";
import type { SessionUser } from "../vendor/geebkit/session";
import type { State, Team } from "../src/protocol";

export interface SavedRoom {
  id: string; state: State; colors: [Team, Team]; created: number; lastMove: number; cancelled: boolean;
  tokens: [string | null, string | null]; users?: [SessionUser | null, SessionUser | null];
}

/** One JSON file per room under `dir`; writes go to a temp file first so a crash never leaves half a game. */
export class Store {
  constructor(private dir: string) { fs.mkdirSync(dir, { recursive: true }); }
  private file(id: string) { return path.join(this.dir, `${id}.json`); }
  save(r: SavedRoom) { const f = this.file(r.id); fs.writeFileSync(f + ".tmp", JSON.stringify(r)); fs.renameSync(f + ".tmp", f); }
  remove(id: string) { try { fs.unlinkSync(this.file(id)); } catch { /* already gone */ } }
  loadAll(): SavedRoom[] {
    const out: SavedRoom[] = [];
    for (const f of fs.readdirSync(this.dir)) {
      if (!f.endsWith(".json")) continue;
      try { out.push(JSON.parse(fs.readFileSync(path.join(this.dir, f), "utf8"))); } catch { /* skip a damaged file */ }
    }
    return out;
  }
}
