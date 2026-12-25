// The game itself: lobby, teams, matches, guns, hits, bots. It knows nothing about files or web servers, so the same rules run in two places:
// server/server.js (Node: LAN and start-online.bat) and cloud/worker.js (Cloudflare: always online).
import { MAP_FILE } from '../client/src/map.js';
import { CONFIG, weaponOf, WEAPON_IDS, MELEE_IDS, SIDEARMS, POWER_IDS, limitsOf } from '../client/src/config.js';
import { falloff, rayPlayer, randomInCone } from '../client/src/combat.js';
import { Bots } from './bots.js';
import { Powers } from './powers.js';
import { Kunais } from './kunai.js';
import { Objectives } from './modes.js';

export const ROOM_PATH = /^\/play(?:\/([A-Z]{4}))?$/; // where players connect: /play = the room for everybody, /play/ABCD = a private room
const MAX_PLAYERS = 10, MAX_LINKS = 60; // links = connections: online a player opens a few, keeps the quickest and closes the others (client/src/net.js)

// maps = [{ file, name }], SKINS = [names], loadMap(file) -> GameMap, link = online address ('' = LAN only), room = code of a private room ('' = the room for everybody), played(acc, result) = saves the result of somebody with an account, env = numbers for tests (END_MS, MIN_MS, WIN_SCORE, PING_MS)
export function createGame({ maps, skins: SKINS, loadMap, link = '', room = '', played = null, env = {} }) {
// ---- Multiplayer, teams, combat. Clients report position; the SERVER decides hits, health, kills, ammo and match state. ----
const loaded = new Map(); let map = loadMap(MAP_FILE); loaded.set(MAP_FILE, map);
function useMap(file) { // choose another arena in the lobby
  if (file === opts.map || !maps.some(m => m.file === file)) return;
  try { if (!loaded.has(file)) loaded.set(file, loadMap(file)); map = loaded.get(file); opts.map = file; if (opts.bots) bots.nav; }
  catch (e) { console.log(`Map ${file} cannot be used: ${e.message}`); }
}
const M = CONFIG.match, P = CONFIG.player, GG = CONFIG.gunGame, BC = CONFIG.bots;
const END_SCREEN_MS = Number(env.END_MS) || 10000;
const MIN_MS = Number(env.MIN_MS) || 60000; // length of one "minute" of the match timer (env MIN_MS=2000 makes tests fast)
// lobby options: minutes (0 = unlimited), kill limit, game mode, fill the teams with bots up to this size, how good the bots are
const opts = { map: MAP_FILE, time: M.defaultTime, score: Number(env.WIN_SCORE) || M.defaultScore, mode: 'tdm', bots: BC.default, skill: BC.defaultSkill, pw: 1 }; // pw: powers on / off
let matchEnd = 0, endReturn = 0; // timestamps (ms): when the timer runs out / when the end screen returns to the lobby
const players = new Map();
let nextId = 1, phase = 'lobby', score = [0, 0], winner = 0; // phase: lobby | playing | ended. winner = team (solo modes: player id), 0 on 'ended' = draw
const wOf = p => weaponOf(p.wid);
const named = () => [...players.values()].filter(p => p.name);
const humans = () => named().filter(p => !p.bot);
const solo = () => opts.mode === 'ffa' || opts.mode === 'gun'; // everybody is your enemy
const isEnemy = (a, b) => a !== b && (solo() || a.team !== b.team);
const killsCount = () => solo() || opts.mode === 'tdm' || opts.mode === 'melee'; // in the other modes only the goal brings points
const limit = () => opts.mode === 'gun' ? GG.order.length * GG.killsEach : opts.score;
const gunFor = p => opts.mode === 'melee' ? p.nextMelee : opts.mode === 'gun' ? GG.order[Math.min(GG.order.length - 1, Math.floor(p.k / GG.killsEach))] : p.nextWid;
const send = (p, o) => { if (p.ws.readyState === 1) p.ws.send(JSON.stringify(o), { compress: !!p.ws.far }); };
const broadcast = o => { const s = JSON.stringify(o); for (const p of players.values()) if (p.ws.readyState === 1) p.ws.send(s, { compress: !!p.ws.far }); };
const r2 = v => Math.round(v * 100) / 100;

// ---------------- lobby: everyone gets a team on joining (the smaller one); the match begins when ALL players are ready ----------------
const teamSize = t => named().filter(p => p.team === t).length;
function freeSkin() { // a random skin that nobody else is wearing
  const used = new Set(named().map(p => p.skin)), free = SKINS.filter(s => !used.has(s)), list = free.length ? free : SKINS;
  return list[Math.floor(Math.random() * list.length)];
}
function takeSkin(p, id) { // choose a character: free ones, or one that a bot is wearing (the bot changes)
  if (!SKINS.includes(id) || p.skin === id) return; const o = named().find(q => q !== p && q.skin === id); if (o && !o.bot) return;
  p.skin = id; if (o) o.skin = freeSkin();
}
function newPlayer(ws) {
  const p = { id: nextId++, name: '', cools: {}, online: true, team: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, hp: P.maxHp, alive: false, k: 0, d: 0, a: 0, shots: 0, hitsN: 0, streak: 0, multi: 0, lastKill: 0, ws, bot: false, ready: false, inGame: false, skin: SKINS[0],
    wid: CONFIG.defaultWeapon, nextWid: CONFIG.defaultWeapon, nextMelee: MELEE_IDS[0], prim: CONFIG.defaultWeapon, side: SIDEARMS[0], nextSide: SIDEARMS[0], pow: [], nextPow: [...CONFIG.powers.default], pcd: {}, kunai: 0, kunaiAt: 0, heal: 0, blindUntil: 0, shotsInBurst: 0, mags: {}, by: new Map(), hist: [], spawnAt: 0, mag: 0, res: 0, sl: 0, ads: 0, st: 'dead', until: 0, nextShot: 0, heat: 0, lastDamage: -1e9, protectUntil: 0, lastMove: 0, air: false };
  players.set(p.id, p); return p;
}
function syncBots() { // add or remove bots so that each team has opts.bots players (people go first; during a match only those who really play count)
  if (phase === 'ended') return; // toLobby does it when the end screen is over
  if (opts.bots) bots.nav; // prepare the walking map now and not in the first second of the match
  for (const t of [1, 2]) {
    const people = humans().filter(p => phase === 'lobby' || p.inGame), want = people.length ? Math.max(0, opts.bots - people.filter(p => p.team === t).length) : 0, have = named().filter(p => p.bot && p.team === t);
    have.sort((a, b) => b.alive - a.alive);
    while (have.length > want) players.delete(have.pop().id); // dead ones leave first
    for (let i = have.length; i < want; i++) {
      const p = newPlayer({ readyState: 0 }), used = new Set(named().map(q => q.name));
      Object.assign(p, { bot: true, ready: true, team: t, skin: freeSkin(), nextWid: bots.nextGun(), nextMelee: bots.nextMelee(), nextPow: bots.nextPowers() }); p.name = BC.names.find(n => !used.has(n)) || 'Bot ' + p.id;
      if (phase === 'playing') respawn(p);
    }
  }
}
function checkReady() { if (phase === 'lobby' && humans().length && named().every(p => p.ready)) startMatch(); }
function toLobby() {
  phase = 'lobby'; powers.clear(); kunais.clear(); goals.clear();
  for (const p of players.values()) { p.alive = p.inGame = false; p.ready = p.bot; p.st = 'dead'; }
  syncBots(); // people may have come or gone during the match
}
function afterLeaving() { // somebody left the match or the server
  syncBots(); // a bot takes the free place (if bots are on)
  if (phase === 'playing') { // a team emptied out, or no people left: back to the lobby
    const n = [0, 0];
    for (const q of named()) if (q.inGame) n[q.team - 1]++;
    if (!humans().some(q => q.inGame) || (solo() ? n[0] + n[1] < 2 : !n[0] || !n[1])) toLobby();
  } else checkReady(); // maybe everyone was only waiting for the player who left
}
function freeName(name) { // two people with the same name: the second one becomes "Name 2"
  const used = new Set(named().map(q => q.name.toLowerCase())); let s = name;
  for (let i = 2; used.has(s.toLowerCase()); i++) s = `${name.slice(0, 13)} ${i}`;
  return s;
}

// ---------------- weapon: state machine (idle | firing | reloading | dead) ----------------
const fullAmmo = p => { const W = wOf(p); p.mag = W.mag; p.res = W.reserve; };
const sendAmmo = p => send(p, { t: 'ammoUpdate', mag: p.mag, res: Number.isFinite(p.res) ? p.res : -1 }); // -1 = infinite
function setState(p, st, durSec = 0, now = Date.now()) { // changes the weapon state and tells everyone (for animations)
  p.st = st; p.until = now + durSec * 1000;
  broadcast({ t: 'weaponState', id: p.id, st, dur: durSec });
}
function startReload(p, now) {
  const W = wOf(p);
  if (p.mag >= W.mag || p.res <= 0 || p.st === 'reloading') return;
  p.ads = 0; // reloading cancels aiming
  setState(p, 'reloading', W.reload, now);
}
function stepReload(p, now) {
  const W = wOf(p); // called when the reload timer ends
  const take = Math.min(W.mag - p.mag, p.res); p.mag += take; p.res -= take; sendAmmo(p);
  setState(p, 'idle', 0, now);
}

function giveGun(p, id, now) { // put another gun into the player's hands (Q, or the next gun in gun game). Every gun keeps its own magazine.
  if (p.wid === id && p.st !== 'dead') return;
  p.mags[p.wid] = p.mag; p.cools[p.wid] = p.nextShot; p.wid = id; p.mag = p.mags[id] ?? wOf(p).mag; p.res = wOf(p).reserve; p.ads = 0; p.heat = 0; p.nextShot = Math.max(now + CONFIG.switchTime * 1000, p.cools[id] || 0); // switching twice does not skip the sniper's bolt
  send(p, { t: 'weapon', w: id }); sendAmmo(p); setState(p, 'idle', 0, now);
}
// Lag compensation: where was this player at the moment the shooter saw on the screen? (rt = that moment, server time)
function seenAt(q, rt, now) {
  const H = q.hist, t = Math.max(now - CONFIG.lag.maxRewind * 1000, rt);
  if (!Number.isFinite(rt) || rt >= now || !H.length || t >= H[H.length - 1].t) return q;
  for (let i = H.length - 1; i > 0; i--) if (H[i - 1].t <= t) {
    const a = H[i - 1], b = H[i], k = (t - a.t) / (b.t - a.t || 1); return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, sl: b.sl };
  }
  return H[0];
}

