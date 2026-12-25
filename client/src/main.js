// Entry point: loads the models, connects the parts (network, player, other players, HUD, menus) and runs the frame loop.
import * as THREE from 'three';
import { buildWorld } from './world.js';
import { MAP_FILE } from './map.js';
import { Player } from './player.js';
import { connect } from './net.js';
import { Remotes } from './remote.js';
import { CONFIG, WEAPON_IDS, MELEE_IDS, SIDEARMS, POWERS, POWER_IDS, weaponOf, nameOfKill, limitsOf } from './config.js';
import { initAccount, accountKey, saveSoon } from './account.js';
import { settings, useSettings, initSettingsUI, setSetting, refreshSettingsUI, openTab, click, onEditLayout } from './settings.js';
import { actionOf, keyName } from './keys.js';
import { icon, iconURL } from './icons.js';
import { PowerFx } from './powerfx.js';
import { smokeBlocks } from './powers.js';
import { Goals } from './goals.js';
import { rayPlayer } from './combat.js';
import { drawCrosshair } from './crosshair.js';
import { initAudio, setVolume, sfx, reloadSounds, stopReloadSounds, reloadDone, say } from './audio.js';
import { ViewModel } from './viewmodel.js';
import { Spectator } from './spectate.js';
import { loadGuns, gunIcons } from './guns.js';
import { Fx } from './fx.js';
import { aimAssist } from './aimassist.js';
import * as hud from './hud.js';
import { touch, initTouch, sizeTouch, showTouch, updateTouch, fullScreen, powerButtons, kunaiButton, editTouch, closeEdit } from './touch.js';
import { portrait, showStage, skinName } from './skins.js';

const $ = id => document.getElementById(id);
const SL = CONFIG.player.slide;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.autoClear = false; // we clear by hand: world first, then the gun on top
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(settings.fov, innerWidth / innerHeight, 0.05, 400); // 0.05: with your head against a ceiling you must not see through it

let world;
try { [world] = await Promise.all([buildWorld(scene), loadGuns(), document.fonts.load("800 38px 'Barlow Condensed'")]); }
catch (e) { $('loading').textContent = 'Could not load the game files'; throw e; }
$('loading').remove();
let map = world.map, maps = [], mapFile = MAP_FILE, mapBusy = false; // maps = all arenas of the server, mapFile = the one I have loaded
const player = new Player(camera, map), remotes = new Remotes(scene, map), fx = new Fx(scene, map), pfx = new PowerFx(scene, fx), gunPics = gunIcons(), icons = { ...gunPics.white, boom: iconURL('boom') }, powBoxes = [...$('pows').children].slice(0, 2);
const goals = new Goals(scene, $('marks'), id => { const r = remotes.map.get(id); return r ? r.root.position : null; });
goals.onBeep = g => { const at = spatial(g.x, g.y, g.z); sfx('beep', { ...at, gain: at.gain * 0.7 }); };
remotes.onStep = (r, quiet) => { const p = r.root.position, at = spatial(p.x, p.y, p.z); if (at.dist < 30) sfx('step', { ...at, gain: at.gain * (quiet ? 0.12 : r.team && r.team === myTeam() ? 0.5 : 1.5) }); }; // enemies are louder than friends, crouching is almost silent
remotes.onFall = r => { const p = r.root.position; sfx('fall', spatial(p.x, p.y, p.z)); fx.dust(p); };
const vm = new ViewModel(innerWidth / innerHeight), spec = new Spectator(); // spec = whom I watch while I am dead

