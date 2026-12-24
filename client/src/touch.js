// Touch controls for phones and tablets. Left half of the screen: a joystick that appears under your thumb. Right half: drag to look around.
// The buttons are on top of that; dragging from "Fire", "Aim" or a power also turns the view, so you can shoot and aim with one thumb.
// The game switches to touch by itself as soon as a finger touches the screen, and back when a mouse is used on a PC with a touchscreen.
// Every button can be moved and resized: Settings > Controls > Button layout (editTouch). Saved in settings.touchPos: { fire: { x, y, s } } = middle (0..1 of the screen) and size.
import { settings, setSetting } from './settings.js';
import { icon } from './icons.js';

const phone = matchMedia('(pointer: coarse)').matches; // the main input is a finger
export const touch = { on: phone };
const LOOK = 2.4;                      // how many "mouse pixels" one finger pixel counts
const el = (cls, text) => { const e = document.createElement('div'); e.className = cls; if (text) e.textContent = text; return e; };
const layer = el(''), base = el('tbase'), knob = el('tknob'), fingers = new Map(); // finger id -> what it is doing
layer.id = 'touch'; base.append(knob); layer.append(base);
const buttons = {};
for (const [id, text, pic] of [['fire', 'Shoot', 'fire'], ['aim', 'Aim', 'aim'], ['jump', 'Jump', 'jump'], ['slide', 'Slide', 'slide'], ['reload', 'Reload', 'reload'], ['swap', 'Change gun', 'swap'], ['power1', 'Power 1', ''], ['power2', 'Power 2', ''], ['kunai', 'Throw kunai', 'kunai'], ['board', 'Scoreboard', 'board'], ['menu', 'Settings', 'gear']]) {
  const b = buttons[id] = el('tb t-' + id); b.dataset.b = id; b.setAttribute('role', 'button'); b.setAttribute('aria-label', text); if (pic) b.innerHTML = icon(pic); layer.append(b);
}
export const kunaiButton = buttons.kunai, powerButtons = [buttons.power1, buttons.power2]; // hud.js draws the power and its waiting time into them
const face = (id, key, text, html) => { const b = buttons[id]; if (b._face === key) return; b._face = key; b.setAttribute('aria-label', text); b.innerHTML = html; }; // another picture on a button
let unit = 4, G = null, edit = null; // unit = 1 % of the short side of the screen (px); G = the functions main.js gives us; edit = the layout editor is open

export function initTouch(game) { // { player, fire(on), aim(), reload(), swap(), power(i), kunai(), board(), menu(), changed() }
  G = game; document.getElementById('ui').after(layer); document.body.classList.toggle('touch', touch.on); sizeTouch();
  addEventListener('pointerdown', e => {
    const want = e.pointerType === 'touch' || (e.pointerType === 'mouse' && !phone ? false : touch.on); if (want === touch.on) return;
    touch.on = want; document.body.classList.toggle('touch', want); if (want && document.pointerLockElement) document.exitPointerLock(); if (!want) release(); G.changed();
  }, true);
  layer.addEventListener('touchstart', e => { if (!e.target.closest('.tbar')) e.preventDefault(); }, { passive: false }); // no scrolling, zooming or text selection while playing
  layer.addEventListener('pointerdown', down); layer.addEventListener('pointermove', move);
  for (const n of ['pointerup', 'pointercancel']) layer.addEventListener(n, up);
}
export function sizeTouch() {
  unit = Math.min(innerWidth, innerHeight, 620) / 100 * settings.touchSize / 100; layer.style.setProperty('--u', unit + 'px'); layer.style.setProperty('--a', settings.touchAlpha / 100);
  for (const [id, b] of Object.entries(buttons)) { // moved buttons: place them by their middle
    const p = settings.touchPos[id], s = b.style; s.left = p ? p.x * 100 + '%' : ''; s.top = p ? p.y * 100 + '%' : ''; s.right = s.bottom = p ? 'auto' : ''; s.transform = p ? `translate(-50%,-50%) scale(${p.s})` : '';
  }
}

