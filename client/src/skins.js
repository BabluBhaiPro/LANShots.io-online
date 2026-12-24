// Pictures of the characters (lobby, tables, skin screen) and the 3D stage of the menus.
// A picture is client/assets/chars/<name>.png; a new character without one is drawn here from its model.
import * as THREE from 'three';
import { Rig } from './rig.js';
import { Gun, lieFlat, menuColor } from './guns.js';
import { Remotes } from './remote.js';

export const skinName = id => { const s = String(id).replace(/[_-]+/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1); };

class Stage { // a small extra 3D scene with one character, for the portraits
  constructor(w, h, canvas) {
    this.R = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true }); this.R.setSize(w, h, false);
    this.scene = new THREE.Scene(); this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8890b0, 2.4)); const d = new THREE.DirectionalLight(0xfff0d8, 2.2); d.position.set(1.5, 3, 4); this.scene.add(d);
    this.cam = new THREE.PerspectiveCamera(26, w / h, 0.1, 20); this.id = ''; this.rig = null; this.angle = 0.35; this.job = 0;
  }
  async set(id, clip = 'Idle') {
    const job = ++this.job, rig = await Rig.create(id, 0); if (job !== this.job) return; // another one was picked in the meantime
    if (this.rig) this.scene.remove(this.rig.model); this.rig = rig; this.id = id; this.scene.add(rig.model);
    const c = rig.clips[clip] || rig.clips.Idle_Gun; this.mixer = new THREE.AnimationMixer(rig.model); if (c) this.mixer.clipAction(c).play(); this.mixer.update(0.1);
  }
  draw(dt = 0) { if (!this.rig) return; this.mixer.update(dt); this.rig.model.rotation.y = this.angle; this.R.render(this.scene, this.cam); }
}

async function pictures(model) { // some characters have pictures on their skin (textures); wait until those are loaded, or the portrait is black
  const maps = []; model.traverse(o => { for (const m of [o.material].flat()) if (m && m.map) maps.push(m.map); });
  for (let i = 0; i < 60 && maps.some(m => !m.image); i++) await new Promise(r => setTimeout(r, 50));
}
let studio = null, queue = Promise.resolve(); const made = new Map();
export function drawPortrait(id) { // head and shoulders, one after the other. Returns a promise of a picture address
  if (!made.has(id)) made.set(id, queue = queue.catch(() => {}).then(async () => {
    studio ||= new Stage(128, 128); studio.angle = 0.3; studio.cam.position.set(0, 1.62, 2.1); studio.cam.lookAt(0, 1.52, 0); await studio.set(id); await pictures(studio.rig.model); studio.draw(); return studio.R.domElement.toDataURL('image/png');
  }));
  return made.get(id);
}
export function portrait(id, cls = 'face') {
  const i = document.createElement('img'); i.className = cls; i.alt = ''; i.title = skinName(id); i.draggable = false;
  i.onerror = () => { i.onerror = null; drawPortrait(id).then(u => { i.src = u; }).catch(() => {}); }; i.src = `./assets/chars/${encodeURIComponent(id)}.png`; return i;
}

// ---------- the 3D stage of the menus: my character with my gun (lobby, character page) or one gun (loadout page) ----------
// There is only one canvas; it moves into the page that is open. Drag it to turn what you see.
let stage = null;
class MenuStage {
  constructor() {
    const c = this.canvas = document.createElement('canvas'); this.R = new THREE.WebGLRenderer({ canvas: c, alpha: true, antialias: true });
    this.scene = new THREE.Scene(); this.scene.add(new THREE.HemisphereLight(0xffffff, 0x5868a8, 1.9));
    const light = (color, power, x, y, z) => { const l = new THREE.DirectionalLight(color, power); l.position.set(x, y, z); this.scene.add(l); };
    light(0xfff0d8, 2.4, -2, 3, -3); light(0x6f9bff, 2.2, 3, 2, 3); // sun from the front, blue edge light from behind
    this.cam = new THREE.PerspectiveCamera(24, 1, 0.1, 50); this.t = 0; this.turn = 0; this.w = this.h = 0;
    this.people = new Remotes(this.scene); this.gun = null; this.gunId = '';
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(0.62, 40), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false })); this.floor.rotation.x = -Math.PI / 2; this.scene.add(this.floor);
    let x = null; c.onpointerdown = e => { x = e.clientX; c.setPointerCapture(e.pointerId); }; c.onpointermove = e => { if (x !== null) { this.turn += (e.clientX - x) * 0.012; x = e.clientX; } }; c.onpointerup = c.onpointercancel = () => { x = null; };
  }
  size(host) {
    if (this.canvas.parentNode !== host) { host.append(this.canvas); this.turn = 0; }
    const b = host.getBoundingClientRect(), k = Math.min(devicePixelRatio || 1, 1.5), w = Math.round(b.width * k), h = Math.round(b.height * k); if (!w || !h) return false;
    if (w !== this.w || h !== this.h) { this.w = w; this.h = h; this.R.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
    return true;
  }
  person(skin, gun, team, dt) { // the same code that draws the other players in a match, so the hands are always right
    if (this.gun) this.gun.visible = false; this.floor.visible = true;
    this.people.apply([{ id: 1, name: '', team, x: 0, y: 0, z: 0, yaw: 0.5 + Math.sin(this.t * 0.7) * 0.06 + this.turn, pt: -0.4, alive: true, sk: skin, w: gun, sl: 0, ads: 0, g: 1 }], 0, team, this.t);
    this.people.update(dt, this.t); this.people.map.get(1).tag.visible = false;
    this.cam.position.set(0, 1.25, -5.3 * Math.max(1, 0.62 / this.cam.aspect)); this.cam.lookAt(0, 0.93, 0);
  }
  weapon(id) {
    this.people.apply([], 0, 0, this.t); this.floor.visible = false;
    if (this.gunId !== id) {
      if (this.gun) this.scene.remove(this.gun); const g = new Gun(id).group; g.rotation.x = lieFlat(id); const box = new THREE.Box3().setFromObject(g), mid = box.getCenter(new THREE.Vector3()); // (the hidden muzzle flash is a bit in front, that does not matter)
      g.position.sub(mid); this.gun = new THREE.Group(); this.gun.add(g); this.scene.add(this.gun); this.gunId = id; this.len = Math.max(lieFlat(id) ? 0.32 : 0.42, box.max.z - box.min.z); this.pop = 0; this.turn = 0;
      g.traverse(o => { if (o.isMesh && o.material.color && !o.material.map) { o.material = o.material.clone(); o.material.color.copy(menuColor(o.material.color)); } });
    }
    this.gun.visible = true; this.pop = Math.min(1, this.pop + 0.06); const k = 0.85 + 0.15 * (1 - (1 - this.pop) ** 3);
    this.gun.rotation.set(0, -Math.PI / 2 + Math.sin(this.t * 0.6) * 0.45 + this.turn, 0); this.gun.scale.setScalar(k);
    const d = this.len * 0.62 / Math.tan(12 * Math.PI / 180) / Math.min(this.cam.aspect, 2.4); this.cam.position.set(0, d * 0.16, -d); this.cam.lookAt(0, 0, 0);
  }
}
export function showStage(host, { skin, gun, team = 0 }, dt) { // called every frame while a page with a stage is open. Without a skin: only the gun
  stage ||= new MenuStage(); if (!stage.size(host)) return; stage.t += dt;
  if (skin) stage.person(skin, gun, team, dt); else stage.weapon(gun);
  stage.R.render(stage.scene, stage.cam);
}
