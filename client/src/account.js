// The account of a player (only in the always-online version, cloud/account.js): the account screen, and saving in the background.
// This browser remembers a random key and never the password. Everything still works without an account: then it is only saved in this browser.
const $ = id => document.getElementById(id), KEY = 'lanshots.account', WAIT = 2500; // ms without another change until something is saved
const TEXT = { name: 'A name has 3 to 16 letters or numbers', password: 'A password needs at least 8 characters', taken: 'This name is already taken', wrong: 'Wrong name or password', wait: 'Too many tries. Please wait 10 minutes', key: 'Please log in again', no: 'That did not work', net: 'No answer. Please try again' };
let me = null, G = null, mode = 'in', timer = 0, last = '', busy = false, version = 0; // me = { name, key, stats }, mode = in | new | me | pass | delete, last = what the account has already saved
try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.name && s.key) me = { name: s.name, key: s.key }; } catch {}

async function ask(m, more) {
  try { const r = await fetch('./account', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(m), ...more }); return await r.json(); } catch { return { e: 'net' }; }
}
const mine = m => ({ name: me.name, key: me.key, ...m });
function remember(a) { // logged in (a = answer of the server) or out (null)
  version++; clearTimeout(timer); me = a && { name: a.name, key: a.key, stats: a.stats };
  try { if (me) localStorage.setItem(KEY, JSON.stringify({ name: me.name, key: me.key })); else localStorage.removeItem(KEY); } catch {}
}
function use(a) { if (a.data) G.apply(a.data); last = a.data ? JSON.stringify(G.collect()) : ''; saveSoon(); }
export const accountKey = () => me ? `${me.key}:${me.name}` : undefined; // the game room needs it to write down my matches
export function saveSoon() { if (!me || !G || JSON.stringify(G.collect()) === last) return; clearTimeout(timer); timer = setTimeout(save, WAIT); }
async function save(more) {
  clearTimeout(timer); if (!me) return; const data = G.collect(), text = JSON.stringify(data), v = version; if (text === last) return;
  const r = await ask(mine({ do: 'save', data }), more); if (v !== version) return; if (r.ok) last = text; else if (r.e === 'key') { remember(null); draw(); }
}
async function refresh(all) { // the newest numbers; all = character, loadout and settings too (when the page opens)
  if (!me) return; const v = version, r = await ask(mine({ do: 'get' })); if (v !== version) return;
  if (r.e === 'key') { remember(null); draw(); return; } if (r.e) return;
  me.stats = r.stats; if (all && G.free()) use(r); draw();
}

function draw() {
  const pages = { in: ['Log in', 'Log in'], new: ['New account', 'Create account'], pass: ['Change password', 'Change password'], delete: ['Delete account', 'Delete for ever'] };
  if (me && (mode === 'in' || mode === 'new')) mode = 'me'; if (!me && !(mode === 'in' || mode === 'new')) mode = 'in';
  $('accBtn').textContent = me ? me.name : 'Log in'; const show = (id, on) => { $(id).style.display = on ? '' : 'none'; };
  $('accTitle').textContent = me ? me.name : 'Account'; show('accSeg', !me); [...$('accSeg').children].forEach((e, i) => e.classList.toggle('on', (i === 1) === (mode === 'new')));
  show('accName', !me); show('accPass', mode !== 'me'); show('accFresh', mode === 'pass'); show('accGo', mode !== 'me'); show('accStats', mode === 'me'); show('accMore', mode === 'me');
  $('accPass').placeholder = mode === 'pass' ? 'Old password' : 'Password'; $('accPass').autocomplete = mode === 'new' ? 'new-password' : 'current-password';
  if (pages[mode]) $('accGo').textContent = pages[mode][1]; $('accGo').disabled = busy;
  if (mode === 'new' && !$('accNote').textContent) $('accNote').textContent = 'Remember your password: without it nobody can open your account';
  if (mode === 'delete' && !$('accNote').textContent) $('accNote').textContent = 'This cannot be undone';
  if (me) { const s = me.stats || { m: 0, w: 0, k: 0, d: 0 }; $('accStats').replaceChildren(...[['Matches', s.m], ['Wins', s.w], ['Kills', s.k], ['Kills per death', (s.k / Math.max(1, s.d)).toFixed(1)]].map(([t, v]) => { const d = document.createElement('div'), b = document.createElement('b'), n = document.createElement('span'); b.className = 'f'; b.textContent = v; n.textContent = t; d.append(b, n); return d; })); }
}
function go(to, text = '') { mode = to; $('accPass').value = $('accFresh').value = ''; $('accNote').textContent = text; draw(); }

// game: collect() = what is to be saved, apply(data) = use it, free() = not in a game, open(on) = show or hide the screen, name(n) = my name
export async function initAccount(game) {
  if (location.protocol !== 'https:' && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return; // LAN: nobody should send a password without encryption
  let here = false; try { const r = await fetch('./account'); here = r.ok && (await r.json()).accounts === 1; } catch {} if (!here) return;
  G = game; $('accBtn').style.display = '';
  $('accBtn').onclick = () => { go(me ? 'me' : 'in'); G.open(true); refresh(); }; $('accBack').onclick = () => { if (mode === 'pass' || mode === 'delete') return go('me'); go(me ? 'me' : 'in'); G.open(false); };
  [...$('accSeg').children].forEach((e, i) => { e.onclick = () => go(i ? 'new' : 'in'); e.onkeydown = k => { if (k.key === 'Enter' || k.key === ' ') { k.preventDefault(); e.onclick(); } }; });
  $('accOut').onclick = async () => { await save(); const m = me && mine({ do: 'out' }); remember(null); go('in'); if (m) ask(m); };
  $('accChange').onclick = () => go('pass'); $('accDelete').onclick = () => go('delete');
  $('accForm').onsubmit = async e => {
    e.preventDefault(); if (busy || mode === 'me') return; const at = mode, name = me ? me.name : $('accName').value.trim(), password = $('accPass').value, fresh = $('accFresh').value;
    const no = !me && !/^[\p{L}\p{M}\p{N} _.-]{3,16}$/u.test(name) ? 'name' : at !== 'in' && (at === 'pass' ? fresh : password).length < 8 ? 'password' : ''; if (no) { $('accNote').textContent = TEXT[no]; return; }
    busy = true; $('accNote').textContent = 'One moment'; draw(); if (me) await save();
    const r = await ask({ do: at, name, password, ...(me && { key: me.key }), ...(at === 'pass' && { fresh }), ...(at === 'new' && { data: G.collect() }) }); busy = false;
    if (r.e) { $('accNote').textContent = me && r.e === 'wrong' ? 'Wrong password' : TEXT[r.e] || TEXT.no; $('accPass').value = ''; if (r.e === 'key') { remember(null); go('in', TEXT.key); } return draw(); }
    if (at === 'delete') { remember(null); return go('in', 'Your account is deleted'); }
    remember(r); if (at !== 'pass') { G.name(r.name); use(r); } go('me', at === 'pass' ? 'Password changed. Other devices are logged out' : '');
  };
  addEventListener('pagehide', () => { if (timer) save({ keepalive: true }); });
  draw(); refresh(true);
}
