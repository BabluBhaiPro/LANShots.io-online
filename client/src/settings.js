// Player settings (saved in this browser's localStorage) and the Settings screen. Changes apply instantly.
import { drawCrosshair, cleanCrosshair, toCode, fromCode, XH_DEFAULT, XH_LIMITS, XH_SHAPES, XH_PRESETS } from './crosshair.js';

import { ACTIONS, DEFAULT_KEYS, cleanKeys, usable, setKey, keyName } from './keys.js';

const KEY = 'lanshots.settings.v2'; // new settings added later automatically get their default (see the merge below)
export const DEFAULTS = {
  sens: 1.0, adsSens: 0.7, toggleAds: false, fov: 75, volume: 60, invertY: false, aimAssist: 20, bob: true, showFps: false, shadows: 'auto', dmgNumbers: true, announcer: true, touchSens: 1, touchAssist: 50, touchSize: 100, touchAlpha: 85, wheel: true, darkFlash: false,
  xh: XH_DEFAULT, keys: DEFAULT_KEYS, touchPos: {}, // touchPos: buttons that were moved (touch.js)
};
export const settings = JSON.parse(JSON.stringify(DEFAULTS));
function use(saved) { // merge saved values over the defaults
  for (const k of Object.keys(DEFAULTS)) {
    if (k === 'xh') settings.xh = cleanCrosshair(saved.xh);
    else if (k === 'keys') settings.keys = cleanKeys(saved.keys);
    else if (k === 'touchPos') { settings.touchPos = {}; for (const [id, p] of Object.entries(saved.touchPos || {})) if (p && [p.x, p.y, p.s].every(Number.isFinite)) settings.touchPos[id] = { x: p.x, y: p.y, s: p.s }; }
    else if (k in saved && typeof saved[k] === typeof DEFAULTS[k]) settings[k] = saved[k];
  }
}
try { use(JSON.parse(localStorage.getItem(KEY) || '{}')); } catch {}
export function useSettings(saved) { use(saved); store(); render(); changed(); } // from an account
const getPath = (o, path) => path.split('.').reduce((a, k) => a[k], o);
const setPath = (o, path, v) => { const ks = path.split('.'), last = ks.pop(); ks.reduce((a, k) => a[k], o)[last] = v; };

// ---------- what is on each tab ----------
const range = (label, key, min, max, step, digits = 0) => ({ label, key, type: 'range', min, max, step, digits });
const choice = (label, key, options, cls = '') => ({ label, key, type: 'choice', options, cls }); // options: [[value, text], ...]
const COLORS = ['#ffd21f', '#ff3b4e', '#2f6bff', '#ffffff', '#39ff88', '#22e5ff', '#ff5fd2'];
const xr = (label, key, step = 1, digits = 0) => range(label, 'xh.' + key, ...XH_LIMITS[key], step, digits);
const XH_ROWS = [ // the crosshair page, two columns (left, right, left, right ...). A length or size of 0 switches that part off
  xr('Line length', 'len'), xr('Centre dot', 'dot'), xr('Line thickness', 'thick'), xr('Ring size', 'ring', 0.5, 1), xr('Centre gap', 'gap'), xr('Ring thickness', 'ringT'),
  choice('Top line', 'xh.top', [[true, 'On'], [false, 'Off']]), xr('Outline', 'out', 0.5, 1), xr('Shape size', 'shapeS'), choice('Outline colour', 'xh.outColor', [['#000000', 'Black'], ['#ffffff', 'White']]),
  xr('Opacity', 'opacity'), { label: 'Colour', key: 'xh.color', type: 'color' }];
const TABS = {
  gameplay: [range('Mouse sensitivity', 'sens', 0.1, 6, 0.1, 1), range('Sensitivity while aiming', 'adsSens', 0.1, 6, 0.1, 1), range('Aim assist %', 'aimAssist', 0, 100, 1), range('Field of view', 'fov', 60, 110, 1),
    choice('Aim button', 'toggleAds', [[false, 'Hold'], [true, 'Press']]), choice('Invert up / down', 'invertY', [[false, 'Off'], [true, 'On']])],
  crosshair: XH_ROWS,
  video: [range('Volume', 'volume', 0, 100, 1), choice('Announcer voice', 'announcer', [[true, 'On'], [false, 'Off']]), choice('Shadows', 'shadows', [['auto', 'Auto'], ['on', 'On'], ['off', 'Off']]), choice('Gun sways while walking', 'bob', [[true, 'On'], [false, 'Off']]), choice('Damage numbers', 'dmgNumbers', [[true, 'On'], [false, 'Off']]),
    choice('Flash power', 'darkFlash', [[false, 'White'], [true, 'Dark']]), choice('FPS counter', 'showFps', [[true, 'On'], [false, 'Off']])],
  controls: [...ACTIONS.map(([id, label]) => ({ label, type: 'bind', id })), choice('Wheel changes gun', 'wheel', [[true, 'On'], [false, 'Off']]), { label: 'All keys', type: 'button', text: 'Reset', act: () => { setSetting('keys', { ...DEFAULT_KEYS }); render(); } }],
};