// ---------- state ----------
let curW = weaponOf(CONFIG.defaultWeapon); // the gun I am holding right now (set on every spawn)
let myPick = CONFIG.defaultWeapon;          // the gun I chose for my next spawn
let myMelee = MELEE_IDS[0], mySide = SIDEARMS[0], myPow = [...CONFIG.powers.default]; // sidearm and the two powers for my next spawn
try {
  const g = localStorage.getItem('lanshots.gun'), l = JSON.parse(localStorage.getItem('lanshots.loadout') || '{}'); if (WEAPON_IDS.includes(g)) myPick = g; $('name').value = localStorage.getItem('name') || '';
  if (MELEE_IDS.includes(l.m)) myMelee = l.m; if (SIDEARMS.includes(l.s)) mySide = l.s; if (Array.isArray(l.p) && l.p.length === 2 && l.p[0] !== l.p[1] && l.p.every(k => POWER_IDS.includes(k))) myPow = l.p;
} catch {}
let slot = 0, have = ['', '']; // loadout page: the open slot (0 main gun, 1 sidearm, 2 and 3 powers) / the two guns I carry in this life
let kunais = 0, kunaiT = 0; // kunai I still have / time of my last throw
let pows = [], burstLeft = 0; // my powers in this life [{ k, ready (ms) }] / shots of a burst that still have to come
let net = null, myId = null, sendTimer = 0, alive = false, firing = false, lastUI = 0;
let S = { ph: 'lobby', players: [], me: null, sc: [0, 0], win: 0, tl: -1, er: 0, opt: { time: CONFIG.match.defaultTime, score: CONFIG.match.defaultScore } };
const W = { mag: 0, res: 0, st: 'idle' };   // my weapon info, sent by the server (ammoUpdate / weaponState)
let needDraw = false, protUntil = 0, deadUntil = 0, deadBy = '', killerId = 0, lastFireSend = 0;
let adsHeld = false, adsToggle = false, wasAds = false, wasSliding = false, fovKick = 0;
let accOpen = false, settingsOpen = false, boardOpen = false, stepAcc = 0, frames = 0, fpsT = performance.now();
let skins = [], mySkin = '', page = '', link = '';  // all characters of the server / the one I like / open page: skins, loadout, match or '' / online address ('' = LAN only)
try { mySkin = localStorage.getItem('lanshots.skin') || ''; } catch {}
let rtt = 0, pingT = 0, late = 0, viewDelay = CONFIG.lag.viewDelay * 1000; // connection: round trip (ms), how unevenly snapshots arrive (ms), how far in the past others are shown (ms)
const mine = { next: 0, open: 0, at: 0 };          // my shots that are already shown but not yet confirmed by the server (only online, see tryFire)
let clock = null, viewT = 0;                       // clock = my time minus server time (ms), viewT = server time (ms) of the picture on my screen
let slowFor = 0, autoLow = false, heartT = 0, told = {}; // told = announcements already made in this match
const solo = () => S.opt.mode === 'ffa' || S.opt.mode === 'gun', myTeam = () => solo() || !S.me ? 0 : S.me.team;
const announce = text => { if (settings.announcer) say(text); };
const setShadows = () => world.setShadows(settings.shadows === 'on' || (settings.shadows === 'auto' && !autoLow));
const round = (v, n = 100) => Math.round(v * n) / n;
const ease = x => x * x * (3 - 2 * x);
const dir = new THREE.Vector3(), tmpV = new THREE.Vector3();
const mouseLocked = () => !!document.pointerLockElement;
const locked = () => touch.on ? inMatch() && !settingsOpen && !page : mouseLocked(); // "I am controlling my player": touch needs no locked mouse
const setPixels = () => renderer.setPixelRatio(touch.on && !autoLow ? Math.min(devicePixelRatio || 1, 1.5) : 1); // phones have tiny pixels: draw a bit finer, unless that is too slow
const inMatch = () => S.ph === 'playing' && !!S.me && !!S.me.ig;
const lockMouse = () => { if (touch.on) return fullScreen(); try { const p = renderer.domElement.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch {} }; // the browser may refuse; then "Click to play" stays

function otherGun() { const id = have[curW.secondary ? 0 : 1]; return S.opt.mode === 'gun' || S.opt.mode === 'melee' || !id ? null : { name: weaponOf(id).name, pic: icons[id] }; } // the gun on my back
function mapMiddle() { const a = map.min, b = map.max; return { x: (a[0] + b[0]) / 2, y: 2, z: (a[2] + b[2]) / 2, r: Math.min(b[0] - a[0], b[2] - a[2]) * 0.62 }; } // for the slow flight behind the menus
const mapReady = () => !mapBusy && (!S.opt.map || S.opt.map === mapFile);
async function useMap(file) { // the lobby picked another arena
  if (mapBusy || !file || file === mapFile) return; mapBusy = true;
  try { const w = await buildWorld(scene, file); world.dispose(); world = w; map = player.map = remotes.world = fx.map = w.map; fx.clear(); pfx.clear(); setShadows(); }
  catch (e) { console.error('Could not load map', file, e); }
  mapFile = file; mapBusy = false;
}

// ---------- settings ----------
initSettingsUI(() => {
  camera.fov = settings.fov; camera.updateProjectionMatrix(); setVolume(settings.volume / 100);
  sizeTouch(); setShadows(); drawCrosshair($('cross'), settings.xh); $('fps').style.display = settings.showFps ? 'block' : 'none'; saveSoon();
});
$('closeSettings').onclick = () => { settingsOpen = false; if (inMatch() && !page) lockMouse(); refreshUI(); };
onEditLayout(editTouch);
$('leaveMatch').onclick = () => { // back to the lobby, still connected
  if (!inMatch()) return; net.send({ t: 'leave' }); S.me.ig = 0; S.me.alive = alive = false; settingsOpen = false; page = ''; deadBy = ''; hud.setProtection(0); stopReloadSounds(myId); refreshUI();
};
function quit(text) { // back to the name screen
  if (net) net.close(); net = null; clock = null; stopReloadSounds(myId); $('status').textContent = text;
  S.me = null; S.players = []; S.ph = 'lobby'; deadBy = ''; link = ''; mine.open = 0; settingsOpen = boardOpen = firing = alive = false; page = ''; pfx.clear(); goals.clear(); remotes.apply([], null, 0); hud.setProtection(0); refreshUI();
}
function openPage(p) { // '' = back to where I was (in a match: play on)
  page = p; if (p && mouseLocked()) document.exitPointerLock(); if (!p && inMatch() && !settingsOpen) lockMouse(); refreshUI();
}
document.querySelectorAll('[data-page]').forEach(b => { b.onclick = () => openPage(b.dataset.page); });
addEventListener('click', e => { if (e.target.closest && e.target.closest('.btn, .ib, .chip, .sum, .slot, .opt, .seg i, .tab, .sk')) sfx('ui'); });
// ---------- private rooms: friends with the same code, or the same link (address#ABCD), play among themselves ----------
let room = '', copied = false, copyT = 0; // room = the private room I am in ('' = with everybody)
const codeIn = s => (String(s).toUpperCase().match(/^#?([A-Z]{4})$/) || [])[1] || '';
const local = /^(localhost|127\.)/.test(location.hostname), invite = () => !room ? link : link || !local ? `${link || location.origin}/#${room}` : room; // localhost means nothing to the others: only the code
let priv = false; function setPrivate(on) { priv = on; [...$('roomSeg').children].forEach((e, i) => e.classList.toggle('on', (i === 1) === on)); $('room').style.display = on ? '' : 'none'; }
const fromLink = () => { const c = codeIn(location.hash); if (c) $('room').value = c; setPrivate(!!c); }; fromLink(); addEventListener('hashchange', () => { if (!net) fromLink(); });
[...$('roomSeg').children].forEach((e, i) => { const go = () => { setPrivate(i === 1); $('status').textContent = ''; }; e.onclick = go; e.onkeydown = k => { if (k.key === 'Enter' || k.key === ' ') { k.preventDefault(); go(); } }; });
$('room').oninput = () => { $('room').value = $('room').value.replace(/[^a-z]/gi, '').toUpperCase(); };
function inRoom(code) { room = code; if (code) $('room').value = code; history.replaceState(null, '', location.pathname + location.search + (code ? '#' + code : '')); } // the address in the browser is the invitation too
$('copyLink').onclick = () => { // navigator.clipboard does not exist on http pages
  const url = invite(); if (touch.on && navigator.share && /^https/.test(url)) return navigator.share({ url }).catch(() => {}); // phones: straight to WhatsApp and the like
  const i = document.createElement('input'); i.value = url; i.style.cssText = 'position:fixed;opacity:0'; document.body.append(i); i.select(); let ok = false; try { ok = document.execCommand('copy'); } catch {} i.remove();
  $('copyLink').textContent = ok ? 'Copied' : url; copied = true; clearTimeout(copyT); copyT = setTimeout(() => { copied = false; refreshUI(); }, ok ? 1300 : 15000);
};
document.querySelectorAll('[data-quit]').forEach(b => { b.onclick = () => quit('You left the game'); });
document.querySelectorAll('[data-open]').forEach(b => { b.onclick = () => { openTab('gameplay'); settingsOpen = true; refreshUI(); }; });

// ---------- menus ----------
function fitUI() { // the design is 1280x720: scale it to the window
  const s = touch.on ? Math.min(innerWidth / 1100, innerHeight / 560) : Math.min(innerWidth / 1280, innerHeight / 720), ui = $('ui'); // touch: everything bigger, game.css then uses a tighter layout
  ui.style.width = innerWidth / s + 'px'; ui.style.height = innerHeight / s + 'px'; ui.style.transform = `scale(${s})`; document.documentElement.style.setProperty('--s', s + 'px'); sizeTouch();
}
fitUI();
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
function put(parent, kids, key) { // replace the children only when something changed (keeps clicks and keyboard focus working)
  if (parent._key === key) return; parent._key = key; parent.replaceChildren(...kids());
}
function teamBox(t, stats) { // one team: header and one row per player. stats = kills / deaths instead of gun / ready
  const best = (x, y) => y.k - x.k || y.a - x.a || x.d - y.d, everyone = solo();
  let list = everyone ? (stats ? [...S.players].sort(best) : S.players) : S.players.filter(p => p.team === t); if (stats) list.sort(best);
  const mvp = stats && S.ph === 'ended' && [...S.players].sort(best)[0], half = Math.ceil(list.length / 2), from = t === 2 ? half : 0; // solo modes: one list over both columns
  if (everyone) list = t === 1 ? list.slice(0, half) : list.slice(half);
  const team = t === 1 ? 'Red' : 'Blue', box = [], th = el('div', `th ${everyone ? 'y' : t === 1 ? 'r' : 'bl'} f`, everyone ? (!stats ? (t === 1 ? 'Everyone for themselves' : '') : list.length ? `Place ${from + 1} - ${from + list.length}` : '') : team); if (stats && !everyone) th.append(el('b', '', S.sc[t - 1]));
  const kd = (...v) => { const s = el('span', 'kd'); s.append(...v.map(x => el('b', '', x))); return s; };
  const ended = S.ph === 'ended'; if (stats) th.append(ended ? kd('K', 'A', 'D', 'Hit') : kd('K', 'A', 'D')); box.push(th); // the hit rate is only shown at the end
  for (const p of list) {
    const r = el('div', 'p' + (p.id === myId ? ' me' : '')); r.append(portrait(p.sk), el('span', 'n', p.name));
    if (stats) { if (p === mvp && p.k) { const m = el('b', 'rd f', 'MVP'); r.append(m); } r.append(ended ? kd(p.k, p.a, p.d, p.ac + '%') : kd(p.k, p.a, p.d)); }
    else if (p.bt) r.append(el('span', 'tag', 'Bot'));
    else if (S.ph === 'playing' && p.ig) r.append(el('span', 'tag', 'Playing')); else if (p.rd) { const c = svg('check', 'ic ok'); c.title = 'Ready'; r.append(c); }
    box.push(r);
  }
  if (!list.length && !stats && !everyone) box.push(el('div', 'p none', 'No players yet'));
  return { box, many: list.length > 5 };
}
function fillTeam(e, t, stats) {
  const key = JSON.stringify([stats, S.ph, S.sc, S.opt.mode, S.players.filter(p => solo() || p.team === t).map(p => [p.id, p.name, p.team, p.k, p.d, p.a, p.ac, p.w, p.rd, p.ig, p.sk])]);
  if (e._key === key) return; const { box, many } = teamBox(t, stats); e.classList.toggle('many', many); put(e, () => box, key);
}
for (const id of ['endTeams', 'boardTeams']) $(id).append(el('div', 'team'), el('div', 'team'));
const tables = id => [1, 2].forEach(t => fillTeam($(id).children[t - 1], t, true));

document.querySelectorAll('[data-ic]').forEach(e => { e.innerHTML = icon(e.dataset.ic); });
const pic = (src, cls = '') => { const i = el('img', cls); i.src = src; i.alt = ''; i.draggable = false; return i; };
const svg = (id, cls = 'ic') => { const e = el('span', cls); e.innerHTML = icon(id); return e; };
const sendLoadout = () => net && net.send({ t: 'loadout', w: myPick, s: mySide, m: myMelee, p: myPow });
const noGuns = () => S.opt.mode === 'melee', firstIds = () => noGuns() ? MELEE_IDS : WEAPON_IDS, first = () => noGuns() ? myMelee : myPick; // the mode Melee has its own weapons in the first place
const pickFirst = id => id && pick(noGuns() ? { melee: id } : { gun: id });
function pick({ gun = myPick, side = mySide, melee = myMelee, pow = myPow }) { // what I get at my next spawn
  if (!WEAPON_IDS.includes(gun) || !MELEE_IDS.includes(melee)) return; myPick = gun; mySide = side; myMelee = melee; myPow = pow; try { localStorage.setItem('lanshots.gun', gun); localStorage.setItem('lanshots.loadout', JSON.stringify({ s: side, m: melee, p: pow })); } catch {}
  sendLoadout(); renderGuns(); saveSoon();
}
const option = (on, fn, picture, name, key) => { const c = el('div', 'opt' + (on ? ' on' : '')); c.append(picture, el('b', '', name)); if (key) c.append(el('kbd', '', key)); return click(c, fn); }; // one choice in a row of pictures
const powKey = i => touch.on ? '' : keyName(settings.keys['power' + (i + 1)]);
const bar = (name, v) => { const r = el('div', 'bar1'), k = el('div', 'trk'), u = el('u'); u.style.width = Math.max(4, Math.min(100, v * 100)) + '%'; k.append(u); r.append(el('span', '', name), k); return r; };
function choosePower(i, id) { const p = [...myPow]; if (p[1 - i] === id) p[1 - i] = p[i]; p[i] = id; pick({ pow: p }); } // the one from the other place: they change places
function renderGuns() { // loadout page (four places on the left, the choices for the open one below), death screen and the button in the lobby
  if (noGuns() && slot === 1) slot = 0; const noPow = !S.opt.pw && !!net, look = JSON.stringify([slot, noGuns(), myMelee, myPick, mySide, myPow, settings.keys, touch.on, noPow]), gun = [first(), mySide][slot], pw = myPow[slot - 2];
  put($('slots'), () => [[noGuns() ? 'Melee weapon' : 'Main gun', pic(gunPics.shaded[first()]), weaponOf(first()).name], ['Sidearm', pic(gunPics.shaded[mySide]), weaponOf(mySide).name], ...myPow.map((k, i) => ['Power ' + (i + 1), svg(k), POWERS[k].name, powKey(i)])].map(([label, picture, name, key], i) => {
    if (i === 1 && noGuns()) return null; const c = el('div', 'slot' + (i === slot ? ' on' : '') + (i > 1 && noPow ? ' off' : '')), text = el('div'); text.append(el('small', '', label), el('b', '', name)); c.append(picture, text); if (key) c.append(el('kbd', '', key)); return click(c, () => { slot = i; renderGuns(); });
  }).filter(Boolean), look);
  put($('ldStrip'), () => slot === 0 ? firstIds().map(id => option(id === first(), () => pickFirst(id), pic(gunPics.shaded[id]), weaponOf(id).name))
    : slot === 1 ? SIDEARMS.map(id => option(id === mySide, () => pick({ side: id }), pic(gunPics.shaded[id]), weaponOf(id).name))
    : POWER_IDS.map(id => option(id === pw, () => choosePower(slot - 2, id), svg(id), POWERS[id].name)), look);
  put($('ldInfo'), () => {
    if (!gun) return [el('div', 'f', POWERS[pw].name), el('p', '', POWERS[pw].desc), el('p', 'mute', noPow ? 'Powers are switched off in this match' : `Ready again after ${POWERS[pw].cd} seconds`)];
    const w = weaponOf(gun), rpm = w.burst ? 60 * w.burst / (w.burst * 60 / w.rpm + w.burstPause) : w.rpm;
    if (w.melee) return [el('div', 'f', w.name), el('p', '', w.desc), bar('Damage', w.dmg / 90), bar('Speed', w.rpm / 160), bar('Reach', (w.reach - 1.2) / 1.8), bar('Behind', w.dmg * w.back / 135), el('p', 'mute', w.dmg * w.back >= 100 ? 'One hit from behind is enough' : `${w.dmg * w.back} damage from behind`)];
    return [el('div', 'f', w.name), el('p', '', w.desc), bar('Damage', w.dmg * w.pellets / 112), bar('Fire rate', rpm / 900), bar('Range', w.falloff.start / 60), bar('Control', 1 - w.recoil.up / 7.5), el('p', 'mute', `${w.mag} rounds, reload ${w.reload} s`)];
  }, look);
  $('gunHold').classList.toggle('pw', !gun); let big = $('gunHold').querySelector('.ic'); if (!gun) { if (!big) $('gunHold').append(big = el('span', 'ic')); if (big._k !== pw) { big._k = pw; big.innerHTML = icon(pw); } }
  put($('deadGuns'), () => firstIds().map((id, i) => option(id === first(), () => pickFirst(id), pic(gunPics.shaded[id]), weaponOf(id).name, touch.on ? '' : i + 1)), first() + touch.on);
  put($('chipGun'), () => [pic(gunPics.shaded[first()], 'g1'), ...(noGuns() ? [] : [pic(gunPics.shaded[mySide], 'g2')]), svg(myPow[0]), svg(myPow[1]), el('b', '', 'Loadout')], JSON.stringify([noGuns(), first(), mySide, myPow]));
  $('deadKeys').textContent = keyName(settings.keys.loadout); $('prevKey').textContent = keyName(settings.keys.left); $('nextKey').textContent = keyName(settings.keys.right);
}
renderGuns();
function renderSkins() { // the skin screen: mine is marked, characters of other people cannot be picked (bots give theirs away)
  const me = S.me && S.me.sk, owner = id => S.players.find(p => p.sk === id && !p.bt && p.id !== myId); $('skinTitle').textContent = skinName(me || '');
  put($('skinGrid'), () => skins.map(id => {
    const o = owner(id), t = el('div', 'sk' + (id === me ? ' on' : o ? ' off' : '')); t.append(portrait(id, ''), el('b', '', skinName(id)), el('small', '', id === me ? '' : o ? o.name : ''));
    return o ? t : click(t, () => { mySkin = id; try { localStorage.setItem('lanshots.skin', id); } catch {} saveSoon(); if (net) net.send({ t: 'skin', s: id }); });
  }), JSON.stringify([me, skins, skins.map(id => (owner(id) || {}).name)]));
}
function renderOptions() {
  const open = S.ph === 'lobby', o = S.opt, at = maps.find(m => m.file === o.map); $('matchRows').classList.toggle('locked', !open); $('openMatch').disabled = !open;
  $('switchTeam').style.display = solo() ? 'none' : ''; $('mapRow').style.display = maps.length > 1 ? '' : 'none'; // no teams in solo modes
  $('sumMap').textContent = at ? at.name : ''; const sum = [CONFIG.modes[o.mode], o.mode === 'bomb' ? '' : o.time ? `${o.time} min` : 'No time limit', o.mode === 'gun' ? '' : `${o.score} ${limitsOf(o.mode)[2].toLowerCase()}`, o.bots ? `${CONFIG.bots.skills[o.skill].name} bots` : '', o.pw ? '' : 'No powers'].filter(Boolean); $('sumText').textContent = sum.join('  ·  ');
  $('modeText').textContent = CONFIG.modeText[o.mode]; $('scoreName').textContent = `${limitsOf(o.mode)[2]} to win`;
  const plain = l => l.map(v => [v, v || (l === CONFIG.bots.fill ? 'No bots' : 'No limit')]), B = CONFIG.bots;
  for (const [id, key, list] of [['optMap', 'map', maps.map(m => [m.file, m.name])], ['optPw', 'pw', [[1, 'On'], [0, 'Off']]], ['optMode', 'mode', Object.entries(CONFIG.modes)], ['optTime', 'time', plain(CONFIG.match.timeMinutes)], ['optScore', 'score', plain(limitsOf(o.mode)[0])], ['optBots', 'bots', plain(B.fill)], ['optSkill', 'skill', Object.entries(B.skills).map(([k, v]) => [k, v.name])]]) {
    put($(id), () => list.map(([v, text]) => click(el('i', S.opt[key] === v ? 'on' : '', text), () => net && net.send({ t: 'opts', ...S.opt, [key]: v }))), S.opt[key] + '/' + list.map(l => l[0]));
    const off = (key === 'score' && S.opt.mode === 'gun') || (key === 'time' && S.opt.mode === 'bomb') || (key === 'skill' && !S.opt.bots); $(id).style.opacity = off ? 0.35 : 1; // gun game always ends after the last gun
  }
}
function show(id) { for (const s of ['s-join', 's-account', 's-lobby', 's-skins', 's-loadout', 's-match', 's-settings', 's-dead', 's-end', 's-play']) $(s).classList.toggle('show', s === id); }
function refreshUI() { // decides which screen is visible
  const playing = inMatch();
  if (mouseLocked() && !playing) document.exitPointerLock();
  if ((playing && page !== 'loadout') || (S.ph !== 'lobby' && page === 'match') || !net || S.ph === 'ended') page = '';
  if (!settingsOpen) closeEdit();
  showTouch(playing && alive && !settingsOpen && !page);
  const bomb = playing && S.opt.mode === 'bomb'; $('hud').classList.toggle('show', playing && alive && !settingsOpen && !page); $('score').classList.toggle('show', playing && (alive || bomb) && !settingsOpen && !page); hud.setSquad(bomb ? S.players : null);
  $('board').classList.toggle('show', playing && boardOpen && !settingsOpen && !page); if (boardOpen) tables('boardTeams');
  $('closeSettings').textContent = playing ? 'Back to game' : 'Back'; $('leaveMatch').style.display = playing ? '' : 'none'; $('quitGame').style.display = net ? '' : 'none';
  if (settingsOpen) return show('s-settings');
  if (!net) return show(accOpen ? 's-account' : 's-join');
  if (S.ph === 'ended') {
    $('s-end').className = 'b duo'; const won = S.win === (solo() ? myId : S.me && S.me.team), who = solo() && S.players.find(p => p.id === S.win);
    $('winText').textContent = !S.win ? 'Draw' : won ? 'Victory' : who ? `${who.name} wins` : 'Defeat';
    $('s-end').classList.add(!S.win ? 'draw' : won ? 'won' : 'lost'); tables('endTeams'); $('endCount').textContent = `Back to the lobby in ${Math.ceil(S.er / 1000)}`; return show('s-end');
  }
  if (page === 'loadout') { renderGuns(); return show('s-loadout'); }
  if (page === 'match') { renderOptions(); return show('s-match'); }
  if (page === 'skins') { renderSkins(); return show('s-skins'); }
  if (!playing) { // lobby (also for people who join while a match is running)
    fillTeam($('lobbyRed'), 1, false); fillTeam($('lobbyBlue'), 2, false); renderOptions();
    const n = S.players.length, ready = S.players.filter(p => p.rd).length, running = S.ph === 'playing', empty = solo() ? n < 2 : [1, 2].some(t => !S.players.some(p => p.team === t));
    $('copyLink').style.display = link || room ? '' : 'none'; if (!copied) $('copyLink').textContent = room ? `Room ${room}  ·  ${touch.on ? 'Invite' : invite() === room ? 'Copy code' : 'Copy link'}` : 'Copy online link'; renderGuns();
    put($('chipSkin'), () => [S.me ? portrait(S.me.sk) : el('span'), el('b', '', 'Character')], (S.me && S.me.sk) || '');
    $('readyText').textContent = !S.me ? 'Connecting' : running ? 'A match is running' : empty ? (solo() ? 'You need one more player or bots' : 'Both teams need a player or bots') : `${ready} of ${n} ready`;
    $('readyBtn').textContent = running ? 'Join match' : S.me && S.me.rd ? 'Not ready' : "I'm ready"; $('readyBtn').disabled = !S.me; $('readyBtn').classList.toggle('y', running || !(S.me && S.me.rd));
    return show('s-lobby');
  }
  show(!alive && S.me && !S.me.alive && deadBy ? 's-dead' : !locked() ? 's-play' : '');
}

// ---------- effects ----------
function spatial(x, y, z) { // volume by distance + left/right pan relative to where we look
  const yaw = dead() && spec.id && !spec.fresh ? spec.yaw : player.yaw;
  const dx = x - camera.position.x, dz = z - camera.position.z, dist = Math.hypot(dx, y - camera.position.y, dz);
  return { dist, gain: Math.max(0.05, 1 / (1 + dist * 0.07)), pan: dist > 0.1 ? 0.9 * (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / dist : 0 };
}
function batSwing(m) { // somebody else swings the bat, or mine hit
  const at = m.id === myId ? {} : spatial(m.o[0], m.o[1], m.o[2]); if (m.id !== myId) sfx('swing', at); if (m.hit) sfx('thump', { ...at, delay: 0.09 });
}
function tracer(m) { // one line per pellet, from the real barrel tip; marks and dust where the bullets land
  const ends = m.ends || [m.end]; let solid = null; ends.forEach(e => { if (fx.impact(m.o, e, ends.length > 1)) solid = e; });
  if (solid) { const at = spatial(solid[0], solid[1], solid[2]); if (at.dist < 25) sfx('impact', { ...at, gain: at.gain * 0.35 }); }
  if (m.id !== myId && alive) { // did it fly past my ears?
    const e = ends[0], d = tmpV.set(e[0] - m.o[0], e[1] - m.o[1], e[2] - m.o[2]), l = d.length() || 1, c = camera.position, t = Math.max(0, Math.min(l, ((c.x - m.o[0]) * d.x + (c.y - m.o[1]) * d.y + (c.z - m.o[2]) * d.z) / l)), x = m.o[0] + d.x / l * t, y = m.o[1] + d.y / l * t, z = m.o[2] + d.z / l * t;
    if (t > 3 && t < l - 0.5 && Math.hypot(x - c.x, y - c.y, z - c.z) < 1.8) sfx('whizz', { ...spatial(x, y, z), gain: 0.5 });
  }
  const o = (m.id === myId ? vm.muzzleWorld(camera, tmpV) : remotes.muzzle(m.id, tmpV) || tmpV.set(m.o[0], m.o[1] - 0.2, m.o[2])).clone();
  const g = new THREE.BufferGeometry().setFromPoints((m.ends || [m.end]).flatMap(e => [o, new THREE.Vector3(e[0], e[1], e[2])]));
  const mt = new THREE.LineBasicMaterial({ color: 0xffee88, transparent: true, opacity: 0.8 }), line = new THREE.LineSegments(g, mt);
  line.frustumCulled = false; scene.add(line);
  setTimeout(() => { scene.remove(line); g.dispose(); mt.dispose(); }, 70);
}
function myShot() { // everything I see and hear when my gun fires
  if (curW.melee) { vm.fire(); return sfx('swing'); }
  vm.fire(); player.kick(); sfx(shotSound(curW.id), { who: myId }); actionSound(curW.id); if (curW.semi) firing = false; // pistol: one shot per click
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion), eject = () => fx.casing(new THREE.Vector3(0.17, -0.11, -0.45).applyMatrix4(camera.matrixWorld), right, curW.id === 'shotgun', p => sfx('shell', { gain: 0.5, dist: p.distanceTo(camera.position) }));
  if (curW.id === 'shotgun') setTimeout(eject, 330); else if (curW.id === 'sniper') setTimeout(eject, 620); else eject();
}
const shotSound = id => id === 'rifle' ? 'shot' : 'shot_' + id;
const showGun = reloading => hud.setGun(icons[curW.id], curW.name, reloading);
const powerSound = { dash: 'dash', heal: 'heal', smoke: 'throw', flash: 'throw', boom: 'throw', scan: 'scan', shield: 'shield' };
function usePower(i) { // the server decides; only the dash starts at once, because I move my own player
  const p = pows[i], t = performance.now(); if (!p || !net || !alive || !locked() || !mapReady()) return; if (t < p.ready) return sfx('dry', { gain: 0.5 });
  player.aim(dir); net.send({ t: 'power', i, ox: round(player.pos.x), oy: round(player.pos.y + player.eye), oz: round(player.pos.z), dx: round(dir.x, 1e5), dy: round(dir.y, 1e5), dz: round(dir.z, 1e5) });
  if (p.k === 'dash') { player.dash(POWERS.dash.speed, POWERS.dash.time); p.ready = t + POWERS.dash.cd * 1000; }
}
function throwKunai() {
  const t = performance.now(); if (!net || !alive || !locked() || !mapReady() || S.opt.mode === 'melee' || t - kunaiT < CONFIG.kunai.wait * 1000) return; if (kunais < 1) return sfx('dry', { gain: 0.5 });
  kunaiT = t; player.aim(dir); vm.throwKunai(); sfx('kunai');
  net.send({ t: 'kunai', ox: round(player.pos.x), oy: round(player.pos.y + player.eye), oz: round(player.pos.z), dx: round(dir.x, 1e5), dy: round(dir.y, 1e5), dz: round(dir.z, 1e5), rt: Math.round(viewT) });
}
function kunaiThrown(m) { // somebody (maybe me) threw a kunai
  const mineToo = m.id === myId, from = new THREE.Vector3(m.o[0], m.o[1], m.o[2]); if (mineToo) from.set(-0.16, -0.1, -0.55).applyMatrix4(camera.matrixWorld); else { remotes.threw(m.id); const r = remotes.map.get(m.id); if (r) from.add(new THREE.Vector3(-0.35, 0, -0.35).applyAxisAngle(new THREE.Vector3(0, 1, 0), r.yaw)); sfx('kunai', spatial(m.o[0], m.o[1], m.o[2])); }
  pfx.kunai(m, from, map);
}
pfx.onStick = p => { const at = spatial(p.x, p.y, p.z); if (at.dist < 30) sfx('stick', at); fx.burst(p, new THREE.Vector3(0, 1, 0), 3, 0xb9ad92, 1.4, 0.03, 0.35); };
function powerUsed(m) { // somebody (maybe me) used a power
  const r = remotes.map.get(m.id), at = m.id === myId ? player.pos : r && r.root.position; if (!at) return;
  sfx(powerSound[m.k], m.id === myId ? {} : spatial(at.x, at.y + 1, at.z)); if (m.id === myId && m.k !== 'dash') vm.toss();
  if (m.path) pfx.throw(m.k, m.path); else if (m.k === 'dash') fx.dust(at, 14);
  else if (m.k === 'scan') pfx.wave(at, POWERS.scan.radius, 0xff5a6a, 1.1);
  else if (m.k === 'heal') for (const id of m.ids || []) { const q = id === myId ? player.pos : remotes.map.get(id) && remotes.map.get(id).root.position; if (q) { pfx.wave(q, 1.6, 0x50ff90, 0.9); fx.burst(new THREE.Vector3(q.x, q.y + 0.6, q.z), new THREE.Vector3(0, 1, 0), 10, 0x50ff90, 1.8, 0.05, 0.9); } }
}
function actionSound(id, opts = {}) { // pump or bolt after a shot
  if (id === 'shotgun') sfx('pump', { ...opts, delay: 0.28 }); else if (id === 'sniper') sfx('bolt', { ...opts, delay: 0.5 });
}

// ---------- modes with something to do ----------
function goalNote(m) { // something happened to a flag, a place, a tag or the bomb. m.team = the team it is good for (drop, back: whose flag it is)
  if (!S.me || !inMatch()) return; const us = m.team === S.me.team, me = m.id === myId, who = me ? 'You' : m.who, T = ['', 'Red', 'Blue'][m.team];
  const [text, sound, voice] = {
    zone: [`${T} has ${m.z}`, us ? 'flag' : 'lost', us ? `We have ${m.z}` : `We lost ${m.z}`],
    take: [me ? 'You have the flag' : us ? `${who} has their flag` : `${who} has your flag`, us ? 'flag' : 'lost', us ? 'We have their flag' : 'They have our flag'],
    drop: [us ? 'Your flag was dropped' : 'Their flag was dropped', us ? 'flag' : 'lost', ''], back: [us ? 'Your flag is home' : 'Their flag is home', us ? 'flag' : 'lost', ''],
    cap: [`${T} scores`, us ? 'medal' : 'lost', us ? 'We score' : 'They score'],
    tag: [me ? 'Tag taken' : '', me ? 'assist' : '', ''], deny: [me ? 'Tag saved' : '', me ? 'assist' : '', ''],
    round: [us ? 'Plant the bomb' : 'Defend A and B', 'start', us ? 'Attack' : 'Defend'],
    plant: [`Bomb at ${m.z}`, 'seen', 'The bomb is planted'], defuse: [`${T} stopped the bomb`, us ? 'medal' : 'lost', us ? 'Round won' : 'Round lost'],
    boom: [`${T} wins the round`, us ? 'medal' : 'lost', us ? 'Round won' : 'Round lost'], wiped: [`${T} wins the round`, us ? 'medal' : 'lost', us ? 'Round won' : 'Round lost'], time: [`Time is up, ${T} wins the round`, us ? 'medal' : 'lost', us ? 'Round won' : 'Round lost'],
  }[m.k] || []; if (text) hud.medal(text); if (sound) sfx(sound); if (voice) announce(voice);
}

// ---------- network messages ----------
const onMsg = m => {
  if (m.t === 'link') { link = m.url; refreshUI(); }
  else if (m.t === 'shotFired' && m.id === myId && curW.burst && (burstT = performance.now(), burstLeft = (burstLeft > 0 ? burstLeft : curW.burst) - 1, false)) {}
  else if (m.t === 'pong') { const ms = performance.now() - m.c; rtt = rtt ? rtt + (ms - rtt) * 0.3 : ms; }
  else if (m.t === 'welcome') { myId = m.id; maps = m.maps || []; skins = m.skins || []; link = m.link || ''; inRoom(m.room || ''); rtt = late = 0; mine.open = 0; sendLoadout(); }
  else if (m.t === 'power') powerUsed(m);
  else if (m.t === 'kunai') kunaiThrown(m);
  else if (m.t === 'kunaiHit') { pfx.kunaiHit(m); sfx('thump', { ...spatial(m.x, m.y, m.z) }); }
  else if (m.t === 'kunais') kunais = m.n;
  else if (m.t === 'note') goalNote(m);
  else if (m.t === 'burst') { pfx.burst(m.k, m); sfx(m.k, spatial(m.x, m.y, m.z)); }
  else if (m.t === 'pw') { const t = performance.now(); pows = m.ks.map((k, i) => ({ k, ready: t + m.cd[i] })); }
  else if (m.t === 'scan') remotes.reveal(m.ids, m.ms);
  else if (m.t === 'seen') { hud.spotted(m.ms); sfx('seen'); }
  else if (m.t === 'blind') { hud.blind(m.ms, settings.darkFlash); sfx('ring', { gain: Math.min(1, m.ms / 2000) }); }
  else if (m.t === 'snap') {
    const me = m.players.find(p => p.id === myId) || null, was = S.ph, off = performance.now() - m.n;
    clock = clock === null || off < clock ? off : clock + (off - clock) * 0.01; // the quickest message shows the real difference between the clocks
    late = Math.max(off - clock, late * 0.985); viewDelay += (Math.max(CONFIG.lag.viewDelay * 1000, Math.min(250, 65 + late)) - viewDelay) * 0.05; // uneven connection (Wi-Fi, internet): show the others a little later, so they still move smoothly
    S = { ph: m.ph, players: m.players, me, sc: m.sc, win: m.win, tl: m.tl, er: m.er, opt: m.opt };
    useMap(m.opt.map);
    if (m.ph !== 'playing') deadBy = '';
    remotes.apply(m.players, myId, myTeam(), m.n / 1000);
    goals.apply(m.ph === 'playing' ? m.ob : null); const clouds = pfx.zones.size; pfx.apply(m.zn); if (pfx.zones.size > clouds) { const z = m.zn.at(-1); if (z.k === 'smoke') sfx('smoke', spatial(z.x, z.y, z.z)); }
    if (was === 'lobby' && m.ph === 'playing') told = {};
    if (was === 'playing' && m.ph === 'ended' && me) { const won = m.win === (solo() ? myId : me.team); sfx(!m.win || won ? 'win' : 'lose'); announce(!m.win ? 'Draw' : won ? 'Victory' : 'Defeat'); }
    alive = !!me && me.alive && m.ph === 'playing';
    if (me) { vm.setSkin(me.sk, myTeam()).catch(e => console.error(e)); hud.setHealth(me.hp); }
    if (!alive) hud.setProtection(0);
    if (m.ph === 'playing') {
      const top = Math.max(0, ...m.players.filter(p => p.id !== myId).map(p => p.k)), sc = solo() ? [me ? me.k : 0, top] : m.sc; // solo modes: left = me, right = the best of the others
      hud.setScore(sc[0], sc[1], m.tl); document.body.classList.toggle('blue', myTeam() === 2); // my own team is always on the left
      const once = (k, text, sound) => { if (!told[k] && inMatch()) { told[k] = 1; sfx(sound); announce(text); hud.medal(text); } };
      if (m.tl > 0 && m.tl < 60000 && m.opt.time > 1 && m.opt.mode !== 'bomb') once('minute', 'One minute left', 'minute');
      const last = m.opt.mode === 'dom' ? 10 : 1; if (m.lim > last && Math.max(...sc) >= m.lim - last && Math.max(...sc) < m.lim) once('point', 'Match point', 'minute');
      const sec = Math.ceil(m.tl / 1000); if (m.tl > 0 && sec <= 10 && told.sec !== sec) { told.sec = sec; sfx('tick'); }
    }
    if (inMatch() && m.opt.mode === 'bomb') hud.setSquad(m.players);
    if (m.ph !== was || performance.now() - lastUI > 200) { lastUI = performance.now(); refreshUI(); }
  }
  else if (m.t === 'respawn') {
    const first = !inMatch(); have = [m.w, mySide]; S.ph = 'playing'; if (S.me) { S.me.ig = 1; S.me.alive = true; } // this message arrives just before the next snapshot
    curW = weaponOf(m.w); player.setWeapon(curW); vm.setWeapon(curW.id); showGun(false); hud.unblind(); player.spawn(m); if (first) page = ''; burstLeft = 0;
    needDraw = true; adsHeld = adsToggle = false; deadBy = ''; protUntil = performance.now() + m.prot * 1000; sfx('spawn');
    if (first) { sfx('start'); announce({ gun: 'Gun game', ffa: 'Everyone for themselves', dom: 'Domination', ctf: 'Capture the flag', bomb: 'Bomb', kc: 'Kill confirmed', melee: 'Melee only' }[S.opt.mode] || 'Fight'); }
    $('ammo').classList.toggle('bat', !!curW.melee);
    if (first && !locked()) { settingsOpen = false; lockMouse(); } // works if you clicked "ready" just now, otherwise "Click to play" appears
  }
  else if (m.t === 'weapon') { // the server put another gun into my hands
    curW = weaponOf(m.w); have[curW.secondary ? 1 : 0] = curW.id; player.setWeapon(curW); vm.setWeapon(curW.id); vm.draw(CONFIG.switchTime); showGun(false); burstLeft = 0; adsToggle = false; W.st = 'idle'; stopReloadSounds(myId); mine.open = 0; mine.next = performance.now() + CONFIG.switchTime * 1000 + 30;
    if (S.opt.mode === 'gun') { sfx('levelup'); hud.medal(`Next gun: ${curW.name}`); } else sfx('switch');
  }
  else if (m.t === 'ammoUpdate') { W.mag = m.mag; W.res = m.res; hud.setAmmo(m.mag, m.res, curW.mag); }
  else if (m.t === 'weaponState') {
    if (m.st === 'dead') stopReloadSounds(m.id); else if (m.st === 'idle') reloadDone(m.id);
    if (m.id === myId) {
      W.st = m.st;
      if (m.st === 'reloading') { adsToggle = false; vm.startReload(m.dur); showGun(true); burstLeft = 0; reloadSounds(myId, m.dur); if (curW.semi) firing = false; }
      else { vm.gun && vm.stopReload(); showGun(false); if (m.st === 'idle' && needDraw) { vm.draw(); needDraw = false; } }
    } else {
      remotes.weaponState(m);
      const r = remotes.map.get(m.id); if (r && m.st === 'reloading') reloadSounds(m.id, m.dur, spatial(r.root.position.x, 1.2, r.root.position.z));
    }
  }
  else if (m.t === 'shotFired') {
    if (m.melee) { batSwing(m); if (m.id !== myId) remotes.fired(m.id); else if (mine.open > 0) mine.open--; else myShot(); }
    else if (m.id === myId) { tracer(m); if (mine.open > 0) mine.open--; else myShot(); }
    else { remotes.fired(m.id); tracer(m); const r = remotes.map.get(m.id), at = spatial(m.o[0], m.o[1], m.o[2]); sfx(shotSound(r ? r.wid : 'rifle'), { ...at, who: m.id }); if (r) actionSound(r.wid, at); }
  }
  else if (m.t === 'hit') {
    if (m.k === 'dealt') {
      const r = remotes.map.get(m.vid);
      if (r && settings.dmgNumbers) { const q = tmpV.copy(r.root.position); q.y += r.sl ? 1.4 : 2; q.project(camera); if (q.z < 1) hud.damageNumber(m.vid, m.dmg, m.head, (q.x * 0.5 + 0.5) * innerWidth + 26, (0.5 - q.y * 0.5) * innerHeight + 20); }
      hud.hitmarker(m.head, m.kill); sfx(m.kill ? 'kill' : m.head ? 'headshot' : 'hit'); if (m.kill && m.victim) hud.eliminated(m.victim); }
    else { // damage direction: angle of the attacker relative to where I look (0 = ahead, clockwise)
      const dx = m.ox - player.pos.x, dz = m.oz - player.pos.z, s = Math.sin(player.yaw), c = Math.cos(player.yaw);
      hud.damageIndicator(Math.atan2(dx * c - dz * s, -dx * s - dz * c)); sfx('hurt');
    }
  }
  else if (m.t === 'kill') {
    hud.feedLine(m.kid === myId ? 'You' : m.killer, icons[m.w], m.head, m.vid === myId ? 'You' : m.victim, solo() ? 0 : m.team); remotes.killed(m.vid, m.dx, m.dz); if (m.vid === myId) killerId = m.kid; // arrives just before "died"
    if (m.kid === myId) {
      const text = m.mu >= 5 ? 'Rampage' : m.mu === 4 ? 'Quad kill' : m.mu === 3 ? 'Triple kill' : m.mu === 2 ? 'Double kill' : m.st === 10 ? 'Unstoppable' : m.st === 5 ? 'On fire' : m.head ? 'Headshot' : '';
      if (text) { hud.medal(text); if (text !== 'Headshot') { sfx('medal', { delay: 0.15 }); announce(text); } }
    } else if (m.aid === myId) { hud.medal('Assist'); sfx('assist'); }
  }
  else if (m.t === 'died') {
    player.die(); alive = false; sfx('death'); hud.unblind(); firing = false; adsHeld = adsToggle = false;
    const wait = m.respawnMs < 0; // bomb: back in the next round
    spec.died(m.by ? killerId : 0);
    deadBy = m.by || '-'; $('deadTop').textContent = m.by ? 'Eliminated by' : 'You are in'; $('deadBy').textContent = m.by || 'Next round'; $('deadInfo').textContent = !m.by ? 'You start with the next round' : `${m.head ? 'Headshot' : 'Hit'} with the ${nameOfKill(m.w)}, ${m.hp} HP left`;
    $('deadGuns').style.display = S.opt.mode === 'gun' ? 'none' : ''; deadUntil = wait ? Infinity : performance.now() + m.respawnMs; refreshUI();
  }
  else if (m.t === 'full' || m.t === 'closed') {
    quit(m.t === 'full' ? priv ? 'This room is full (10 players)' : 'This room is full (10 players). A private room is still possible' : 'The connection was lost'); if (m.t === 'closed') showConn(false); // checkConn turns it green again
  }
};

// ---------- buttons ----------
function showConn(on) { const c = $('conn'); if (c.classList.contains('on') === on) return; c.classList.toggle('on', on); c.lastChild.textContent = on ? 'Connected' : 'Disconnected'; }
let asking = false;
async function checkConn() { // on the name screen: is the server really there? A tiny file is enough to find out
  if (net || asking || document.hidden) return; asking = true; const stop = new AbortController(), t = setTimeout(() => stop.abort(), 4000); let on = false;
  try { on = (await fetch('./assets/sounds/list.json', { cache: 'no-store', signal: stop.signal })).ok; } catch {}
  clearTimeout(t); asking = false; if (!net) showConn(on);
}
setInterval(checkConn, 4000); checkConn(); for (const n of ['online', 'offline', 'visibilitychange']) addEventListener(n, checkConn);
$('joinForm').onsubmit = e => {
  e.preventDefault(); initAudio();
  const name = $('name').value.trim().slice(0, 16) || 'Player';
  try { localStorage.setItem('name', name); } catch {}
  const code = codeIn($('room').value); if (priv && $('room').value && !code) { $('status').textContent = 'A room code has 4 letters'; return; }
  $('status').textContent = '';
  if (touch.on) fullScreen(); if (!net) net = connect(name, mySkin, onMsg, priv ? code || 'new' : '', accountKey());
  $('name').blur(); refreshUI();
};
initAccount({ // what belongs to an account. Shadows and the FPS counter depend on the computer: they stay here
  collect: () => { const { shadows, showFps, ...set } = settings; return { skin: mySkin, gun: myPick, side: mySide, melee: myMelee, pow: myPow, set }; },
  apply: d => {
    if (d.set && typeof d.set === 'object') useSettings({ ...d.set, shadows: settings.shadows, showFps: settings.showFps });
    if (typeof d.skin === 'string') { mySkin = d.skin; try { localStorage.setItem('lanshots.skin', mySkin); } catch {} }
    pick({ gun: d.gun, side: SIDEARMS.includes(d.side) ? d.side : mySide, melee: MELEE_IDS.includes(d.melee) ? d.melee : myMelee, pow: Array.isArray(d.pow) && d.pow.length === 2 && d.pow[0] !== d.pow[1] && d.pow.every(k => POWER_IDS.includes(k)) ? d.pow : myPow });
  },
  free: () => !net, open: on => { accOpen = on; refreshUI(); }, name: n => { $('name').value = n; try { localStorage.setItem('name', n); } catch {} },
});
$('switchTeam').onclick = () => net && S.me && net.send({ t: 'team', team: 3 - S.me.team });
$('readyBtn').onclick = () => net && S.me && net.send({ t: 'ready', r: S.me.rd ? 0 : 1 });
$('playBtn').onclick = lockMouse;
function spawnNow() { if (net && deadBy && !settingsOpen && performance.now() >= deadUntil) { net.send({ t: 'spawn' }); if (!locked()) lockMouse(); } }
$('spawnBtn').onclick = spawnNow; $('watchPrev').onclick = () => spec.next(-1); $('watchNext').onclick = () => spec.next(1);
initTouch({ player, fire: on => { firing = on; }, aim: () => { adsToggle = !adsToggle; }, reload: () => net && net.send({ t: 'reload' }), swap: () => net && net.send({ t: 'switch' }), power: usePower, kunai: throwKunai,
  board: () => { boardOpen = !boardOpen; refreshUI(); }, menu: () => { boardOpen = false; settingsOpen = true; refreshUI(); },
  changed: () => { firing = adsHeld = adsToggle = false; setPixels(); fitUI(); refreshSettingsUI(); refreshUI(); } });
setPixels();

// ---------- input ----------
document.addEventListener('pointerlockchange', () => {
  if (!locked()) { firing = false; adsHeld = adsToggle = false; player.keys = {}; if (inMatch() && !page) settingsOpen = true; } // Esc in a match opens the settings
  else settingsOpen = false;
  refreshUI();
});
for (const n of ['pointerdown', 'pointerup']) addEventListener(n, () => initAudio()); // phones allow sound only after the finger is lifted
addEventListener('gesturestart', e => e.preventDefault()); // iPhone: no zooming with two fingers
addEventListener('contextmenu', e => e.preventDefault()); // right mouse = aim, not a browser menu
const MOVE = ['forward', 'back', 'left', 'right', 'jump', 'slide'];
function press(a) { // an action (keys.js) starts, by key or by mouse button, while I control my player
  if (MOVE.includes(a)) player.keys[a] = true;
  else if (a === 'fire') { firing = true; if (curW.burst && burstLeft <= 0) burstLeft = curW.burst; }
  else if (a === 'aim') { if (settings.toggleAds) adsToggle = !adsToggle; else adsHeld = true; }
  else if (alive && a === 'reload') net.send({ t: 'reload' });
  else if (alive && a === 'swap') net.send({ t: 'switch' });
  else if (a === 'power1' || a === 'power2') usePower(a === 'power1' ? 0 : 1);
  else if (a === 'kunai') throwKunai();
}
function letGo(a) {
  if (MOVE.includes(a)) player.keys[a] = false; else if (a === 'fire') firing = false; else if (a === 'aim' && !settings.toggleAds) adsHeld = false;
}
const dead = () => inMatch() && S.me && !S.me.alive && deadBy;
function anywhere(a) { // actions that also work while the mouse is free or I am dead. Returns true if it did something
  if (!net || !inMatch() || settingsOpen) return false;
  if (a === 'loadout') { openPage(page ? '' : 'loadout'); return true; }
  if (page) return false;
  if (a === 'board') { if (!boardOpen) { boardOpen = true; refreshUI(); } return true; }
  if (a === 'jump' && dead()) { spawnNow(); return true; }
  if (dead() && (a === 'fire' || a === 'right' || a === 'left') && spec.next(a === 'left' ? -1 : 1)) return true; // watch another teammate
  return false;
}
addEventListener('mousedown', e => { if (!mouseLocked()) return; const a = actionOf(settings.keys, 'Mouse' + e.button); if (!anywhere(a)) press(a); });
addEventListener('mouseup', e => { const a = actionOf(settings.keys, 'Mouse' + e.button); letGo(a); if (a === 'board' && boardOpen) { boardOpen = false; refreshUI(); } });
addEventListener('keydown', e => {
  if (e.target.matches && e.target.matches('#name, #room, #xhCode, #accForm input') && e.code !== 'Escape') return; // typing
  if (e.code === 'Backquote') { e.preventDefault(); if (!e.repeat) { setSetting('showFps', !settings.showFps); refreshSettingsUI(); } return; } // ` = FPS counter on / off
  const a = actionOf(settings.keys, e.code); if (a && inMatch() && !settingsOpen && !page) e.preventDefault(); if (e.repeat) return;
  if (e.code === 'Escape' && page) return openPage('');
  if (e.code === 'Escape' && !locked() && (net || settingsOpen)) { settingsOpen = !settingsOpen; return refreshUI(); }
  if (dead() && !settingsOpen && /^Digit[1-9]$/.test(e.code)) return pickFirst(firstIds()[Number(e.code.slice(5)) - 1]); // death screen: gun for the next life
  if (a && !anywhere(a) && net && mouseLocked()) press(a);
});
let wheelT = 0; addEventListener('wheel', e => { if (settings.wheel && locked() && alive && inMatch() && Math.abs(e.deltaY) > 10 && performance.now() - wheelT > 300) { wheelT = performance.now(); net.send({ t: 'switch' }); } }, { passive: true });
addEventListener('keyup', e => { const a = actionOf(settings.keys, e.code); letGo(a); if (a === 'board' && boardOpen) { boardOpen = false; refreshUI(); } });
addEventListener('blur', () => { firing = false; adsHeld = false; boardOpen = false; });
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight); fitUI(); drawCrosshair($('cross'), settings.xh);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); vm.resize(innerWidth / innerHeight);
});