// The origin of a shot: trust the client's eye if it is close to our last known position and no wall is in between
// (this fixes "bullets pass through wall edges": our position is up to ~50 ms old, the client's is fresh).
function resolveOrigin(p, m) {
  const srv = { x: p.x, y: p.y + (p.sl === 1 ? P.slide.eye : p.sl === 2 ? P.crouch.eye : P.eye), z: p.z };
  const c = { x: m.ox, y: m.oy, z: m.oz };
  if (![c.x, c.y, c.z].every(Number.isFinite)) return srv;
  const dx = c.x - srv.x, dy = c.y - srv.y, dz = c.z - srv.z, len = Math.hypot(dx, dy, dz);
  if (len > CONFIG.originMaxOffset) return srv;
  if (len > 1e-6 && map.raycast(srv, { x: dx / len, y: dy / len, z: dz / len }, len) < len) return srv;
  return c;
}

function swing(p, dir, o, m, now) { // melee: hits the nearest enemy in front
  const W = wOf(p); p.nextShot = now + 60000 / W.rpm; p.shots++; if (P.endProtectOnFire) p.protectUntil = 0;
  let best = null, bd = W.reach; const flat = Math.hypot(dir.x, dir.z) || 1;
  for (const q of players.values()) if (q.alive && isEnemy(p, q)) {
    const at = seenAt(q, m.rt, now), dx = at.x - o.x, dz = at.z - o.z, d = Math.hypot(dx, dz), dy = at.y + 1 - (o.y - 0.45); if (d > bd || Math.abs(dy) > 1.5) continue;
    if (d > 0.7 && (dx * dir.x + dz * dir.z) / (d * flat) < Math.cos(W.angle * Math.PI / 180)) continue; const c = { x: at.x, y: at.y + (at.sl ? 0.6 : 1.1), z: at.z };
    if (powers.sees2(o, c)) { bd = d; best = q; }
  }
  broadcast({ t: 'shotFired', id: p.id, melee: 1, o: [r2(o.x), r2(o.y), r2(o.z)], hit: best && now >= best.protectUntil ? 1 : 0 });
  if (!best || now < best.protectUntil) return; p.hitsN++;
  const behind = Math.sin(best.yaw) * Math.sin(p.yaw) + Math.cos(best.yaw) * Math.cos(p.yaw) > 0.5; // both look the same way
  damage(best, p, W.dmg * (behind ? W.back : 1), false, p.wid, now);
}
function fire(p, m, now) {
  if (phase !== 'playing' || !p.alive) return;
  const W = wOf(p);
  if (p.st === 'reloading') return;
  if (now < p.nextShot) return;
  if (W.burst && now - p.nextShot > 60000 / W.rpm) p.shotsInBurst = 0; // let go in the middle of a burst
  if (p.mag <= 0) { startReload(p, now); return; } // empty mag + fire = auto reload
  const len = Math.hypot(m.dx, m.dy, m.dz);
  if (!(len > 0) || !Number.isFinite(len)) return;
  const dir = { x: m.dx / len, y: m.dy / len, z: m.dz / len };
  const o = resolveOrigin(p, m); if (W.melee) return swing(p, dir, o, m, now);

  const interval = 60000 / W.rpm;
  p.nextShot = (now - p.nextShot < interval) ? p.nextShot + interval : now + interval; // keeps the RPM exact while holding the trigger
  if (W.burst && ++p.shotsInBurst >= W.burst) { p.shotsInBurst = 0; p.nextShot += W.burstPause * 1000; }
  p.mag--; sendAmmo(p);
  p.st = 'firing'; p.until = p.nextShot;
  if (P.endProtectOnFire) p.protectUntil = 0;

  // spread: stance base + sustained-fire heat, then aiming down sights shrinks it
  const base = p.air ? W.spread.air : p.sl === 1 ? W.spread.slide : now - p.lastMove < 150 ? W.spread.move : p.sl === 2 ? W.spread.crouch : W.spread.stand;
  const aimed = m.ads === undefined ? p.ads : (m.ads ? 1 : 0); // the fire message carries the freshest ADS state
  const deg = (base + p.heat) * (aimed ? W.ads.spreadMult : 1);
  p.heat = Math.min(CONFIG.spread.heatMax, p.heat + W.heatPerShot);

  p.shots++;
  const targets = [...players.values()].filter(q => q.alive && isEnemy(p, q)).map(q => ({ q, at: seenAt(q, m.rt, now) })); // no friendly fire
  const ends = [], hits = new Map(), shields = new Map(); // hits: victim -> { dmg, head } summed over all pellets of this shot; shields: shield -> damage
  for (let i = 0; i < (W.pellets || 1); i++) {
    const d = randomInCone(dir, deg);
    let best = map.raycast(o, d, CONFIG.range), victim = null, head = false; const wall = powers.shieldOnRay(o, d, best); if (wall) best = wall.t;
    for (const { q, at } of targets) {
      const h = rayPlayer(o, d, at);
      if (h && h.t < best) { best = h.t; victim = q; head = h.head; }
    }
    ends.push([r2(o.x + d.x * best), r2(o.y + d.y * best), r2(o.z + d.z * best)]);
    if (wall && !victim) shields.set(wall.zone, (shields.get(wall.zone) || 0) + W.dmg);
    if (victim && now >= victim.protectUntil) { // spawn protection ignores the hit
      const h = hits.get(victim) || { dmg: 0, head: false };
      h.dmg += W.dmg * (head ? W.headMult : 1) * falloff(W.falloff, best); h.head = h.head || head;
      hits.set(victim, h);
    }
  }
  broadcast({ t: 'shotFired', id: p.id, o: [r2(o.x), r2(o.y), r2(o.z)], end: ends[0], ends });
  if (hits.size) p.hitsN++;
  for (const [zone, dmg] of shields) powers.hurtShield(zone, dmg);
  for (const [victim, h] of hits) {
    damage(victim, p, h.dmg, h.head, p.wid, now);
    if (phase !== 'playing') return; // that kill ended the match
  }
}
function damage(victim, p, dmg, head, w, now) { // p hurts victim with gun, grenade or kunai w
  if (!victim.alive || goals.over) return;
  victim.hp -= dmg; victim.lastDamage = now; victim.by.set(p.id, (victim.by.get(p.id) || 0) + dmg);
  if (victim.bot) bots.hurt(victim, p, now);
  const dead = victim.hp <= 0;
  send(p, { t: 'hit', k: 'dealt', dmg: r2(dmg), head, kill: dead, victim: dead ? victim.name : undefined, vid: victim.id });
  send(victim, { t: 'hit', k: 'taken', dmg: r2(dmg), ox: r2(p.x), oz: r2(p.z) });
  if (dead) killPlayer(victim, p, head, now, w);
}