const TOUCH_TABS = { // these pages look different on phones and tablets (touch.js)
  gameplay: [range('Look sensitivity', 'touchSens', 0.2, 4, 0.1, 1), range('Aim assist %', 'touchAssist', 0, 100, 1), range('Field of view', 'fov', 60, 110, 1), choice('Invert up / down', 'invertY', [[false, 'Off'], [true, 'On']])],
  controls: [{ label: 'Button layout', type: 'button', text: 'Move buttons', act: () => editLayout() }, range('Size of all buttons %', 'touchSize', 70, 140, 5), range('How visible %', 'touchAlpha', 20, 100, 5)],
};
let editLayout = () => {}; export const onEditLayout = fn => { editLayout = fn; }; // touch.js needs the settings, so main.js connects the two
const rowsOf = name => (document.body.classList.contains('touch') && TOUCH_TABS[name]) || TABS[name];

let changed = () => {}, tab = 'gameplay';
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
export function setSetting(key, value) { setPath(settings, key, value); store(); changed(); }
function store() { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch {} }
export function click(e, fn) { e.tabIndex = 0; e.setAttribute('role', 'button'); e.onclick = fn; e.onkeydown = k => { if (k.code === 'Enter' || k.code === 'Space') { k.preventDefault(); fn(); } }; return e; }

