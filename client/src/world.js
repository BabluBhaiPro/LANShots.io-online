// Draws the arena (a map file such as client/assets/map.glb), sun and shadows, sky, and the scenery around the arena: a wall at the edge, hills, trees and clouds.
import * as THREE from 'three';
import { GameMap, MAP_FILE } from './map.js';
import { loadGLB } from './glb.js';

export const WALL = 2.6; // height (m) of the wall around the arena (only a picture: the edge itself is handled by player.js)
const SHADOW = 34;       // shadows are drawn this far (m) around the player

// The land around the arena. A map can bring its own colours, and snow: "extras" of the scene in its file (in Blender: custom properties of the scene)
const LAND = { ground: '6f9a45', hills: '5f8a3e', trees: '3f7a3a', haze: 'bfd8f2', sky: '3f86dd' };

export async function buildWorld(parent, file = MAP_FILE) {
  const url = './' + file.split('/').map(encodeURIComponent).join('/'), scene = new THREE.Group(); // everything goes into one group, so a map can be swapped
  const [model, buffer] = await Promise.all([loadGLB(url), fetch(url).then(r => r.arrayBuffer())]);
  const map = new GameMap(buffer); // the solid version of the same file, for movement and aiming
  const land = k => parseInt(/^#?[0-9a-f]{6}$/i.test(map.look[k]) ? map.look[k].slice(-6) : LAND[k], 16), HAZE = land('haze');
  parent.fog = new THREE.Fog(HAZE, 80, 260);
  scene.add(new THREE.HemisphereLight(0xeaf3ff, 0xb3a27a, 2.5));
  const sun = new THREE.DirectionalLight(0xfff0d0, 2.5), toSun = new THREE.Vector3(26, 44, 17).normalize(); scene.add(sun, sun.target);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04;
  Object.assign(sun.shadow.camera, { left: -SHADOW, right: SHADOW, top: SHADOW, bottom: -SHADOW, near: 1, far: 140 });
  model.scene.traverse(o => { if (o.isMesh) { o.matrixAutoUpdate = false; o.castShadow = o.receiveShadow = true; o.material.side = THREE.DoubleSide; } }); // both sides: otherwise a surface seen from behind is solid but invisible
  scene.add(model.scene);
  const w = map.max[0] - map.min[0], d = map.max[2] - map.min[2], cx = (map.max[0] + map.min[0]) / 2, cz = (map.max[2] + map.min[2]) / 2;
  let seed = 7; const rnd = (a = 0, b = 1) => { seed = (seed * 16807) % 2147483647; return a + (b - a) * (seed / 2147483647); }; // same scenery for everyone
  const lam = (color, flat = true) => new THREE.MeshLambertMaterial({ color, flatShading: flat });

  // sky: light at the horizon, deeper blue above
  const sg = new THREE.SphereGeometry(380, 24, 12), col = new Float32Array(sg.attributes.position.count * 3), lo = new THREE.Color(HAZE), hi = new THREE.Color(land('sky')), c = new THREE.Color();
  for (let i = 0; i < col.length / 3; i++) { c.lerpColors(lo, hi, Math.pow(Math.max(0, sg.attributes.position.getY(i) / 380), 0.6)); c.toArray(col, i * 3); }
  sg.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const sky = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })); sky.renderOrder = -10; scene.add(sky);

  // land around the arena
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), lam(land('ground'), false)); ground.rotation.x = -Math.PI / 2; ground.position.set(cx, -0.6, cz); scene.add(ground);
  const many = (geo, mat, n, place) => { const m = new THREE.InstancedMesh(geo, mat, n), o = new THREE.Object3D(); for (let i = 0; i < n; i++) { place(o, i); o.updateMatrix(); m.setMatrixAt(i, o.matrix); } m.instanceMatrix.needsUpdate = true; m.frustumCulled = false; scene.add(m); return m; };
  const around = (o, near, far) => { const a = rnd(0, 6.283), r = rnd(near, far); o.position.set(cx + Math.cos(a) * (w / 2 + r), -0.6, cz + Math.sin(a) * (d / 2 + r)); };
  many(new THREE.IcosahedronGeometry(1, 1), lam(land('hills')), 46, o => { around(o, 85, 170); const s = rnd(16, 42); o.scale.set(s, s * rnd(0.35, 0.75), s); o.rotation.y = rnd(0, 6); });
  const spots = []; for (let i = 0; i < 130; i++) { const o = { position: new THREE.Vector3() }; around(o, 14, 80); spots.push([o.position, rnd(0.8, 1.8)]); }
  many(new THREE.CylinderGeometry(0.22, 0.3, 2, 5), lam(0x6b4a2b), 130, (o, i) => { const [p, s] = spots[i]; o.position.set(p.x, -0.6 + s, p.z); o.scale.setScalar(s); });
  many(new THREE.ConeGeometry(1.7, 4.4, 6), lam(land('trees')), 130, (o, i) => { const [p, s] = spots[i]; o.position.set(p.x, -0.6 + 3.7 * s, p.z); o.scale.setScalar(s); o.rotation.set(0, i, 0); });
  const cloud = many(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, transparent: true, opacity: 0.85 }), 54, (o, i) => { if (i % 3 === 0) { const a = rnd(0, 6.283), r = rnd(150, 290); cloud0.set(Math.cos(a) * r, rnd(70, 125), Math.sin(a) * r); } o.position.set(cloud0.x + rnd(-13, 13), cloud0.y + rnd(-2, 2), cloud0.z + rnd(-13, 13)); const s = rnd(9, 17); o.scale.set(s, s * 0.4, s); }); cloud.renderOrder = -5;

  // wall at the edge of the arena, with the team's colour behind each start area (red = low z, blue = high z)
  const T = 0.5, y = WALL / 2 - 0.6, H = WALL + 0.6, add = (sx, sy, sz, px, py, pz, color) => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), lam(color, false)); m.position.set(px, py, pz); m.castShadow = m.receiveShadow = true; scene.add(m); };
  for (const s of [-1, 1]) {
    const px = cx + s * (w / 2 + T / 2), pz = cz + s * (d / 2 + T / 2), team = s < 0 ? 0xd8323f : 0x2f62e0;
    add(T, H, d + 2 * T, px, y + 0.3, cz, 0x5a6172); add(w, H, T, cx, y + 0.3, pz, 0x5a6172);
    add(w + 2 * T, 0.28, T + 0.12, cx, WALL + 0.02, pz, team);
    for (const e of [-1, 1]) add(T + 0.12, 0.28, d / 2 + T, px, WALL + 0.02, cz + e * (d / 4 + T / 2), e < 0 ? 0xd8323f : 0x2f62e0);
  }
  many(new THREE.BoxGeometry(0.22, WALL, 0.5), lam(0x474d5c, false), 2 * Math.floor(d / 5 - 1), (o, i) => { const s = i % 2 ? 1 : -1; o.position.set(cx + s * (w / 2 + 0.06), WALL / 2, map.min[2] + 5 * (1 + Math.floor(i / 2))); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); });

  if (map.look.snow) scene.add(snowfall(map));

  parent.add(scene);
  return { map,
    dispose() { parent.remove(scene); scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) for (const m of [o.material].flat()) { if (m.map) m.map.dispose(); if (m.uniforms) m.uniforms.roofs.value.dispose(); m.dispose(); } }); sun.shadow.dispose(); },
    setShadows(on) { sun.castShadow = on; },
    follow(p) { // the shadow picture moves along with the player, in whole pixels so that shadow edges do not flicker
      sky.position.set(p.x, 0, p.z); const s = SHADOW * 2 / 2048 * 8, x = Math.round(p.x / s) * s, z = Math.round(p.z / s) * s;
      sun.target.position.set(x, 0, z); sun.position.set(x, 0, z).addScaledVector(toSun, 70);
    } };
}
const cloud0 = new THREE.Vector3();

