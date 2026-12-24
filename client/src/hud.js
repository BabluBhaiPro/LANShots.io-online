// HUD helpers: health segments, ammo, hit markers, damage direction, kill feed, spawn protection, slide energy.
import { CONFIG, POWERS } from './config.js';
import { icon } from './icons.js';
import { portrait } from './skins.js';

const $ = id => document.getElementById(id);
const set = (e, text) => { if (e.textContent !== String(text)) e.textContent = text; };
const segs = [...$('hpseg').children];

export function setHealth(hp, max = CONFIG.player.maxHp) { // ten blocks; the block that is filling up is striped
  const f = Math.max(0, Math.min(1, hp / max)), full = Math.floor(f * 10 + 1e-6), part = f * 10 - full > 1e-6;
  set($('hptext'), Math.ceil(hp));
  segs.forEach((s, i) => { const c = i < full ? 'on' : i === full && part ? 'rg' : ''; if (s.className !== c) s.className = c; });
  $('vigLow').style.opacity = hp > 0 && f < 0.35 ? String((0.35 - f) / 0.35 * 0.9 + 0.1) : '0';
}
export function setProtection(secLeft) { // secLeft <= 0 hides it
  const on = secLeft > 0;
  $('prot').style.display = on ? 'block' : 'none'; $('vigProt').style.opacity = on ? '1' : '0';
  if (on) set($('prot'), `Protected ${Math.ceil(secLeft)}`);
}
export function setAmmo(mag, res, magSize = 30) { // res -1 = infinite
  set($('ammoMag'), mag); set($('ammoRes'), ' / ' + (res < 0 ? '∞' : res));
  $('ammoMag').classList.toggle('low', mag <= Math.ceil(magSize * 0.25));
}
export function setGun(url, name, reloading) { const i = $('gunIcon'); if (i.src !== url) { i.src = url; i.alt = name; } $('ammo').classList.toggle('busy', reloading); }
// The two powers: icon, key and a cover that shrinks while you wait. boxes = the squares at the bottom (PC) or the touch buttons
export function setPowers(boxes, list, t) { // list: [{ k, ready (ms), key }]
  boxes.forEach((b, i) => {
    const p = list[i]; if (b._k !== (p ? p.k : '')) { b._k = p ? p.k : ''; b.innerHTML = p ? icon(p.k) + '<u></u><b></b><small></small>' : ''; b.style.display = p ? '' : 'none'; } if (!p) return;
    const left = Math.max(0, (p.ready - t) / 1000), [, cover, num, key] = b.children, h = left ? Math.round(left / POWERS[p.k].cd * 100) : 0; if (b._h !== h) { b._h = h; cover.style.height = h + '%'; b.classList.toggle('wait', h > 0); }
    set(num, left ? Math.ceil(left) : ''); set(key, p.key);
  });
}
export const spotted = ms => { const e = $('spot'); e.style.display = 'block'; clearTimeout(spotted.t); spotted.t = setTimeout(() => { e.style.display = 'none'; }, ms); };
export function blind(ms, dark) { const e = $('blind'); e.style.background = dark ? '#05070f' : '#fff'; e.getAnimations().forEach(a => a.cancel()); e.animate([{ opacity: 1 }, { opacity: 1, offset: 0.45 }, { opacity: 0 }], { duration: ms, easing: 'ease-in' }); }
export const unblind = () => $('blind').getAnimations().forEach(a => a.cancel());
export function setScore(red, blue, timeLeftMs = -1) { // timeLeftMs -1 = no time limit
  set($('s1'), red); set($('s2'), blue);
  const t = Math.ceil(timeLeftMs / 1000); set($('timer'), timeLeftMs < 0 ? '-' : Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'));
}
export function setKunai(box, n, key) { // how many kunai are left: a picture with a number (PC: at the bottom, phone: a button)
  const look = n + key; if (box._look === look) return; box._look = look; box.style.display = n < 0 ? 'none' : ''; box.innerHTML = icon('kunai') + '<i></i><small></small>'; box.children[1].textContent = n; box.children[2].textContent = key; box.classList.toggle('wait', !n); box.setAttribute('aria-label', 'Throw kunai, ' + n + ' left');
}
// Bomb: one small face per living player under the score. players = lines of the snapshot, null = not this mode. Who is out disappears at once.
export function setSquad(players) {
  const on = !!players; if (setSquad.on !== on) { setSquad.on = on; document.body.classList.toggle('squad', on); }
  [...$('squad').children].forEach((box, i) => {
    const want = on ? players.filter(p => p.alive && p.team === i + 1) : [], have = new Map([...box.children].filter(e => !e.classList.contains('out')).map(e => [e.dataset.id, e]));
    for (const p of want) { const id = p.id + ' ' + p.sk; if (have.has(id)) { have.delete(id); continue; } const e = portrait(p.sk, ''); e.dataset.id = id; e.title = ''; box.append(e); }
    for (const e of have.values()) { e.classList.add('out'); setTimeout(() => e.remove(), on ? 450 : 0); }
  });
}
export function setTask(text, part) { // what to do now; part = 0..1 for the bar, -1 without a bar
  const e = $('task'), on = !!text; if (e._on !== on) { e._on = on; e.classList.toggle('show', on); } if (!on) return;
  set(e.children[0], text); const bar = part >= 0; e.children[1].style.display = bar ? '' : 'none'; if (bar) e.children[1].firstChild.style.width = Math.round(part * 100) + '%';
}
export function setSlide(ready, cooldownFrac) { // cooldownFrac 0..1 = how much of the energy is back. A full bar is hidden
  $('slideBar').style.opacity = ready ? 0 : 1; $('slideFill').style.width = (ready ? 100 : Math.max(0, Math.round(cooldownFrac * 100))) + '%';
}
// Damage number at a point of the screen (x, y in window pixels). Fast hits on the same player add up in one number.
let num = null, numId = 0, numSum = 0, numT = 0;
export function damageNumber(id, dmg, head, x, y) {
  const now = performance.now(); if (!num || id !== numId || now - numT > 450) { numId = id; numSum = 0; num = document.createElement('div'); $('nums').append(num); const e = num; setTimeout(() => e.remove(), 2500); }
  numSum += dmg; numT = now; num.textContent = Math.round(numSum); num.className = ''; void num.offsetWidth; num.className = 'f dn' + (head ? ' hd' : ''); num.style.left = x + 'px'; num.style.top = y + 'px';
}
// A message must be switched off when its time is over: otherwise the browser plays the old animation again as soon as the HUD comes back (after dying or closing the settings).
const offT = {};
const offAfter = (id, ms) => { clearTimeout(offT[id]); offT[id] = setTimeout(() => $(id).setAttribute('class', $(id).getAttribute('class').replace(/\b(show|kill|head|norm)\b/g, '').trim()), ms); };
function popup(id, text, ms) { const e = $(id); set(e, text); e.classList.remove('show'); void e.offsetWidth; e.classList.add('show'); offAfter(id, ms); } // ms = length of the animation in game.css
export const medal = text => popup('medal', text, 2000);
export const eliminated = name => popup('elim', 'Eliminated ' + name, 1600);
export function hitmarker(head, kill) {
  const h = $('hit'); h.setAttribute('class', ''); void h.getBoundingClientRect(); // restart the CSS animation (SVG: use setAttribute, not className)
  h.setAttribute('class', kill ? 'kill' : head ? 'head' : 'norm'); offAfter('hit', 500);
}
export function damageIndicator(angle) { // angle: 0 = attacker straight ahead, clockwise positive
  const d = document.createElement('div'); d.className = 'dmg'; d.style.transform = `rotate(${angle}rad)`;
  $('dmgs').appendChild(d); setTimeout(() => d.remove(), 1300);
}
export function feedLine(killer, icon, head, victim, team) { // the edge has the colour of the killer's team (team 0 = solo modes)
  const d = document.createElement('div'), i = document.createElement('img'); i.src = icon; i.alt = '>'; d.append(killer, i);
  if (head) { const h = document.createElement('b'); h.className = 'hs'; h.title = 'Headshot'; d.append(h); }
  d.append(victim); d.style.borderColor = team === 2 ? 'var(--blue)' : team === 1 ? 'var(--red)' : 'var(--yel)';
  $('feed').appendChild(d); while ($('feed').children.length > 4) $('feed').firstChild.remove();
  setTimeout(() => d.remove(), 5000);
}