function killPlayer(v, killer, head, now, w) {
  const ago = now - killer.lastKill; killer.lastKill = now; killer.multi = ago < CONFIG.multiKillSec * 1000 ? killer.multi + 1 : 1; killer.streak++;
  let helper = null, most = CONFIG.assistDmg; // the other player who did the most damage gets the assist
  for (const [id, dmg] of v.by) { const q = players.get(id); if (q && q !== killer && dmg >= most) { most = dmg; helper = q; } }
  if (helper) helper.a++;
  v.by.clear(); v.streak = v.multi = 0;
  v.alive = false; v.hp = 0; v.d++; killer.k++; if (killsCount()) score[killer.team - 1]++; goals.died(v, now);
  const left = Math.ceil(killer.hp), len = Math.hypot(v.x - killer.x, v.z - killer.z) || 1;
  if (killer.alive) killer.hp = Math.min(P.maxHp, killer.hp + P.killHeal); // reward: some health back
  v.st = 'dead'; v.until = 0; v.sl = 0; v.ads = 0; v.heal = v.blindUntil = 0;
  broadcast({ t: 'weaponState', id: v.id, st: 'dead', dur: 0 });
  // mu = kills in a row within a few seconds, st = kills since the killer last died, dx/dz = direction of the shot (the body falls that way)
  broadcast({ t: 'kill', killer: killer.name, victim: v.name, head, kid: killer.id, vid: v.id, team: killer.team, w, mu: killer.multi, st: killer.streak, aid: helper ? helper.id : 0, dx: r2((v.x - killer.x) / len), dz: r2((v.z - killer.z) / len) });
  send(v, { t: 'died', by: killer.name, head, respawnMs: opts.mode === 'bomb' ? -1 : P.respawnMs, hp: left, w });
  v.spawnAt = now + P.respawnMs; // from then on the player may press Space to spawn
  if (killsCount() && (solo() ? killer.k : score[killer.team - 1]) >= limit()) return endMatch(solo() ? killer.id : killer.team);
  if (opts.mode === 'gun' && killer.alive && killer.k % GG.killsEach === 0) giveGun(killer, gunFor(killer), now);
}

