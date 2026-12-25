# LANSHOTS.IO
Browser FPS for a school LAN (works without internet) and, if you want, for friends at home. The host PC runs `start-server.bat`; everyone else opens `http://<host-ip>:3000` in a browser.

## Playing with friends at home (online)
1. Only on the host PC, once: download `cloudflared-windows-amd64.exe` from Cloudflare (https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/), rename it to `cloudflared.exe` and put it into this folder.
2. Start `start-online.bat` instead of `start-server.bat`.
3. After about 15 seconds the window shows a link like `https://some-words.trycloudflare.com`. Send it to your friends; in the lobby "Copy online link" copies it too.

LAN players keep using the normal address, everybody meets in the same room (or in the same private room). The link is new after every start and works as long as the window is open. Anyone who has the link can join, so send it only to friends. Some school networks block such connections; then host from home.

The link does not open ("site can't be reached")? The window must still be open, and it must be the link from this start, not an old one. If only one friend has the problem: try mobile data, or run `ipconfig /flushdns` and restart the browser.

## Always online, free, without a PC at home
The game can also run on Cloudflare (free plan). The address then stays the same and works day and night. This is a separate room; LAN games and `start-server.bat` are not affected.

1. Make a free account on https://dash.cloudflare.com (only you can do this).
   If Cloudflare says that its GitHub app must be uninstalled and installed again: open https://github.com/settings/installations, "Cloudflare Workers and Pages" > Configure > Uninstall, then continue with step 2 and allow this repository.
2. Workers & Pages > Create application > continue with GitHub > choose this repository.
3. The name must be `lanshots` (the same as in `wrangler.jsonc`). Leave the build command empty, the deploy command is `npx wrangler deploy`. Save and Deploy.
4. After a minute or two you get an address like `https://lanshots.<your-name>.workers.dev`. That is the game. Every push to GitHub updates it.

Good to know: the free plan is enough for about 25 hours of play per day, added up over all players. When it is used up, the online game stops until 00:00 UTC. Anyone with the address can join. Run `check-files.bat` before pushing new maps, characters or sounds: it also writes the lists (`cloud/lists.js`, `client/assets/sounds/list.json`) that the online version needs.

If the repository belongs to a GitHub organisation that you do not own: fork it to your own account and connect the fork. After each new version, open the fork on GitHub and click "Sync fork" > "Update branch"; Cloudflare then updates the game.

If the game feels slow online although the internet is fine: some providers send the `workers.dev` address on a long detour. The game already opens a few connections when you join and keeps the quickest one. A second address with another way in helps more:
1. Workers & Pages > Create > Pages > upload the folder `cloud/entrance` (again after an update that changes this folder). You get an address like `something.pages.dev`.
2. In the settings of that Pages project: a service binding `GAME` to the Worker of the game, and a variable `HOME_AT` with the address of the game (`https://...`, no `/` at the end). Then deploy it once more.
3. In the settings of the Worker of the game: a secret `PLAY_AT` with the name of the second address (`something.pages.dev`). Players still open the first address.

If the new address refuses a secure connection for hours: Workers & Pages > "Your subdomain" > Change, and choose another name. That made Cloudflare issue the certificate at once.

## LAN server without starting it by hand
Run `start-with-windows.bat` once on the PC that hosts: the server then starts by itself after every log-in. Run it again to switch that off. The PC must be on; a LAN game always needs one PC in the same network.

## Playing
- Join, choose your character (each one can be worn by one player) and your loadout at the bottom of the lobby, press "I'm ready". The match starts when everyone is ready.
- Loadout: a main gun, a sidearm and two powers (Dash, Heal, Smoke, Flash, Scan, Shield, Grenade). Changes count from your next life; B opens it during a match.
- Private room (start page): play only with your friends. Leave the code empty for a new room, or type the 4 letters of your friends. In the lobby, the blue button copies the link or the code to send. Works on the LAN and online, up to 10 players per room; everybody with the code can join.
- Account (start page, "Log in"): only in the always-online version. Name + password, no email. It keeps your character, loadout, settings, matches, wins and kills, so you find them again on every device. Playing without an account still works. Passwords are only stored as a salted hash, so nobody can look up a forgotten password: choose one that you remember, and do not use one from another website. You can delete your account at any time (code: `cloud/account.js`, `client/src/account.js`).
- "Change match" in the lobby: map, mode, powers on / off, time, kills, bots.
- Modes:
  - Teams: most kills. Solo: everyone against everyone. Guns: two kills give you the next gun.
  - Domination: stand in A, B and C to take them; every place you own brings points.
  - Flags: take their flag and bring it to your own. Your own flag must be at home to score.
  - Bomb: one team plants at A or B, the other stops it. One life per round, the teams take turns.
  - Tags: a kill only counts when your team picks up the tag. Pick up tags of friends to stop the enemy.
  - Melee: no guns. Choose Bat, Katana, Axe, Hammer, Crowbar or Bayonet in the loadout. Hits from behind do much more damage.
