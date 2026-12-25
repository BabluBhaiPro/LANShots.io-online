// Accounts of the always-online version: name + password, and what belongs to a player (character, loadout, settings, matches, wins, kills).
// Every account is a small storage of its own at Cloudflare (class Account). The password itself is never stored, only a salted, slow hash of it.
// The page keeps a random key instead of the password (client/src/account.js); of that key, too, only a hash is stored here.
const ROUNDS = 100000;                             // work per password check: makes guessing slow (100000 = the most that Cloudflare allows)
const WRONG = 8, PAUSE = 10 * 60000, DEVICES = 10; // wrong passwords in a row until an account pauses, for how long (ms), logged-in devices per account
const LIMITS = { try: [60, 10 * 60000], new: [30, 24 * 3600000] }; // per internet connection (a whole school can share one): log-ins in 10 minutes, new accounts in a day
const MAX_DATA = 6000;

const hex = b => [...new Uint8Array(b)].map(v => v.toString(16).padStart(2, '0')).join(''), random = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const same = (a, b) => { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return !d; }; // takes equally long whether the start is right or wrong
const hashKey = async k => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(k))));
async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: ROUNDS }, key, 256));
}
const nameOf = v => { const s = typeof v === 'string' ? v.normalize('NFKC').trim().replace(/\s+/g, ' ') : ''; return /^[\p{L}\p{M}\p{N} _.-]{3,16}$/u.test(s) ? s : ''; };
const passwordOk = v => typeof v === 'string' && v.length >= 8 && v.length <= 100;
const dataOk = v => v && typeof v === 'object' && !Array.isArray(v) && JSON.stringify(v).length <= MAX_DATA;
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const ask = async (env, id, m) => (await env.ACCOUNT.get(env.ACCOUNT.idFromName(id)).fetch(new Request('https://account/', { method: 'POST', body: JSON.stringify(m) }))).json();
const idOf = name => 'name ' + name.toLowerCase();

// The address /account. Answers: { e: 'why not' } or what was asked for
const FROM_PAGE = ['new', 'in', 'get', 'save', 'out', 'pass', 'delete'];
export async function account(req, env) {
  if (!env.ACCOUNT) return new Response('No accounts here', { status: 404 });
  if (req.method === 'GET') return json({ accounts: 1 });
  const from = req.headers.get('Origin'); if (req.method !== 'POST' || (from && from !== new URL(req.url).origin)) return json({ e: 'no' }, 403);
  let m; try { const text = await req.text(); if (text.length > MAX_DATA + 1000) return json({ e: 'no' }, 413); m = JSON.parse(text); } catch { return json({ e: 'no' }, 400); }
  if (!m || !FROM_PAGE.includes(m.do)) return json({ e: 'no' }, 400);
  const name = nameOf(m.name); if (!name) return json({ e: 'name' });
  if (m.do === 'new' || m.do === 'in' || m.do === 'pass' || m.do === 'delete') {
    if (!passwordOk(m.password) || (m.do === 'pass' && !passwordOk(m.fresh))) return json({ e: m.do === 'in' ? 'wrong' : 'password' });
    const ip = req.headers.get('CF-Connecting-IP') || 'unknown', net = ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip; // a home has many IPv6 addresses that begin the same
    for (const kind of m.do === 'new' ? ['try', 'new'] : ['try']) if (!(await ask(env, `limit ${kind} ${net}`, { do: 'limit', kind })).ok) return json({ e: 'wait' });
  }
  return json(await ask(env, idOf(name), { ...m, name }));
}
// A match is over, or somebody left it: called by the room, never by a page
export async function addMatch(env, acc, r) {
  const i = String(acc).indexOf(':'), name = nameOf(String(acc).slice(i + 1)); if (!env.ACCOUNT || i !== 64 || !name) return;
  await ask(env, idOf(name), { do: 'played', key: acc.slice(0, i), r });
}

export class Account { // one for every account, and for a while one for every internet connection that logs in
  constructor(state) { this.store = state.storage; }
  async fetch(req) { return json(await this.answer(await req.json())); }
  alarm() { return this.store.deleteAll(); } // only the counters of "limit" set an alarm
  // Cloudflare lets nothing else in while the storage is read or written, but it does while a hash is worked out. So: hashes first, then read and write in one go.
  async answer(m) {
    const store = this.store, out = (a, extra) => ({ name: a.name, data: a.data, stats: a.stats, ...extra });
    if (m.do === 'limit') {
      const [max, time] = LIMITS[m.kind], c = (await store.get('count')) || { n: 0 };
      if (!c.n) await store.setAlarm(Date.now() + time); if (c.n >= max) return { ok: 0 };
      c.n++; await store.put('count', c); return { ok: 1 };
    }
    if (m.do === 'new') {
      if (await store.get('a')) return { e: 'taken' };
      const salt = random(16), hash = await hashPassword(m.password, salt), key = random(32), k = await hashKey(key);
      if (await store.get('a')) return { e: 'taken' }; // somebody else was quicker
      const a = { name: m.name, salt, hash, keys: [k], wrong: 0, until: 0, data: dataOk(m.data) ? m.data : null, stats: { m: 0, w: 0, k: 0, d: 0 } }; await store.put('a', a);
      return out(a, { key });
    }
    if (m.do === 'in' || m.do === 'pass' || m.do === 'delete') {
      const mine = m.do === 'in' ? '' : await hashKey(m.key); let a = await store.get('a'); if (!a) return { e: m.do === 'in' ? 'wrong' : 'key' };
      if (mine && !a.keys.includes(mine)) return { e: 'key' };
      if (a.until > Date.now()) return { e: 'wait' };
      if (++a.wrong >= WRONG) { a.wrong = 0; a.until = Date.now() + PAUSE; } await store.put('a', a); // counted before the check: many guesses at once do not help
      const good = same(await hashPassword(m.password, a.salt), a.hash); if (!good) return { e: 'wrong' };
      const key = random(32), k = await hashKey(key), salt = random(16), hash = m.do === 'pass' ? await hashPassword(m.fresh, salt) : '';
      a = await store.get('a'); if (!a) return { e: 'wrong' };
      if (m.do === 'delete') { await store.deleteAll(); return { ok: 1 }; }
      a.wrong = a.until = 0; if (hash) Object.assign(a, { salt, hash, keys: [k] }); else a.keys = [...a.keys, k].slice(-DEVICES); // a new password logs all other devices out
      await store.put('a', a); return out(a, { key });
    }
    const k = await hashKey(m.key), a = await store.get('a'); if (!a || !a.keys.includes(k)) return { e: 'key' };
    if (m.do === 'get') return out(a);
    if (m.do === 'save') { if (!dataOk(m.data)) return { e: 'no' }; a.data = m.data; }
    else if (m.do === 'out') a.keys = a.keys.filter(x => x !== k);
    else if (m.do === 'played') for (const s of ['m', 'w', 'k', 'd']) a.stats[s] += Math.max(0, Math.min(500, Math.floor(m.r[s]) || 0));
    else return { e: 'no' };
    await store.put('a', a); return { ok: 1 };
  }
}
