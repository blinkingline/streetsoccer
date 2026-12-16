// Online play for the page in index.html: the connection, the "send this link to a friend" screen, who is here,
// the hub links (sign in, next game, Log to BGG) and rematches. index.html keeps the board and all the game input;
// it talks to this file through window.SSOnline.
import { Net, NetStatus, getToken, saveToken } from './net';
import type { Action, Meta, S2C, SeatNames, State, Team } from './protocol';
import { NextInfo, PlayInfo, bggButtonHtml, fetchNext, fetchPlay, logPlayOnBgg, parseRoomHash, playSummary, seatLink, signInUrl, watchLogged } from '../vendor/geebkit/client';

declare const HUB_URL: string; // set at build time (scripts/build.mjs)
const HUB = HUB_URL;
const GAME = 'streetsoccer';
const BGG_ID = 3421; // BoardGameGeek id of Street Soccer

export interface Hooks {
  /** A new game state arrived from the server (the first one, a move, or a rematch). */
  state(s: State, why: 'welcome' | 'update' | 'reset'): void;
  /** Something about the connection changed (who is here, reconnecting, ...): redraw. */
  changed(): void;
}

interface Online {
  room: string; net: Net; state: State | null; seat: 0 | 1; colors: [Team, Team]; status: NetStatus;
  present: [boolean, boolean]; joined: [boolean, boolean]; names: SeatNames; account: { name: string } | null;
  meta: Meta | null; next: NextInfo | null; play: PlayInfo | null; full: boolean; rematchAsked: boolean; oppRematch: boolean; hooks: Hooks;
}
let o: Online | null = null;
let nextTimer = 0, toastTimer = 0;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e;
}
function toast(msg: string) {
  document.getElementById('toast')?.remove();
  const t = el('div', undefined, msg); t.id = 'toast'; document.body.appendChild(t);
  clearTimeout(toastTimer); toastTimer = window.setTimeout(() => t.remove(), 3500);
}
function button(text: string, cls: string, on: () => void): HTMLButtonElement {
  const b = el('button', cls, text); b.onclick = on; return b;
}

const myTeam = (): Team => (o ? o.colors[o.seat] : 'yellow');
const oppName = (): string => (o ? (o.names[1 - o.seat] ?? 'Your friend') : 'The computer');
/** The opponent, mid-sentence. */
const oppMid = (): string => (o ? (o.names[1 - o.seat] ?? 'your friend') : 'the computer');
const bothHere = () => !!o && o.joined[0] && o.joined[1];

function onMsg(on: Online, m: S2C) {
  if (o !== on) return;
  switch (m.t) {
    case 'welcome':
      on.seat = m.seat; on.colors = m.colors; on.account = m.account; saveToken(on.room, m.token); on.present = m.present; on.joined = m.joined;
      on.names = m.names; on.meta = m.meta; on.state = m.state; on.hooks.state(m.state, 'welcome'); refreshNext(on.room); break;
    case 'presence': on.present = m.present; on.joined = m.joined; on.names = m.names; break;
    case 'update': on.state = m.state; on.meta = m.meta; on.hooks.state(m.state, 'update'); refreshNext(on.room); break;
    case 'reset': on.state = m.state; on.colors = m.colors; on.meta = m.meta; on.rematchAsked = false; on.oppRematch = false; on.play = null; on.hooks.state(m.state, 'reset'); break;
    case 'cancelled': on.meta = m.meta; break;
    case 'rematch': on.oppRematch = true; break;
    case 'full': on.full = true; break;
    case 'err': toast(m.msg); break;
  }
  on.hooks.changed();
}

/** Who is signed in, the player's next waiting game, and (when it is over) what the hub knows about this play. */
function refreshNext(room: string) {
  if (!HUB) return;
  clearTimeout(nextTimer);
  nextTimer = window.setTimeout(async () => {
    if (!o || o.room !== room || !o.account) return;
    const n = await fetchNext(HUB, GAME, room);
    if (n && o && o.room === room) { o.next = n; o.hooks.changed(); }
    if (o && o.room === room && o.state?.turn.phase === 'end') { const pl = await fetchPlay(HUB, GAME, room); if (pl && o && o.room === room) { o.play = pl; o.hooks.changed(); } }
  }, 700);
}

