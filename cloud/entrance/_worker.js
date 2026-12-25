// Second way into the always-online version (optional, see README.md "Always online"). Some internet providers take a long detour to the first address.
// This is a tiny Cloudflare Pages project of its own. It only passes the connection of a player on to the Worker with the game.
// It needs two settings there: GAME = service binding to the Worker with the game, HOME_AT = the address of the game, https://... without a / at the end.
export default {
  fetch(req, env) {
    const { pathname } = new URL(req.url);
    if (/^\/play(\/[A-Z]{4})?$/.test(pathname) && req.headers.get('Upgrade') === 'websocket') return env.GAME.fetch(new Request(env.HOME_AT + pathname, req));
    return Response.redirect(env.HOME_AT + '/', 302); // somebody typed this address: on to the game
  },
};
