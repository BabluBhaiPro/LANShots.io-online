// WebSocket link to the host. On the LAN the page is http and the link ws://; through the online address both are encrypted (https, wss://).
// Online, every connection takes its own way through the internet: the same address can answer in 70 ms or, after a long detour, in 350 ms.
// So a few connections are opened, each one is timed, the quickest is kept for playing and the others are closed.
const HERE = 3, SECOND = 2, PINGS = 5; // connections to this address, connections to the second address, how often each one is timed
const GOOD = 90, LOOK = 1500;          // ms: as quick as this = stop looking at once, longest time to look after the first one is open
const online = location.protocol === 'https:', here = `${online ? 'wss' : 'ws'}://${location.host}/play`;
const newCode = () => [...crypto.getRandomValues(new Uint32Array(4))].map(n => 'BCDFGHJKMNPRSTVWXZ'[n % 18]).join(''); // no vowels: no words by accident
// The online version can have a second address for the same room (cloud/entrance). Answer: its name, or nothing.
const second = online ? fetch('./entrance').then(r => r.ok ? r.text() : '').then(h => /^[\w.-]+$/.test(h) ? `wss://${h}/play` : '').catch(() => '') : null;

// room: '' = the room for everybody, 'ABCD' = the private room with this code, 'new' = a private room of my own. Then every connection
// asks for another code: Cloudflare puts each room on some computer, and the quickest one is kept. The others stay empty and disappear.
export function connect(name, skin, onMsg, room = '', acc) { // acc = key of my account
  const fresh = room === 'new', path = () => room ? '/' + (fresh ? newCode() : room) : '';
  let ws = null, on = true, timer = 0, full = false; const tries = []; // ws = the connection we play on, on = false: we left, ignore everything that still arrives
  const say = (to, o) => { if (to && to.readyState === 1) to.send(JSON.stringify(o)); };
  const mean = q => q.ms.reduce((a, b) => a + b, 0) / q.ms.length; // the mean and not the middle: a connection with hiccups is worse than its usual speed
  const stop = () => { on = false; clearTimeout(timer); for (const q of tries) q.ws.close(); };
  const take = q => { // play on this one
    if (ws || !on) return; ws = q.ws; clearTimeout(timer); for (const o of tries) if (o !== q) o.ws.close();
    say(ws, { t: 'join', name, skin, acc }); for (const m of q.kept) onMsg(m);
  };
  const choose = () => { const l = tries.filter(q => q.ms.length > 1).sort((a, b) => mean(a) - mean(b)); if (l.length) take(l[0]); else timer = setTimeout(choose, 500); };
  const open = (url, only) => {
    const q = { ws: new WebSocket(url + path()), ms: [], kept: [] }, ping = () => say(q.ws, { t: 'ping', c: performance.now() }); tries.push(q);
    q.ws.onopen = () => { if (only) return fresh || take(q); timer ||= setTimeout(choose, LOOK); ping(); };
    q.ws.onmessage = e => {
      if (e.data === '{"t":"hb"}') return q.ws.readyState === 1 && q.ws.send(e.data); // "are you still there?" from the online version (cloud/worker.js)
      if (!on || (ws && ws !== q.ws)) return;
      const m = JSON.parse(e.data); if (ws) return onMsg(m);
      if (m.t === 'welcome' && fresh && m.n) q.ws.close(); // somebody already uses this code
      else if (m.t === 'full') full = true;
      else if (m.t === 'welcome' || m.t === 'link') { q.kept.push(m); if (only) take(q); } // needed later, if this one is chosen
      else if (m.t === 'pong') { q.ms.push(performance.now() - m.c); if (q.ms.length < PINGS) ping(); else if (mean(q) < GOOD) take(q); else if (tries.every(o => o.ms.length >= PINGS)) choose(); }
    };
    q.ws.onclose = () => {
      tries.splice(tries.indexOf(q), 1); if (!on || (ws ? ws !== q.ws : tries.length)) return; // one of several
      stop(); onMsg({ t: full && !ws ? 'full' : 'closed' });
    };
  };
  if (!online) open(here, true);
  else { for (let i = 0; i < HERE; i++) open(here); second.then(url => { if (url && on && !ws) for (let i = 0; i < SECOND; i++) open(url); }); }
  return { close: stop, send: o => say(ws, o) };
}