let burstT = 0; // time of the last shot of a burst: a short click still fires all three
function tryFire(t) { // the server decides everything (ammo, cooldown, reload); we just ask every frame while the trigger is held
  if (!firing && burstLeft > 0 && t - burstT > 400) burstLeft = 0;
  if ((!firing && burstLeft <= 0) || !net || !locked() || !alive || !mapReady() || W.st === 'reloading' || t - lastFireSend < 12) return;
  lastFireSend = t; player.aim(dir);
  net.send({ t: 'fire', ads: player.adsAmt > 0.7 ? 1 : 0, ox: round(player.pos.x), oy: round(player.pos.y + player.eye), oz: round(player.pos.z),
    dx: round(dir.x, 1e5), dy: round(dir.y, 1e5), dz: round(dir.z, 1e5), rt: Math.round(viewT) }); // rt = the moment I see on my screen, for lag compensation
  // Online the answer of the server takes a moment. So that the gun does not feel slow, my own shot is shown at once; the server still decides what it hits.
  if (mine.open && t - mine.at > 600 + rtt) mine.open = 0; // the server did not accept it
  if (rtt > 35 && t >= mine.next && W.mag - mine.open > 0) { let gap = 60000 / curW.rpm; mine.n = t - mine.next < gap ? (mine.n || 0) + 1 : 1; if (curW.burst && mine.n >= curW.burst) { mine.n = 0; gap += curW.burstPause * 1000; } mine.next = t - mine.next < gap ? mine.next + gap : t + gap; mine.open++; mine.at = t; myShot(); }
}