// Full health, ammo and spawn protection. At the start each team gets its own end of the map;
// later: 12 random open spots are tried and the one farthest from living enemies wins.
function respawn(p, start = false) {
  if (phase !== 'playing' || !p.team || !players.has(p.id) || (!start && !goals.canSpawn(p))) return;
  const [x0, , z0] = map.min, [x1, , z1] = map.max, q = (z1 - z0) / 4;
  let best = null, bestD = -1;
  const ends = !solo() && (start || opts.mode === 'ctf' || opts.mode === 'bomb'); // flags: always on your own side
  for (let i = 0; i < (start && !solo() ? 1 : 12); i++) {
    const s = !ends ? map.randomSpot(x0 + 1, x1 - 1, z0 + 1, z1 - 1)
      : p.team === 1 ? map.randomSpot(x0 + 1, x1 - 1, z0 + 1, z0 + q) : map.randomSpot(x0 + 1, x1 - 1, z1 - q, z1 - 1);
    if (!s) continue;
    let near = 1e9;
    for (const e of players.values()) if (e.alive && isEnemy(p, e)) near = Math.min(near, Math.hypot(e.x - s.x, e.z - s.z));
    if (near > bestD) { bestD = near; best = s; }
  }
  if (!best) best = { x: 0, y: map.max[1] + 1, z: 0 }; // no open spot at all (a very full map): drop in from above
  const now = Date.now();
  if (p.bot && opts.mode !== 'gun' && opts.mode !== 'melee') p.nextWid = bots.nextGun(); if (p.bot) p.nextMelee = bots.nextMelee();
  p.side = p.nextSide; p.pow = opts.pw ? [...p.nextPow] : [];
  p.wid = p.prim = gunFor(p); p.mags = {}; p.cools = {}; p.by.clear(); p.hist = []; // the gun picked in the lobby / on the death screen
  Object.assign(p, { x: best.x, y: best.y, z: best.z, hp: P.maxHp, alive: true, inGame: true, outRound: -1, heat: 0, nextShot: 0, sl: 0, ads: 0,
    lastDamage: -1e9, protectUntil: now + P.spawnProtect * 1000, lastMove: 0, air: false });
  fullAmmo(p); if (p.bot) bots.spawned(p);
  send(p, { t: 'respawn', x: r2(best.x), y: r2(best.y), z: r2(best.z), prot: P.spawnProtect, w: p.wid }); powers.tell(p, now); kunais.give(p, opts.mode === 'melee' ? 0 : CONFIG.kunai.count);
  sendAmmo(p);
  setState(p, 'idle', 0, now);
}
function startMatch() {
  if (phase !== 'lobby' || (solo() ? named().length < 2 : !teamSize(1) || !teamSize(2))) return;
  phase = 'playing'; score = [0, 0]; winner = 0; powers.clear(); kunais.clear();
  matchEnd = opts.time && opts.mode !== 'bomb' ? Date.now() + opts.time * MIN_MS : 0; goals.start(Date.now());
  for (const p of named()) { p.k = p.d = p.a = p.shots = p.hitsN = p.streak = p.multi = p.lastKill = 0; p.alive = false; p.ready = false; p.pcd = {}; }
  for (const p of named()) respawn(p, true);
}
function timeUp() { // higher score wins, equal = draw
  if (!solo()) return endMatch(score[0] > score[1] ? 1 : score[1] > score[0] ? 2 : 0);
  const [a, b] = named().filter(p => p.inGame).sort((x, y) => y.k - x.k); endMatch(a && a.k > (b ? b.k : 0) ? a.id : 0);
}
function record(p, done, won) { if (played && p.acc && p.inGame) played(p.acc, { m: done ? 1 : 0, w: won ? 1 : 0, k: p.k, d: p.d }); } // leaving early: only kills and deaths count
function endMatch(w) { // w = winning team (solo modes: player id), 0 = draw
  for (const p of humans()) record(p, true, w && w === (solo() ? p.id : p.team));
  phase = 'ended'; powers.clear(); kunais.clear(); goals.clear(); winner = w; matchEnd = 0; endReturn = Date.now() + END_SCREEN_MS;
  for (const p of named()) { p.alive = false; p.st = 'dead'; }
  setTimeout(() => { if (phase === 'ended') toLobby(); }, END_SCREEN_MS);
}