function snowfall(map) { // flakes in a box that moves along with the camera; the graphics card does the moving. roofs = height of the highest thing on every half metre, so that it does not snow inside a house
  const N = 700, w = Math.ceil((map.max[0] - map.min[0]) * 2), d = Math.ceil((map.max[2] - map.min[2]) * 2), H = map.max[1] + 1, top = new Float32Array(w * d);
  for (let i = 0; i < w * d; i++) top[i] = H - map.raycast({ x: map.min[0] + (i % w + 0.5) / 2, y: H, z: map.min[2] + (Math.floor(i / w) + 0.5) / 2 }, { x: 0, y: -1, z: 0 }, H + 5);
  const roofs = new THREE.DataTexture(top, w, d, THREE.RedFormat, THREE.FloatType); roofs.needsUpdate = true;
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3).map(() => Math.random()), 3));
  const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, px: { value: 1 }, roofs: { value: roofs }, low: { value: new THREE.Vector2(map.min[0], map.min[2]) }, size: { value: new THREE.Vector2(w / 2, d / 2) } },
    vertexShader: `uniform float t, px; uniform sampler2D roofs; uniform vec2 low, size;
      void main() { vec3 B = vec3(34., 15., 34.), p = position * B + vec3(sin(t * .7 + position.y * 40.) * .5, -t * (1.3 + position.x * .8), t * .5);
        p = mod(p - cameraPosition, B) - B * .5 + cameraPosition; vec2 q = (p.xz - low) / size; vec4 v = viewMatrix * vec4(p, 1.);
        gl_Position = q == clamp(q, 0., 1.) && p.y < texture2D(roofs, q).r ? vec4(2., 2., 2., 1.) : projectionMatrix * v; gl_PointSize = clamp(px * .045 / -v.z, 1., 14.); }`,
    fragmentShader: 'void main() { vec2 q = gl_PointCoord - .5; if (dot(q, q) > .25) discard; gl_FragColor = vec4(1., 1., 1., .85); }' });
  const snow = new THREE.Points(geo, mat), v = new THREE.Vector2(); snow.frustumCulled = false; snow.renderOrder = 5;
  snow.onBeforeRender = (r, s, cam) => { mat.uniforms.t.value = performance.now() / 1000 % 3600; mat.uniforms.px.value = r.getDrawingBufferSize(v).y / 2 / Math.tan((cam.fov || 75) * Math.PI / 360); };
  return snow;
}