- Bots fill the teams to 1 / 3 / 5 players, so you can also play alone. People replace bots. Bots hide to reload and to heal, run from grenades and walk with you. How good they are: "Bot skill" in "Change match".
- Controls: WASD, Space jump / spawn, Shift slide (running) or crouch (standing still), left mouse shoot, right mouse aim, R reload, Q or mouse wheel = sidearm, E and F = powers, G throws a kunai (two per life, 50 damage each, not in Melee), B loadout, Tab scoreboard, Esc settings, 1-9 on the death screen = next gun, ` = FPS counter. All keys and mouse buttons can be changed: Settings > Controls.
- Phones and tablets: open the same address in the browser (the phone must be in the same network, or use the online link) and hold the phone sideways. Left thumb moves, right thumb looks around, buttons do the rest; dragging from Fire also turns the view. Settings > Controls > "Move buttons": drag every button where you want it, + and - change its size.
- Crosshair: Settings > Crosshair: 12 presets, every part adjustable, and a code to share it with friends.
- Leaving: Esc in a match, then "Leave match" (back to the lobby) or "Leave game" (back to the name screen).
- All gameplay numbers are in `client/src/config.js`.
- Slow PC? Settings > Video, sound > Shadows > Off. (Auto does this by itself.)

## Changing sounds
All sounds are files in `client/assets/sounds/` (where they come from: `README.txt` there). To use another one:
1. Copy the files into `client/assets/sounds/`, named after the sound they replace, `.ogg`, `.mp3` or `.wav` (`.wav` files are big: only for short sounds).
2. Delete the old files with that name and run `check-files.bat`. Hard-refresh the browser. A sound without any file gets a simple generated sound.

Several versions of one sound: `step_1.wav`, `step_2.wav`, ... A random one is played each time, never the same one twice in a row.

Names: shot (rifle), shot_smg, shot_shotgun, shot_sniper, shot_pistol, shot_ak, shot_burst, shot_heavy, shot_sawed, shot_dmr, shot_revolver (these six use the file of a similar gun if they have none), swing, thump (bat), flag, lost, beep (bomb), dash, heal, throw, kunai, stick (kunai hits a wall), smoke, flash, ring, boom, scan, seen, shield, ready, ui, whizz, impact, shell, switch, magout, magin, bolt, pump (shotgun), dry, ads, step, land, slide, pad, hit, headshot, kill, medal, assist, hurt, heart, death, fall, spawn, tick, minute, start, win, lose, levelup.

## Adding maps and characters
- Maps: copy `.glb` files into `client/assets/maps/` and restart the server. It then appears under "Change match" (the name is the file name). 1 unit = 1 m, floor at height 0, teams start at the two ends of the Z axis. Objects whose name starts with "jump pad" launch players. `client/assets/map.glb` stays the first map ("Arena").
- "Depot", "Dojo" (small, made for 1 vs 1 and 2 vs 2), "Ruins" and "Village" are built by `tools/make-maps.js` from a list of blocks. Change numbers there, run `node\node.exe tools\make-maps.js`, restart the server.
- A map can bring its own colours for the land around it, and snow: "extras" of the scene in the `.glb` file (Blender: custom properties of the scene) with `ground`, `hills`, `trees`, `haze`, `sky` (colours like `e8eef5`) and `snow` (1). You find examples at the end of each map in `tools/make-maps.js`.
- Characters: copy `.glb` files into `client/assets/chars/` and restart the server. They must use the same skeleton as the current ones. The lobby picture is drawn automatically (or add `<name>.png`, 128 x 128).
- Run `check-files.bat` first: it tells you in plain words which files cannot be used and why.
- Guns: `client/assets/guns/`, grip points and moving parts are set in `client/src/guns.js`.
- Melee models: Bayonet by Quaternius (https://poly.pizza/m/D81P2smzCy); Katana, Axe, Hammer and Crowbar by CreativeTrio ("Weapons Pack 002 - In Case of Zombies", poly.pizza), all CC0. Bat and Kunai are drawn in `client/src/guns.js`.

Hard-refresh the browser (Ctrl+Shift+R) after updating files.
`server/vendor/ws` is the bundled ws library (no npm install needed).
