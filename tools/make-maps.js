// Builds the maps "Depot" and "Ruins" from the lists of blocks below and writes them to client/assets/maps/.
// Change a number, then run:   node\node.exe tools\make-maps.js      and restart the server.   1 unit = 1 m, y = up, floor at y = 0.
// Teams start at the two ends of the z axis. Everything inside mirrored(...) is built twice: once as written and once turned by 180 degrees, so both teams get the same map.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../client/assets/maps');

class MapBuilder {
  constructor() { this.parts = new Map(); this.turn = false; }
  mirrored(build) { for (const t of [false, true]) { this.turn = t; build(t); } this.turn = false; }
  face(color, name, pts) { // a flat polygon, corners counter-clockwise seen from outside
    const key = name + '|' + color; if (!this.parts.has(key)) this.parts.set(key, { name, color, tris: [] }); const s = this.turn ? -1 : 1, q = pts.map(([x, y, z]) => [x * s, y, z * s]);
    for (let i = 1; i < q.length - 1; i++) this.parts.get(key).tris.push(q[0], q[i], q[i + 1]);
  }
  solid(color, bottom, top, name = 'map') { // bottom and top: the same number of corners, clockwise seen from above
    const n = bottom.length; this.face(color, name, [...top].reverse()); this.face(color, name, bottom);
    for (let i = 0; i < n; i++) { const k = (i + 1) % n; this.face(color, name, [bottom[k], bottom[i], top[i], top[k]]); }
  }
  // box: from corner (x0, y0, z0) to corner (x1, y1, z1)
  box(color, x0, y0, z0, x1, y1, z1, name) { const c = y => [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]]; this.solid(color, c(y0), c(y1), name); }
  // ramp: rises from y0 to y1 towards dir ('+x', '-x', '+z', '-z')
  ramp(color, x0, z0, x1, z1, y0, y1, dir) { const h = (x, z) => ({ '+x': x === x1, '-x': x === x0, '+z': z === z1, '-z': z === z0 })[dir] ? y1 : y0 + 0.02, c = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]; this.solid(color, c.map(([x, z]) => [x, y0, z]), c.map(([x, z]) => [x, h(x, z), z])); }
  round(color, x, z, r, y0, y1, n = 10) { const c = y => Array.from({ length: n }, (_, i) => [x + Math.cos(i / n * 6.2832) * r, y, z + Math.sin(i / n * 6.2832) * r]); this.solid(color, c(y0), c(y1)); }
  pad(x, z) { const n = 'jump pad'; this.box('e8edf5', x - 1.4, 0, z - 1.4, x + 1.4, 0.1, z + 1.4, n + (this.turn ? ' b' : ' a')); this.box('1f8fff', x - 1, 0.1, z - 1, x + 1, 0.16, z + 1); }
  save(file) {
    const nodes = [], meshes = [], accessors = [], bufferViews = [], materials = [], chunks = []; let off = 0; const lin = h => { const v = parseInt(h, 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    for (const { name, color, tris } of this.parts.values()) {
      const f = new Float32Array(tris.flat()), b = Buffer.from(f.buffer), idx = Buffer.from(new Uint32Array(tris.map((_, i) => i)).buffer), min = [0, 1, 2].map(c => Math.min(...tris.map(p => Math.fround(p[c])))), max = [0, 1, 2].map(c => Math.max(...tris.map(p => Math.fround(p[c]))));
      bufferViews.push({ buffer: 0, byteOffset: off, byteLength: b.length }, { buffer: 0, byteOffset: off + b.length, byteLength: idx.length }); off += b.length + idx.length; chunks.push(b, idx);
      accessors.push({ bufferView: bufferViews.length - 2, componentType: 5126, count: tris.length, type: 'VEC3', min, max }, { bufferView: bufferViews.length - 1, componentType: 5125, count: tris.length, type: 'SCALAR' });
      materials.push({ name: color, pbrMetallicRoughness: { baseColorFactor: [lin(color.slice(0, 2)), lin(color.slice(2, 4)), lin(color.slice(4, 6)), 1], metallicFactor: 0 } });
      meshes.push({ primitives: [{ attributes: { POSITION: accessors.length - 2 }, indices: accessors.length - 1, material: materials.length - 1 }] }); nodes.push({ name, mesh: meshes.length - 1 });
    }
    const bin = Buffer.concat(chunks), json = Buffer.from(JSON.stringify({ asset: { version: '2.0', generator: 'LANSHOTS make-maps' }, scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes, meshes, materials, accessors, bufferViews, buffers: [{ byteLength: bin.length }] }));
    const J = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 32)]), h = Buffer.alloc(20), h2 = Buffer.alloc(8);
    h.write('glTF', 0, 'latin1'); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + J.length + bin.length, 8); h.writeUInt32LE(J.length, 12); h.write('JSON', 16, 'latin1'); h2.writeUInt32LE(bin.length, 0); h2.write('BIN\0', 4, 'latin1');
    fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, file), Buffer.concat([h, J, h2, bin])); console.log(file, Math.round((28 + J.length + bin.length) / 1024) + ' KB');
  }
}