// ---------------- connections ----------------
// ws needs: send(text, options), close(), terminate(), ping(), readyState, far, on('message' | 'close' | 'pong' | 'error')
function connect(ws) {
  const full = () => { ws.send(JSON.stringify({ t: 'full' })); ws.close(); };
  if (humans().length >= MAX_PLAYERS || [...players.values()].filter(p => !p.bot).length >= MAX_LINKS) return full();
  const p = newPlayer(ws); run();
  send(p, { t: 'welcome', id: p.id, maps, skins: SKINS, link, room, n: humans().length }); let count = 0, second = 0;
  ws.on('pong', () => { p.online = true; });
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    const now = Date.now(); if (now - second > 1000) { second = now; count = 0; } if (++count > 500) return ws.terminate(); // nobody can flood the server
    if (m.t === 'ping') return send(p, { t: 'pong', c: Number(m.c) || 0 });
    if (m.t === 'join' && !p.name) {
      if (humans().length >= MAX_PLAYERS) return full(); // somebody else took the last place
      const skin = freeSkin(), people = humans(), team = people.filter(q => q.team === 2).length < people.filter(q => q.team === 1).length ? 2 : 1; // the team with fewer people
      p.name = freeName(String(m.name || '').trim().slice(0, 16) || 'Player'); p.skin = skin; p.team = team; takeSkin(p, m.skin); if (typeof m.acc === 'string' && m.acc.length < 120) p.acc = m.acc; // the key of an account: never sent to anybody
      if (phase === 'lobby') syncBots(); // during a match a bot makes room when you really join
    } else if (!p.name) {
      return;
    } else if (m.t === 'team' && (m.team === 1 || m.team === 2)) {
      if (!p.inGame) { p.team = m.team; p.ready = false; if (phase === 'lobby') syncBots(); } // only before you are in the match
    } else if (m.t === 'loadout') { // choose a gun: it becomes active at the next spawn (match start, respawn, joining a match)
      if (WEAPON_IDS.includes(m.w)) p.nextWid = m.w;
      if (MELEE_IDS.includes(m.m)) p.nextMelee = m.m;
      if (SIDEARMS.includes(m.s)) p.nextSide = m.s;
      if (Array.isArray(m.p)) { const l = [...new Set(m.p)].filter(k => POWER_IDS.includes(k)); if (l.length === CONFIG.powers.pick) p.nextPow = l; }
    } else if (m.t === 'skin') { // choose a character, outside a match
      if (!p.inGame) takeSkin(p, m.s);
    } else if (m.t === 'opts') { // match options, only in the lobby
      if (phase === 'lobby') {
        if (M.timeMinutes.includes(m.time)) opts.time = m.time;
        if (Object.hasOwn(CONFIG.modes, m.mode) && m.mode !== opts.mode) { opts.mode = m.mode; if (!limitsOf(m.mode)[0].includes(opts.score)) opts.score = limitsOf(m.mode)[1]; }
        if (limitsOf(opts.mode)[0].includes(m.score)) opts.score = m.score;
        if (m.map) useMap(m.map);
        if (Object.hasOwn(BC.skills, m.skill)) opts.skill = m.skill;
        if (m.pw === 0 || m.pw === 1) opts.pw = m.pw;
        if (BC.fill.includes(m.bots) && m.bots !== opts.bots) { opts.bots = m.bots; syncBots(); }
        checkReady(); // e.g. everybody was ready and only the bots were missing
      }
    } else if (m.t === 'ready') { // lobby: ready / not ready. While a match is running it means "let me in"
      if (phase === 'lobby') { p.ready = !!m.r; checkReady(); }
      else if (phase === 'playing' && !p.inGame) { p.k = p.d = p.a = p.shots = p.hitsN = p.streak = p.multi = 0; p.inGame = true; syncBots(); respawn(p); if (!p.alive) send(p, { t: 'died', by: '', respawnMs: -1 }); }
    } else if (m.t === 'leave') { // leave the match, but stay in the room
      if (phase === 'playing' && p.inGame) { record(p); p.alive = p.inGame = p.ready = false; p.hp = 0; p.sl = p.ads = 0; p.by.clear(); goals.left(p); setState(p, 'dead'); afterLeaving(); }
    } else if (m.t === 'spawn') { // Space on the death screen
      if (phase === 'playing' && p.inGame && !p.alive && now >= p.spawnAt) respawn(p);
    } else if (m.t === 'state' && p.alive) {
      if (Number.isFinite(m.x) && Number.isFinite(m.z) && Math.hypot(m.x - p.x, m.z - p.z) > 0.04) p.lastMove = now;
      for (const k of ['x', 'y', 'z', 'yaw', 'pitch']) if (Number.isFinite(m[k])) p[k] = m[k];
      p.x = Math.max(map.min[0], Math.min(map.max[0], p.x)); p.z = Math.max(map.min[2], Math.min(map.max[2], p.z)); p.y = Math.max(map.min[1] - 5, Math.min(map.max[1] + 25, p.y)); // stay inside the arena
      p.air = !m.g; p.sl = m.sl === 1 || m.sl === 2 ? m.sl : 0; p.ads = m.ads && p.st !== 'reloading' ? 1 : 0; // sl: 1 = sliding, 2 = crouching
    } else if (m.t === 'fire') {
      fire(p, m, now);
    } else if (m.t === 'switch') { // Q / mouse wheel: main gun <-> pistol
      if (p.alive && phase === 'playing' && opts.mode !== 'gun' && opts.mode !== 'melee') giveGun(p, p.wid === p.side ? p.prim : p.side, now);
    } else if (m.t === 'power') { // E / F: use a power
      if (p.alive && phase === 'playing' && (m.i === 0 || m.i === 1) && !powers.use(p, m.i, m, now)) powers.tell(p, now); // did not work: say what the real waiting times are
    } else if (m.t === 'kunai') { // G: throw a kunai
      if (p.alive && phase === 'playing' && !kunais.throw(p, m, now)) kunais.tell(p); // did not work: say how many are really left
    } else if (m.t === 'reload') {
      if (p.alive && phase === 'playing') startReload(p, now);
    }
  });
  ws.on('close', () => {
    if (phase === 'playing') record(p); players.delete(p.id); afterLeaving(); if (!humans().length && ![...players.values()].some(q => !q.bot)) halt();
  });
  ws.on('error', () => {});
}
const PING_MS = Number(env.PING_MS) || 5000;
function ping() { // a PC that crashed or lost its cable never says goodbye: remove it when it stops answering
  for (const p of players.values()) if (!p.bot) { if (!p.online) p.ws.terminate(); else { p.online = false; try { p.ws.ping(); } catch {} } }
}

