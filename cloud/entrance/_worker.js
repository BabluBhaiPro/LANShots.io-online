// Second way into the always-online version (optional, see README.md "Always online"). Some internet providers take a long detour to the first address.
// This is a tiny Cloudflare Pages project of its own. It only passes the connection of a player on to the Worker with the game.
// It needs two settings there: GAME = service binding to the Worker with the game, HOME_AT = the address of the game, https://... without a / at the end.
export default {
  fetch(req, env) {
    if (new URL(req.url).pathname === '/play' && req.headers.get('Upgrade') === 'websocket') return env.GAME.fetch(new Request(env.HOME_AT + '/play', req));
    return Response.redirect(env.HOME_AT + '/', 302); // somebody typed this address: on to the game
  },
};
