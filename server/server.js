// The server for the LAN (and for start-online.bat): hands out the files in client/ and connects the players. The rules are in game.js.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from './vendor/ws/wrapper.mjs';
import { createGame, ROOM_PATH } from './game.js';
import { listMaps, listSkins, listSounds, loadMap } from './assets.js';
import { startTunnel } from './online.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'client');
const PORT = process.env.PORT || 3000;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav' };

const packed = new Map(); // file -> { tag, data }: compressed copies (models become half as big), so that friends at home load faster
function pack(file, tag, data, done) {
  const p = packed.get(file); if (p && p.tag === tag) return done(p.data);
  zlib.gzip(data, { level: 6 }, (e, z) => { if (e) return done(null); packed.set(file, { tag, data: z }); done(z); });
}
const server = http.createServer((req, res) => {
  let url; try { url = decodeURIComponent(req.url.split('?')[0]); } catch { res.writeHead(400); return res.end(); }
  if (url === '/assets/sounds/list.json') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' }); return res.end(JSON.stringify(listSounds(root))); } // whatever is in the folder right now
  const file = path.normalize(path.join(root, url === '/' ? 'index.html' : url));
  if (!file.startsWith(root + path.sep)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('Not found'); }
    // the browser asks every time, but gets "304 not changed" instead of downloading the same model again
    const tag = `"${st.size}-${st.mtimeMs}"`;
    const head = { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', ETag: tag };
    if (req.headers['if-none-match'] === tag) { res.writeHead(304, head); return res.end(); }
    fs.readFile(file, (e, data) => { if (e) { res.writeHead(404); return res.end('Not found'); }
      const plain = () => { res.writeHead(200, head); res.end(data); };
      if (!/\.(glb|js|css|html|json)$/i.test(file) || !/\bgzip\b/.test(req.headers['accept-encoding'] || '')) return plain();
      pack(file, tag, data, z => { if (!z) return plain(); res.writeHead(200, { ...head, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' }); res.end(z); });
    });
  });
});

// Rooms: '' = the one for everybody, 'ABCD' = a private room. A private room begins with its first player and is forgotten a minute after the last one left.
const rooms = new Map(), loaded = new Map(), MAX_ROOMS = 20; let link = '';
const mapOf = file => { if (!loaded.has(file)) loaded.set(file, loadMap(root, file)); return loaded.get(file); }; // all rooms share the maps
function roomOf(code) {
  if (!rooms.has(code)) { if (rooms.size > MAX_ROOMS) for (const [c, r] of rooms) if (c && r.empty()) rooms.delete(c); if (rooms.size > MAX_ROOMS) return null; rooms.set(code, createGame({ maps: listMaps(root), skins: listSkins(root), loadMap: mapOf, link, room: code, env: process.env })); }
  return rooms.get(code);
}
const game = roomOf('');
const wss = new WebSocketServer({ server, maxPayload: 4096, perMessageDeflate: { threshold: 400, serverMaxWindowBits: 13, zlibDeflateOptions: { level: 4, memLevel: 7 } } }); // compressed (about a quarter of the size), but only for online players: the LAN is fast enough
wss.on('connection', (ws, req) => { ws.far = !!(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for']);
  const url = req.url.split('?')[0], code = (ROOM_PATH.exec(url) || [])[1] || '', room = roomOf(code); if (!code && url.startsWith('/play/')) return ws.close(); // a wrong code must never end in the room for everybody
  if (!room) { ws.send('{"t":"full"}'); return ws.close(); }
  room.connect(ws); if (code) ws.on('close', () => setTimeout(() => { if (rooms.get(code) === room && room.empty()) rooms.delete(code); }, 60000).unref());
}); // far = came through the online link
wss.on('error', () => {}); // reported by server.on('error') below
game.prepare(); // the walking map, before anybody joins
server.on('error', e => { console.log(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. The server is probably running in another window: close that one first.` : e.message); process.exit(1); });
server.listen(PORT, '0.0.0.0', () => {
  console.log('LANSHOTS.IO server running. Players join at:');
  for (const n of Object.values(os.networkInterfaces()).flat())
    if (n.family === 'IPv4' && !n.internal) console.log(`  http://${n.address}:${PORT}`);
  if (process.argv.includes('--online')) startTunnel(PORT, url => { link = url; for (const r of rooms.values()) r.setLink(url); });
});