// Presets, preview and share code of the crosshair page. Returns the function that redraws them after a change.
function crosshairTop(panel) {
  const top = el('div', 'xtop'), box = el('div', 'xprev'), big = el('canvas'), grid = el('div', 'xpre'), tiles = []; box.append(big); top.append(box, grid); panel.append(top);
  for (const [name, code] of XH_PRESETS) {
    const xh = fromCode(code), t = el('div', 'xt'), c = el('canvas'); drawCrosshair(c, xh, 60, 0.9); t.append(c, el('span', '', name)); t.setAttribute('aria-label', name);
    click(t, () => { setSetting('xh', { ...xh }); render(); }); tiles.push([t, toCode(xh)]); grid.append(t);
  }
  return () => { drawCrosshair(big, settings.xh, 200, 1.5); const now = toCode(settings.xh); for (const [t, code] of tiles) t.classList.toggle('on', code === now); };
}
function shareRow(panel) { // copy your crosshair as text, or paste one from a friend
  const row = el('div', 'row mini wide'), ctl = el('div', 'ctl'), inp = el('input'), copy = el('button', 'btn', 'Copy'), use = el('button', 'btn bl', 'Use code'); row.append(el('span', '', 'Share code'), ctl); ctl.append(inp, copy, use); panel.append(row);
  inp.id = 'xhCode'; inp.spellcheck = false; inp.setAttribute('aria-label', 'Crosshair code');
  const flash = (b, text) => { const old = b.dataset.t ??= b.textContent; b.textContent = text; setTimeout(() => { b.textContent = old; }, 1300); };
  copy.onclick = () => { inp.value = toCode(settings.xh); inp.select(); let ok = false; try { ok = document.execCommand('copy'); } catch {} flash(copy, ok ? 'Copied' : 'Ctrl+C'); }; // navigator.clipboard does not exist on http pages
  use.onclick = () => { const xh = fromCode(inp.value); if (!xh) return flash(use, 'Wrong code'); setSetting('xh', xh); render(); };
  inp.onkeydown = e => { if (e.code === 'Enter') use.onclick(); };
  return () => { inp.value = toCode(settings.xh); };
}
// Changing a key: click the field, then press the new key or mouse button. Esc = keep the old one.
let waiting = null;
function listen(id, field) {
  if (waiting) waiting.stop(); field.textContent = 'Press a key'; field.classList.add('wait');
  const done = code => { stop(); if (code) setSetting('keys', setKey(settings.keys, id, code)); render(); };
  const take = e => {
    e.preventDefault(); e.stopImmediatePropagation(); const code = e.type === 'mousedown' ? 'Mouse' + e.button : e.code; if (e.repeat) return; if (code === 'Escape') return done('');
    if (!usable(code)) { field.textContent = 'Used by the browser'; return; }
    if (code === 'Mouse0') addEventListener('click', c => { c.preventDefault(); c.stopImmediatePropagation(); }, { capture: true, once: true }); // this click must not press a button of the page
    done(code);
  };
  const stop = () => { waiting = null; removeEventListener('keydown', take, true); removeEventListener('mousedown', take, true); };
  addEventListener('keydown', take, true); addEventListener('mousedown', take, true); waiting = { stop };
}
function render() {
  if (waiting) waiting.stop();
  const main = document.getElementById('panel'), xhPage = tab === 'crosshair'; main.textContent = ''; main.classList.toggle('xh', xhPage);
  const two = xhPage || rowsOf(tab).some(it => it.type === 'bind'); // two columns of small rows
  let panel = main, redraw = () => {}, code = () => {};
  if (xhPage) redraw = crosshairTop(main); if (two) { panel = el('div', xhPage ? 'xcols' : 'xcols keys'); main.append(panel); }
  for (const it of rowsOf(tab)) {
    const row = el('div', 'row' + (two ? ' mini' : '')), ctl = el('div', 'ctl'); row.append(el('span', '', it.label), ctl); panel.append(row);
    if (it.type === 'range') {
      const trk = el('div', 'trk'), fill = el('u'), num = el('b', 'num'), inp = el('input'); trk.append(fill); ctl.append(trk, num, inp);
      Object.assign(inp, { type: 'range', min: it.min, max: it.max, step: it.step, value: getPath(settings, it.key) }); inp.setAttribute('aria-label', it.label);
      const show = () => { const v = Number(inp.value); fill.style.width = (v - it.min) / (it.max - it.min) * 100 + '%'; num.textContent = xhPage && !v && it.key !== 'xh.gap' ? 'Off' : v.toFixed(it.digits); };
      inp.oninput = () => { show(); setSetting(it.key, Number(inp.value)); redraw(); code(); }; show();
    } else if (it.type === 'choice') {
      const seg = el('div', 'seg ' + it.cls); ctl.append(seg);
      for (const [v, text] of it.options) { const b = el('i', getPath(settings, it.key) === v ? 'on' : '', text); click(b, () => { setSetting(it.key, v); render(); }); seg.append(b); }
    } else if (it.type === 'color') {
      ctl.classList.add('sw'); ctl.style.justifyContent = 'flex-end';
      for (const c of COLORS) { const b = el('i', settings.xh.color === c ? 'on' : ''); b.style.background = c; b.setAttribute('aria-label', c); click(b, () => { setSetting(it.key, c); render(); }); ctl.append(b); }
      const own = el('input'); own.type = 'color'; own.value = settings.xh.color; own.title = 'Any colour'; own.setAttribute('aria-label', 'Any colour'); ctl.append(own);
      own.oninput = () => { setSetting(it.key, own.value); redraw(); code(); }; own.onchange = render;
    } else { // a key, or a button that does something
      ctl.style.justifyContent = 'flex-end'; const b = el('button', it.type === 'bind' ? 'bind' : 'btn' + (two ? '' : ' y'), it.type === 'bind' ? keyName(settings.keys[it.id]) : it.text); if (it.type === 'bind') b.setAttribute('aria-label', it.label + ': ' + b.textContent); ctl.append(b);
      b.onclick = it.type === 'bind' ? () => listen(it.id, b) : it.act; b.onkeydown = e => { if (e.code === 'Space') e.preventDefault(); };
    }
  }
  if (xhPage) {
    const row = el('div', 'row mini wide'), ctl = el('div', 'ctl'), seg = el('div', 'seg'); row.append(el('span', '', 'Shape'), ctl); ctl.append(seg); main.append(row);
    for (const s of XH_SHAPES) { const b = el('i', settings.xh.shape === s ? 'on' : '', s); click(b, () => { setSetting('xh.shape', s); render(); }); seg.append(b); }
    code = shareRow(main); redraw(); code(); return;
  }
}
export function openTab(name) { tab = name; document.querySelectorAll('.tab').forEach(x => x.classList.toggle('on', x.dataset.tab === name)); render(); }
export function initSettingsUI(onChange) {
  changed = onChange;
  document.querySelectorAll('.tab').forEach(t => click(t, () => openTab(t.dataset.tab)));
  render(); onChange();
}
export const refreshSettingsUI = render;