// ---------------- Depot: a warehouse with an upper floor in the middle, shipping containers around it ----------------
{
  const m = new MapBuilder(), WALL = 'c9ced8', TRIM = '39435c', FLOOR2 = '8d96a8', WOOD = 'b98a4e', YEL = 'e8b820';
  // ground: a dark road between two lighter yards
  m.box('4a5160', -7, -0.4, -36, 7, 0, 36); m.box('6a7282', -22, -0.4, -36, -7, 0, 36); m.box('6a7282', 7, -0.4, -36, 22, 0, 36);
  // a container: x, z = centre, long side along x or z, y = height it stands on
  const container = (color, x, z, along = 'z', y = 0, len = 6) => { const a = along === 'z' ? [1.25, len / 2] : [len / 2, 1.25], X = a[0], Z = a[1]; m.box(color, x - X, y, z - Z, x + X, y + 2.5, z + Z);
    for (const s of [-1, 1]) for (const e of [-1, 1]) m.box(TRIM, x + s * X - (s > 0 ? 0.12 : 0.06), y - 0.02, z + e * Z - (e > 0 ? 0.12 : 0.06), x + s * X + (s > 0 ? 0.06 : 0.12), y + 2.52, z + e * Z + (e > 0 ? 0.06 : 0.12)); }; // steel corner posts, 2 cm longer than the container at both ends: two colours in the same plane flicker
  const crate = (x, z, s = 1.2, y = 0) => { m.box(WOOD, x - s / 2, y, z - s / 2, x + s / 2, y + s, z + s / 2); };
  m.mirrored(turned => {
    // warehouse: 18 x 16 m. This is one half (z < 0) of it.
    m.box(WALL, -9, 0, -8, -2.5, 5.4, -7.6); m.box(WALL, 2.5, 0, -8, 9, 5.4, -7.6); m.box(WALL, -2.5, 3, -8, 2.5, 5.4, -7.6); // front with a big gate
    m.box(WALL, -9, 0, -7.6, -8.6, 5.4, -5); m.box(WALL, -9, 0, -2, -8.6, 5.4, 0); m.box(WALL, -9, 3.6, -5, -8.6, 5.4, -2); // side with an opening
    m.box(WALL, 8.6, 0, -7.6, 9, 2.8, 0); m.box(WALL, 8.6, 2.8, -7.6, 9, 5.4, -6); m.box(WALL, 8.6, 2.8, -3.6, 9, 5.4, 0); m.box(WALL, 8.6, 4.9, -6, 9, 5.4, -3.6); // side with a door to the catwalk
    m.box(TRIM, -9.4, 5.4, -8.4, 9.4, 5.7, 0); // roof
    m.box(YEL, -2.9, -0.02, -8.15, -2.46, 3.2, -7.45); m.box(YEL, 2.46, -0.02, -8.15, 2.9, 3.2, -7.45); m.box(YEL, -2.9, 3.2, -8.15, 2.9, 3.5, -7.45); // gate frame
    // upper floor along the closed side, with a ramp up to it
    m.box(FLOOR2, 4.6, 2.6, -7.6, 8.6, 2.8, 0); m.ramp(FLOOR2, -0.6, -7.4, 4.6, -5.4, 0, 2.8, '+x');
    m.box(TRIM, 4.6, 2.8, -4.4, 4.75, 3.7, 0); m.box(TRIM, 4.65, 0, -0.35, 4.95, 2.6, 0);
    m.box('2f3a55', -4.6, 0, -3.2, -3.4, 1.3, 0); crate(1.4, -2.2, 1.3); // machines in the middle
    // yard
    container('d8473f', -14, -14); container('2f6fd0', -14, -20.4, 'x'); container('3f9d5a', -14, -16.1, 'z', 2.5, 6.2); m.ramp(WOOD, -18.9, -12.9, -15.25, -11.2, 0, 2.5, '+x');
    container('e0902c', 13.5, -13.5, 'x'); container('2f6fd0', 17.4, -18.6); container('d8473f', 11, -21.2, 'x');
    m.box(TRIM, 9, 2.62, -6, 12.2, 2.8, -3.6); m.box(TRIM, 12.2, 2.5, -12.25, 13.8, 2.8, -3.6); // catwalk from the container to the upper floor
    m.box(TRIM, 13.4, 0, -4, 13.8, 2.5, -3.6);
    crate(-6.6, -11.5); crate(-6.6, -12.8); crate(-6.6, -12.1, 1, 1.2); crate(6.2, -10.8, 1.5); crate(18.5, -8, 1.4); crate(18.6, -9.6, 1.2); crate(-19.6, -4, 1.4); crate(-18, -4.3, 1.1);
    for (const x of [-3.6, 0, 3.6]) m.box(x ? 'd5d9e0' : YEL, x - 1.2, 0, -16.4 - (x ? 0 : 2.4), x + 1.2, 1.1, -15.9 - (x ? 0 : 2.4)); // road blocks
    m.pad(-13, -6.5);
    // start area
    container(turned ? '2f62e0' : 'd8323f', -5, -27.5, 'x'); container(turned ? '2f62e0' : 'd8323f', 8, -27.5, 'x', 0, 7); m.box(WALL, -17, 0, -28, -11.5, 2.4, -27.4); m.box(WALL, 14.5, 0, -28, 18, 2.4, -27.4);
    crate(1.4, -25.2, 1.3);
  });
  m.save('Depot.glb');
}