// ---------------- fast tick: reload timers, heat recovery, health regen, bots ----------------
let lastTick = 0, nextSnap = 0, timers = null; // the clock only runs while somebody is connected
function run() { if (!timers) { lastTick = nextSnap = Date.now(); timers = [setInterval(beat, 10), setInterval(ping, PING_MS)]; } }
function halt() { if (timers) timers.forEach(clearInterval); timers = null; }
function beat() {
  const now = Date.now(), dt = Math.min(0.1, (now - lastTick) / 1000); lastTick = now;
  tick(now, dt);
  // 20 snapshots per second. Windows timers are not exact, so the next time is planned from the last planned time and not from "now".
  if (now >= nextSnap) { nextSnap = Math.max(nextSnap + 50, now - 50); snapshot(now); }
}
function tick(now, dt) {
  if (phase === 'playing' && matchEnd && now >= matchEnd) return timeUp();
  if (phase !== 'playing') return;
  powers.tick(now); if (phase !== 'playing') return; // a grenade just won the match
  kunais.tick(now); if (phase !== 'playing') return;
  goals.tick(now, dt); if (phase !== 'playing') return;
  for (const p of named()) {
    if (p.bot) bots.tick(p, now, dt);
    if (phase !== 'playing') return; // a bot just won the match
    if (!p.alive) continue;
    if (p.heat > 0) p.heat = Math.max(0, p.heat - CONFIG.spread.heatMax / CONFIG.spread.recoverTime * dt);
    if (p.st === 'reloading' && now >= p.until) stepReload(p, now);
    else if (p.st === 'firing' && now >= p.until) p.st = 'idle'; // shots are announced by shotFired
    if (p.heal > 0) { const h = Math.min(p.heal, CONFIG.powers.list.heal.hp / CONFIG.powers.list.heal.time * dt); p.heal -= h; p.hp = Math.min(P.maxHp, p.hp + h); }
    if (p.hp < P.maxHp && now - p.lastDamage > P.regenDelay * 1000) p.hp = Math.min(P.maxHp, p.hp + P.regenPerSec * dt);
  }
}

