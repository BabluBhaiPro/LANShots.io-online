// The always-online version: the same game (server/game.js), but on Cloudflare instead of a PC. Set up with wrangler.jsonc, see README.md "Always online".
// Cloudflare hands out the files in client/ by itself. Only /play and /entrance (the connection of a player, client/src/net.js) and /account (cloud/account.js) come here.
import { createGame, ROOM_PATH } from '../server/game.js';
import { GameMap } from '../client/src/map.js';
import { MAPS, SKINS } from './lists.js';
import { account, addMatch, Account } from './account.js';
export { Account };

export default {
  fetch(req, env) {
    const { pathname } = new URL(req.url);
    if (pathname === '/entrance') return new Response(env.PLAY_AT || '', { headers: { 'cache-control': 'no-store' } }); // the second address for the same room, if there is one (cloud/entrance)
    if (pathname === '/account') return account(req, env);
    const play = ROOM_PATH.exec(pathname); if (!play) return env.ASSETS.fetch(req);
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Open the start page to play', { status: 426 });
    return env.ROOM.get(env.ROOM.idFromName(play[1] ? 'room ' + play[1] : 'room'), { locationHint: 'apac' }).fetch(req); // one room for everybody and one for every code. apac = the computer is in Asia (only the very first visit decides)
  },
};

// Gives a Cloudflare connection the few functions that the game knows from the Node version
export function wrap(ws) {
  const on = {}, emit = (k, v) => (on[k] || []).forEach(f => f(v)); let open = true;
  const gone = () => { if (open) { open = false; emit('close'); } }, close = () => { try { ws.close(1000); } catch {} gone(); };
  ws.addEventListener('message', e => { if (e.data === '{"t":"hb"}') emit('pong'); else if (typeof e.data === 'string' && e.data.length < 4096) emit('message', e.data); });
  ws.addEventListener('close', close); ws.addEventListener('error', close);
  return { far: true, get readyState() { return open ? 1 : 3; }, on: (k, f) => { (on[k] ||= []).push(f); }, send: s => { if (open) try { ws.send(s); } catch { gone(); } }, ping: () => ws.send('{"t":"hb"}'), close, terminate: close };
}

const buffers = new Map(), ready = new Map(); // map files and finished maps: rooms that run on the same computer share them
const mapOf = f => { if (!ready.has(f)) ready.set(f, new GameMap(buffers.get(f))); return ready.get(f); };

export class Room { // lives as long as somebody is connected
  constructor(state, env) { this.state = state; this.env = env; this.game = null; }
  async load(link, room) {
    await Promise.all(MAPS.map(async m => { if (buffers.has(m.file)) return; const r = await this.env.ASSETS.fetch(new Request('https://files/' + m.file.split('/').map(encodeURIComponent).join('/'))); if (!r.ok) throw new Error('Missing map ' + m.file); buffers.set(m.file, await r.arrayBuffer()); }));
    return createGame({ maps: MAPS, skins: SKINS, link, room, loadMap: mapOf, played: (acc, r) => { const p = addMatch(this.env, acc, r).catch(e => console.log('Result not saved: ' + e.message)); if (this.state.waitUntil) this.state.waitUntil(p); } });
  }
  async fetch(req) {
    const { origin, pathname } = new URL(req.url);
    try { this.game = await (this.loading ||= this.load(origin, (ROOM_PATH.exec(pathname) || [])[1] || '')); } catch (e) { this.loading = null; throw e; }
    const { 0: theirs, 1: ours } = new WebSocketPair(); ours.accept(); this.game.connect(wrap(ours));
    return new Response(null, { status: 101, webSocket: theirs });
  }
}