function spectate(dt) { // I am dead: the camera follows somebody else (spectate.js), the death screen says who it is
  const id = spec.choose(dt, S.players, S.me, myTeam(), S.opt.mode === 'bomb'), r = remotes.map.get(id), p = S.players.find(q => q.id === id), box = $('s-dead');
  if (r) { if (!spec.view(r, camera, map, dt)) r.root.visible = false; r.tag.visible = false; } // no room for the camera: look through their eyes
  else if (deadBy === '-') flyAround(); // I joined during a round and have no body yet
  box.classList.toggle('watch', !!r); $('watch').className = !r ? '' : 'show' + (p && myTeam() ? p.team === 1 ? ' r' : ' bl' : '') + (spec.canSwitch ? ' more' : ''); if (p && $('watchName').textContent !== p.name) $('watchName').textContent = p.name;
}
const flyAround = () => { const a = performance.now() * 0.00004, c = mapMiddle(); camera.position.set(c.x + Math.sin(a) * c.r, c.y + c.r * 0.55, c.z + Math.cos(a) * c.r); camera.lookAt(c.x, c.y, c.z); };

// ---------- main loop ----------
refreshUI();
let last = performance.now(), fogWas = 0;
(function loop(t) {
  requestAnimationFrame(loop);
  const dt = Math.max(0, Math.min((t - last) / 1000, 0.05)); last = t;
  const live = alive && mapReady(), active = live && locked(), wasG = player.onGround, vy0 = player.vy;
  player.adsWant = active && W.st !== 'reloading' && !curW.melee && (touch.on || settings.toggleAds ? adsToggle : adsHeld);
  const zoom = 1 + (curW.ads.fovMult - 1) * ease(player.adsAmt);
  if (live) { // also with the settings open: you stop, but you still fall and finish a slide
    player.others = []; for (const r of remotes.map.values()) if (r.alive) player.others.push(r.root.position);
    if (!active) player.keys = {}; player.update(dt);
    const foes = []; if (active) for (const r of remotes.map.values()) if (r.alive && (!r.team || r.team !== S.me.team) && !r.protect && ![...pfx.zones.values()].some(z => z.k === 'smoke' && smokeBlocks(z, camera.position, { x: r.root.position.x, y: r.root.position.y + 1.2, z: r.root.position.z }))) foes.push({ x: r.root.position.x, y: r.root.position.y, z: r.root.position.z, sl: r.sl });
    if (active) aimAssist(player, foes, map, (touch.on ? settings.touchAssist : settings.aimAssist) / 100, zoom, firing || player.mouseT < 0.15 || (player.adsAmt > 0.5 && player.moving), dt);
    if (player.sliding && !wasSliding) { sfx('slide'); fx.dust(player.pos); }
    if (player.padded) sfx('pad');
    if (player.onGround && !player.sliding && !player.crouching) { stepAcc += player.speed * dt; if (stepAcc > 2.2) { stepAcc = 0; sfx('step', { gain: 0.6 }); } }
    if (!wasG && player.onGround && vy0 < -3) { sfx('land', { gain: 0.8 }); if (vy0 < -7) fx.dust(player.pos); }
    if (S.me && S.me.hp <= 30 && t - heartT > 850) { heartT = t; sfx('heart', { gain: 0.9 - S.me.hp * 0.015 }); }
  }
  wasSliding = player.sliding;
  player.applyCamera(dt);
  if (!inMatch()) flyAround(); // behind the menus the camera flies slowly around the arena
  // camera FOV: zoom while aiming, small widening kick while sliding
  fovKick += ((player.dashT > 0 ? 12 : player.sliding ? 6 : 0) - fovKick) * Math.min(1, dt * (player.dashT > 0 ? 18 : 8));
  const fov = settings.fov * zoom + fovKick;
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
  const isAds = player.adsAmt > 0.5; if (isAds !== wasAds) { wasAds = isAds; if (alive) sfx('ads', { gain: 0.6 }); }
  if (clock !== null) viewT = t - clock - viewDelay;
  if (net && t - pingT > 2000) { pingT = t; net.send({ t: 'ping', c: Math.round(performance.now()) }); }
  if (net && !settingsOpen) { // the 3D stage of the menus
    const me = S.me, seen = id => $(id).classList.contains('show');
    if (seen('s-loadout')) { if (slot < 2) showStage($('gunHold'), { gun: [first(), mySide][slot] }, dt); }
    else if (me && (seen('s-skins') || seen('s-lobby'))) showStage($(seen('s-skins') ? 'skinHold' : 'lobbyHold'), { skin: me.sk, gun: first(), team: myTeam() }, dt);
  }
  remotes.me = alive ? { x: player.pos.x, y: player.pos.y, z: player.pos.z, sl: player.sliding ? 1 : player.crouching ? 2 : 0 } : null; remotes.update(dt, viewT / 1000); if (dead()) spectate(dt); fx.update(dt); pfx.update(dt); const fog = alive || (dead() && spec.id) ? pfx.inside(camera.position) : 0; if (fog !== fogWas) { fogWas = fog; $('smoked').style.opacity = fog; } world.follow(camera.position);
  if (net) tryFire(t);
  sendTimer += dt;
  if (net && sendTimer > 0.05) { // report our position 20x per second
    sendTimer = 0;
    if (alive && mapReady()) net.send({ t: 'state', x: round(player.pos.x), y: round(player.pos.y), z: round(player.pos.z), yaw: round(player.aimYaw, 1000), pitch: round(player.aimPitch, 1000),
      g: player.onGround ? 1 : 0, sl: player.sliding ? 1 : player.crouching ? 2 : 0, ads: player.adsAmt > 0.5 ? 1 : 0 });
  }
  vm.visible = alive && S.ph === 'playing';
  if (vm.visible) {
    hud.setProtection(S.me && S.me.sp ? Math.max(0.1, (protUntil - t) / 1000) : 0);
    hud.setSlide(player.slideReady, player.sliding ? 1 - player.slideT / SL.time : 1 - player.slideCd / SL.cooldown);
    pows.forEach((p, i) => { p.key = touch.on ? '' : keyName(settings.keys['power' + (i + 1)]); if (p.ready > 0 && t >= p.ready) { p.ready = 0; if (p.said) sfx('ready'); p.said = false; } else if (p.ready > t) p.said = true; });
    hud.setPowers(touch.on ? powerButtons : powBoxes, pows, t); hud.setKunai(touch.on ? kunaiButton : $('kunaiBox'), S.opt.mode === 'melee' ? -1 : kunais, touch.on ? '' : keyName(settings.keys.kunai));
    hud.setTask(...goals.task({ team: S.me ? S.me.team : 0, id: myId, x: player.pos.x, y: player.pos.y, z: player.pos.z }));
    if (touch.on) updateTouch(player.adsWant, otherGun());
    const hint = mapReady() ? '' : 'Loading the map'; if ($('hint').textContent !== hint) $('hint').textContent = hint;
    player.aim(dir); let free = curW.melee ? 9 : map.raycast(camera.position, dir, 1.2); if (!curW.melee) for (const r of remotes.map.values()) if (r.alive) { const p = r.root.position, h = Math.abs(p.x - player.pos.x) + Math.abs(p.z - player.pos.z) < 3 && rayPlayer(camera.position, dir, { x: p.x, y: p.y, z: p.z, sl: r.sl }); if (h) free = Math.min(free, h.t); }
    vm.update(dt, { near: Math.max(0, Math.min(1, (1.05 - free) / 0.55)), yaw: player.yaw, pitch: player.pitch, vy: player.vy, moving: player.moving, speed: player.speed, grounded: player.onGround, sliding: player.sliding, ads: player.adsAmt, scope: curW.scope });
  } else if (deadBy) { const w = Math.ceil((deadUntil - t) / 1000), text = w === Infinity ? 'Wait for the next round' : w > 0 ? 'Back in ' + w : touch.on ? '' : `Press ${keyName(settings.keys.jump)} to spawn`; $('spawnBtn').disabled = w > 0; if ($('deadTimer').textContent !== text) $('deadTimer').textContent = text; }
  camera.updateMatrixWorld(); goals.update(dt, camera, vm.visible && !settingsOpen && !page && S.me ? { team: S.me.team, id: myId, x: player.pos.x, y: player.pos.y, z: player.pos.z } : null, innerWidth, innerHeight);
  const scoped = vm.visible && vm.scoped && !settingsOpen;
  $('scope').style.display = scoped ? 'block' : 'none';
  $('cross').style.display = active && player.adsAmt < 0.2 ? 'block' : 'none'; // the sights replace the crosshair when aiming
  renderer.clear();
  renderer.render(scene, camera);
  if (vm.visible) { renderer.clearDepth(); renderer.render(vm.scene, vm.camera); }
  if (inMatch() && locked() && !document.hidden && settings.shadows === 'auto' && !autoLow) { // slow PC: switch the shadows off by itself after 3 slow seconds
    slowFor = dt > 1 / 42 ? slowFor + dt : Math.max(0, slowFor - dt * 2); if (slowFor > 3) { autoLow = true; setShadows(); setPixels(); }
  }
  frames++; if (t - fpsT >= 500) { if (settings.showFps) $('fps').textContent = Math.round(frames * 1000 / (t - fpsT)) + ' FPS'; frames = 0; fpsT = t; }
})(last);