const SSOnline = {
  hub: HUB || 'https://games.geeb.us',
  get active() { return !!o; },
  /** `#/g/<room>` in the address: the room to play in (also files away a private seat token from the link), or null. */
  roomFromHash(): string | null {
    const m = parseRoomHash(location.hash);
    if (m?.token) { saveToken(m.room, m.token); history.replaceState(null, '', `${location.pathname}${location.search}#/g/${m.room}`); }
    return m ? m.room : null;
  },
  get room() { return o?.room ?? null; },
  newRoom(): string { return Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 14).replace(/[^a-z0-9]/g, 'x'); },
  start(room: string, hooks: Hooks) {
    SSOnline.stop();
    const on: Online = {
      room, state: null, seat: 0, colors: ['yellow', 'blue'], status: 'connecting', present: [false, false], joined: [false, false], names: [null, null],
      account: null, meta: null, next: null, play: null, full: false, rematchAsked: false, oppRematch: false, hooks,
      net: new Net(room, { status: (st) => { on.status = st; hooks.changed(); }, msg: (m) => onMsg(on, m) }),
    };
    o = on; on.net.connect(); hooks.changed();
  },
  stop() { if (o) { o.net.close(); o = null; clearTimeout(nextTimer); } },
  send(a: Action) { o?.net.send({ t: 'act', action: a }); },
  team: myTeam,
  /** Connected, both players seated and the game still on: moves may be sent. */
  canAct(): boolean { return !!o && !!o.state && o.status === 'open' && bothHere() && !o.meta?.cancelled; },
  oppName,
  oppMid,
  /** Scoreboard labels. */
  labels(): Record<Team, string> {
    const cut = (s: string) => s.length > 10 ? s.slice(0, 9) + '…' : s;
    const out: Record<Team, string> = { yellow: 'YELLOW', blue: 'BLUE' };
    if (!o) return out;
    for (const t of ['yellow', 'blue'] as Team[]) {
      const i = o.colors.indexOf(t);
      out[t] = `${t.toUpperCase()} · ${i === o.seat ? 'You' : cut(o.names[i] ?? 'Friend')}`;
    }
    return out;
  },

  /** Fill `host` with the screen that has to come before play (joining, the invite link, a full game ...). Returns false when the game can be shown. */
  renderOverlay(host: HTMLElement, toMenu: () => void): boolean {
    if (!o) return false;
    const on = o;
    const page = (title: string, ...nodes: (Node | string)[]) => {
      host.replaceChildren(el('h1', undefined, '⚽ StreetSoccer'), el('h2', undefined, title));
      for (const n of nodes) host.append(typeof n === 'string' ? Object.assign(el('p'), { textContent: n }) : n);
      return true;
    };
    if (on.full) {
      const nodes: (Node | string)[] = ['This game already has two players. If you are one of them, open your own link, or sign in with the Google account you played with.'];
      if (HUB) { const a = el('a', 'btn btn-primary', 'Sign in'); a.href = signInUrl(HUB, location.href); a.style.cssText = 'display:inline-block;text-decoration:none'; nodes.push(a); }
      nodes.push(button('Menu', 'btn btn-secondary', toMenu));
      return page('Game full', ...nodes);
    }
    if (on.status === 'replaced') return page('Playing elsewhere', 'You are now playing this game on another device.', button('Play here instead', 'btn btn-primary', () => on.net.reconnect()));
    if (on.meta?.cancelled) return page('Game cancelled', 'This game was cancelled after 7 days without a move.', button('Menu', 'btn btn-primary', toMenu));
    if (!on.state) return page(on.status === 'unreachable' ? 'Cannot reach the game' : 'Joining…', on.status === 'unreachable' ? 'The game server could not be reached. Check your connection and reload.' : 'Joining the game…', button('Menu', 'btn btn-secondary', toMenu));
    if (!bothHere()) {
      const link = `${location.origin}${location.pathname}#/g/${on.room}`;
      const inp = el('input'); inp.readOnly = true; inp.value = link; inp.onclick = () => inp.select();
      inp.style.cssText = 'width:min(86%,420px);padding:6px 8px;font:inherit;border:2px solid var(--ink);border-radius:8px;background:#fff;color:var(--ink)';
      const copy = button('Copy link', 'btn btn-primary', async () => { try { await navigator.clipboard.writeText(link); toast('Link copied'); } catch { inp.select(); } });
      const nodes: (Node | string)[] = ['Send this link to a friend to start:', inp, copy, 'The game is saved: you can close this page and come back to the same link. The first to open the link plays Yellow.'];
      if (!on.account && HUB) { const a = el('a', undefined, 'Sign in'); a.href = signInUrl(HUB, location.href); const p = el('p'); p.append(a, ' to see this game on your Games Hub list and get an email when it is your turn.'); nodes.push(p); }
      nodes.push(button('Menu', 'btn btn-secondary', toMenu));
      return page('Waiting for your friend', ...nodes);
    }
    return false;
  },

  /** The one-line status above the pitch: who is here, sign-in, next game, private seat link. */
  renderBar(host: HTMLElement) {
    host.replaceChildren();
    const on = o; if (!on || !on.state || !bothHere() || on.meta?.cancelled || on.status === 'replaced') return;
    if (on.status !== 'open') { host.textContent = 'Reconnecting…'; return; }
    host.append(`${oppName()} ${on.present[1 - on.seat] ? 'is here' : 'is away (they will see their turn when they return)'}`);
    if (on.account) {
      host.append(` · Signed in as ${on.account.name}`);
      if (on.next?.next) { host.append(' · '); const a = el('a', undefined, `Next game (${on.next.count}) →`); a.href = on.next.next.url; host.append(a); }
    } else {
      if (HUB) { host.append(' · '); const a = el('a', undefined, 'Sign in'); a.href = signInUrl(HUB, location.href); host.append(a); }
      const tok = getToken(on.room);
      if (tok) {
        const d = button('📱 Other device', 'btn small alt', async () => {
          const url = seatLink(location.origin + location.pathname, on.room, tok);
          if (typeof navigator.share === 'function') { try { await navigator.share({ title: 'Street Soccer: my seat', text: 'Private link to continue my game on another device. Do not share with your opponent.', url }); } catch { /* cancelled */ } return; }
          try { await navigator.clipboard.writeText(url); toast('Private seat link copied: open it on your other device'); } catch { prompt('Private link: open it on your other device (do not share it with your opponent)', url); }
        });
        host.append(' ', d);
      }
    }
  },

  /** Buttons for the full-time screen: rematch (colours swap), Log to BGG, menu. */
  endButtons(host: HTMLElement, toMenu: () => void) {
    const on = o; if (!on) return;
    const again = button(on.rematchAsked ? 'Waiting for friend…' : on.oppRematch ? 'Accept rematch (colours swap)' : 'Rematch (colours swap)', 'btn btn-primary', () => {
      if (on.rematchAsked) return; on.rematchAsked = true; on.net.send({ t: 'rematch' }); on.hooks.changed();
    });
    again.disabled = on.rematchAsked || !on.present[1 - on.seat];
    host.append(again);
    if (on.account) {
      const w = el('span'); w.innerHTML = ' ' + bggButtonHtml(HUB, on.next?.user, on.play?.logged);
      const b = w.querySelector<HTMLElement>('#o-bgg');
      if (b) b.onclick = async () => {
        const room = on.room;
        const r = await logPlayOnBgg(HUB, on.next?.user, GAME, room, BGG_ID, playSummary(on.play, "Street Soccer, played online. Location: Gee's Game Hub."));
        toast(r.message);
        if (r.logged) { if (on.play) on.play.logged = true; on.hooks.changed(); } else watchLogged(HUB, GAME, room, (i) => { if (o?.room === room) { o.play = i; o.hooks.changed(); } });
      };
      if (w.querySelector('.btn')) host.append(w);
    }
    host.append(' ', button('Menu', 'btn btn-secondary', toMenu));
  },
};

(window as unknown as { SSOnline: typeof SSOnline }).SSOnline = SSOnline;