function down(e) {
  if (e.target.closest('.tbar')) return; if (edit) return editDown(e);
  e.preventDefault(); try { layer.setPointerCapture(e.pointerId); } catch {}
  const hit = e.target.closest('[data-b]'), id = hit && hit.dataset.b, f = { do: id || (e.clientX < innerWidth * 0.45 ? 'move' : 'look'), x: e.clientX, y: e.clientY }, P = G.player;
  if (f.do === 'move' && [...fingers.values()].some(q => q.do === 'move')) f.do = 'look';
  fingers.set(e.pointerId, f); if (id) buttons[id].classList.add('on');
  if (f.do === 'move') { f.x0 = f.x; f.y0 = f.y; place(f); }
  else if (id === 'fire') G.fire(true);
  else if (id === 'jump') P.keys.jump = true;
  else if (id === 'power1') G.power(0);
  else if (id === 'power2') G.power(1);
  else if (id === 'slide') { // running: slide. Standing still: crouch, tap again to stand up
    if (P.keys.slide) P.keys.slide = false; else { P.keys.slide = true; f.tap = !!P.stick; }
  } else if (id) G[id]();
}
function move(e) {
  if (edit) return editMove(e);
  const f = fingers.get(e.pointerId); if (!f) return;
  const dx = e.clientX - f.x, dy = e.clientY - f.y; f.x = e.clientX; f.y = e.clientY;
  if (f.do === 'move') place(f);
  else if (/^(look|fire|aim|power|kunai)/.test(f.do)) G.player.look(dx * LOOK, dy * LOOK, settings.touchSens, settings.touchSens * 0.65);
}
function up(e) {
  if (edit) return editUp();
  const f = fingers.get(e.pointerId); if (!f) return; fingers.delete(e.pointerId); if (buttons[f.do]) buttons[f.do].classList.remove('on');
  if (f.do === 'move') { G.player.stick = null; base.classList.remove('on'); }
  else if (f.do === 'fire') G.fire(false);
  else if (f.do === 'jump') G.player.keys.jump = false;
  else if (f.do === 'slide' && f.tap) G.player.keys.slide = false;
}
function place(f) { // joystick: the direction is free, the speed grows until the thumb is near the edge of the circle
  const R = 11 * unit; let x = f.x - f.x0, y = f.y - f.y0; const d = Math.hypot(x, y);
  if (d > R * 1.4) { f.x0 += x * (1 - R * 1.4 / d); f.y0 += y * (1 - R * 1.4 / d); x = f.x - f.x0; y = f.y - f.y0; } // the circle follows a thumb that moves too far
  const n = Math.hypot(x, y), k = n > R ? R / n : 1; base.classList.add('on'); base.style.left = f.x0 + 'px'; base.style.top = f.y0 + 'px'; knob.style.transform = `translate(${x * k}px,${y * k}px)`;
  G.player.stick = n > R * 0.18 ? { x: x / n, y: y / n, n: Math.min(1, n / (R * 0.75)) } : null;
}
function release() { // let go of everything (death, menu)
  if (!fingers.size && !G.player.stick && !G.player.keys.slide) return;
  fingers.clear(); for (const b of Object.values(buttons)) b.classList.remove('on'); base.classList.remove('on'); G.player.stick = null; G.player.keys = {}; G.fire(false);
}
export function showTouch(on) { on = on && touch.on; if (!on && G && touch.on && !edit) release(); layer.classList.toggle('show', on || !!edit); }
export function updateTouch(aiming, other) { // every frame while playing. other = { name, pic } of the gun you would change to, null = cannot change
  const P = G.player; const low = P.stick ? 'slide' : P.crouching ? 'stand' : 'crouch'; face('slide', low, low, icon(low)); if (other) face('swap', other.name, 'Change to ' + other.name, `<img src="${other.pic}" alt="" draggable="false">${icon('swap')}`); buttons.swap.style.display = other ? '' : 'none';
  buttons.slide.classList.toggle('dim', !!P.stick && !P.slideReady); buttons.aim.classList.toggle('on', aiming);
}

// ---------- layout editor: drag a button to move it, + and - change its size ----------
export function editTouch() {
  if (edit) return; const bar = el('tbar'), act = (text, cls, fn) => { const b = document.createElement('button'); b.className = 'btn ' + cls; b.textContent = text; b.onclick = fn; bar.append(b); };
  edit = { id: 'fire', bar, drag: null }; bar.append(el('', 'Drag the buttons'));
  act('-', '', () => size(1 / 1.12)); act('+', '', () => size(1.12)); act('Reset', '', () => { setSetting('touchPos', {}); mark(); }); act('Done', 'y', closeEdit);
  for (const [i, id] of [[0, 'dash'], [1, 'smoke']]) if (!powerButtons[i].firstChild) powerButtons[i].innerHTML = icon(id);
  layer.append(bar); layer.classList.add('edit', 'show'); for (const b of Object.values(buttons)) b.style.display = ''; mark();
}
export function closeEdit() { if (!edit) return; edit.bar.remove(); edit = null; layer.classList.remove('edit', 'show'); for (const b of Object.values(buttons)) b.classList.remove('sel'); }
const mark = () => { for (const id in buttons) buttons[id].classList.toggle('sel', id === edit.id); };
const spot = id => { const r = buttons[id].getBoundingClientRect(), p = settings.touchPos[id]; return { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight, s: p ? p.s : 1 }; };
const save = (id, p) => { const r = buttons[id].getBoundingClientRect(), mx = r.width / 2 / innerWidth, my = r.height / 2 / innerHeight, c = (v, m) => Math.max(m, Math.min(1 - m, v)); setSetting('touchPos', { ...settings.touchPos, [id]: { x: +c(p.x, mx).toFixed(4), y: +c(p.y, my).toFixed(4), s: +p.s.toFixed(3) } }); };
function size(k) { const p = spot(edit.id); p.s = Math.max(0.6, Math.min(2, p.s * k)); save(edit.id, p); }
function editDown(e) { e.preventDefault(); const b = e.target.closest('[data-b]'); if (!b) return; try { layer.setPointerCapture(e.pointerId); } catch {} const p = spot(b.dataset.b); edit.id = b.dataset.b; edit.drag = { dx: p.x * innerWidth - e.clientX, dy: p.y * innerHeight - e.clientY }; mark(); }
function editMove(e) { if (!edit.drag) return; const p = spot(edit.id); p.x = (e.clientX + edit.drag.dx) / innerWidth; p.y = (e.clientY + edit.drag.dy) / innerHeight; save(edit.id, p); }
function editUp() { edit.drag = null; }

export function fullScreen() { // hides the address bar. iPhones do not offer this to web pages; the game works there too
  if (!phone || document.fullscreenElement) return; const r = document.documentElement;
  try { const p = r.requestFullscreen && r.requestFullscreen({ navigationUI: 'hide' }); if (p) p.then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape')).catch(() => {}); } catch {}
}