function snapshot(now) {
  for (const p of players.values()) if (p.alive) { p.hist.push({ t: now, x: r2(p.x), y: r2(p.y), z: r2(p.z), sl: p.sl }); if (p.hist.length > 12) p.hist.shift(); } // exactly what the others will see
  const list = named().map(p => ({ id: p.id, name: p.name, team: p.team, x: r2(p.x), y: r2(p.y), z: r2(p.z), yaw: p.yaw, pt: p.pitch,
    hp: Math.ceil(p.hp), w: p.inGame ? p.wid : opts.mode === 'melee' ? p.nextMelee : p.nextWid, alive: p.alive, k: p.k, d: p.d, sl: p.sl, ads: p.ads, g: p.air ? 0 : 1, sp: now < p.protectUntil ? 1 : 0,
    rd: p.ready ? 1 : 0, ig: p.inGame ? 1 : 0, sk: p.skin, a: p.a, ac: p.shots ? Math.round(p.hitsN / p.shots * 100) : 0, bt: p.bot ? 1 : 0 }));
  broadcast({ t: 'snap', n: now, ph: phase, sc: score, win: winner, lim: limit(), opt: opts,
    tl: phase === 'playing' ? goals.timeLeft(now) ?? (matchEnd ? Math.max(0, matchEnd - now) : -1) : -1, // ms left on the match timer (-1 = no time limit)
    zn: powers.view(), // smoke clouds and shields
    ob: phase === 'playing' ? goals.view(now) : undefined, // flags, places, tags, bomb
    er: phase === 'ended' ? Math.max(0, endReturn - now) : 0,               // ms until the end screen returns to the lobby
    players: list });
}
const powers = new Powers({ map: () => map, players, isEnemy, origin: resolveOrigin, damage, send, broadcast, running: () => phase === 'playing' });
const kunais = new Kunais({ map: () => map, players, isEnemy, origin: resolveOrigin, seenAt, powers, damage, send, broadcast, running: () => phase === 'playing' });
const bots = new Bots({ kunai: (p, d, now) => kunais.throw(p, { dx: d.x, dy: d.y, dz: d.z }, now), map: () => map, players, isEnemy, fire, reload: startReload, respawn, skill: () => BC.skills[opts.skill], power: (p, i, d, now) => powers.use(p, i, { dx: d.x, dy: d.y, dz: d.z }, now), smoked: (a, b) => powers.smoked(a, b), goal: p => goals.goal(p), grenades: () => powers.later.filter(e => e.k === 'boom') });
const check = () => { const [a, b] = score; if (phase === 'playing' && Math.max(a, b) >= limit() && a !== b) endMatch(a > b ? 1 : 2); }; // equal: the next point decides
const goals = new Objectives({ map: () => map, nav: () => bots.nav, mode: () => opts.mode, players, respawn, broadcast, running: () => phase === 'playing', second: MIN_MS / 60, check, point: (team, n, wait) => { score[team - 1] += n; if (!wait) check(); } });

return { connect, empty: () => ![...players.values()].some(p => !p.bot), prepare: () => bots.nav, setLink: url => { link = url; broadcast({ t: 'link', url }); } };
}