// ---------------- Ruins: a stepped temple in the middle, columns, arches and two covered passages ----------------
{
  const m = new MapBuilder(), SAND = 'd9b878', STONE = 'c7a66b', DARK = '9a7b4a', LIGHT = 'e8d3a0', GRASS = '7f9a4c', BLUE = '3fb3b8';
  m.box(SAND, -10, -0.4, -38, 10, 0, 38); m.box('cfae70', -24, -0.4, -38, -10, 0, 38); m.box('cfae70', 10, -0.4, -38, 24, 0, 38);
  // temple: two steps and a roof on columns
  m.box(STONE, -8, 0, -7, 8, 1.6, 7); m.box(LIGHT, -5, 1.6, -4, 5, 3.0, 4);
  for (const x of [-4.4, 4.4]) for (const z of [-3.4, 3.4]) m.round(LIGHT, x, z, 0.4, 3, 6);
  m.box(DARK, -5.4, 6, -4.4, 5.4, 6.4, 4.4); m.box(BLUE, -0.6, 3, -0.6, 0.6, 4.2, 0.6);
  m.mirrored(() => {
    m.ramp(DARK, -2, -11, 2, -7, 0, 1.6, '+z'); m.ramp(DARK, 5, -1.6, 8, 1.6, 1.6, 3, '-x'); m.ramp(DARK, 8, 3.4, 12, 6.4, 0, 1.6, '-x'); // stairs of the temple
    m.box(STONE, -8, 1.6, -7, -4, 2.6, -6.6); m.box(STONE, 4, 1.6, -7, 8, 2.6, -6.6);
    // covered passage along the side: walls with openings and a walkable roof
    m.box(STONE, -21, 0, -16, -20.4, 3, 0); m.box(STONE, -16.6, 0, -16, -16, 3, -10.5); m.box(STONE, -16.6, 0, -7.5, -16, 3, -2.5); m.box(DARK, -21.4, 3, -16.4, -15.6, 3.3, 0);
    m.ramp(DARK, -21, -22.9, -16, -16.4, 0, 3.3, '+z');
    // the same side: broken wall and columns
    m.box(LIGHT, 12, 0, -12.4, 16.5, 2.8, -11.8); m.box(LIGHT, 16.5, 0, -12.4, 19, 1.2, -11.8); m.box(LIGHT, 11.4, 0, -16.5, 12, 2.2, -11.8);
    for (const [x, z, h] of [[-8, -13, 4], [-4, -14.5, 1.4], [4, -14.5, 4], [8, -13, 2.4], [15, -5.5, 3.2], [15, -8.5, 1]]) { m.round(LIGHT, x, z, 0.55, 0.25, h); m.box(DARK, x - 0.8, 0, z - 0.8, x + 0.8, 0.25, z + 0.8); }
    // arch in front of the start area
    m.box(STONE, -4.2, 0, -21.6, -2.6, 4, -20); m.box(STONE, 2.6, 0, -21.6, 4.2, 4, -20); m.box(DARK, -4.6, 4, -21.9, 4.6, 4.7, -19.7);
    m.box(STONE, -12, 0, -21.2, -4.2, 2.3, -20.4); m.box(STONE, 4.2, 0, -21.2, 9, 2.3, -20.4); m.box(STONE, 13, 0, -22, 17, 1.2, -20.8);
    m.box(GRASS, -9.5, 0, -28.5, -6.5, 0.9, -25.5); m.box(GRASS, 6.5, 0, -29.5, 10.5, 0.9, -26.5); m.round(DARK, -8, -27, 0.3, 0.9, 3); m.round('5f8a3e', -8, -27, 1.5, 3, 4.6, 7); m.round(DARK, 8.5, -28, 0.3, 0.9, 3.2); m.round('5f8a3e', 8.5, -28, 1.6, 3.2, 5, 7);
    m.box(LIGHT, 17, 0, -28, 20, 2, -25.5); m.box(LIGHT, -18.5, 0, -29, -15, 1.8, -27.5); m.box(LIGHT, -1.2, 0, -26.5, 1.2, 1.2, -25.6);
    m.pad(19.5, -17);
  });
  m.save('Ruins.glb');
}
