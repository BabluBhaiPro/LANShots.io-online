// ALL gameplay numbers live here. Shared by the server (rules) and the client (HUD, animations, sounds).
// No three.js imports, so Node can load it too.
export const CONFIG = {
  player: {
    maxHp: 100,
    regenDelay: 4,          // seconds without taking damage before regen starts
    regenPerSec: 4,         // slow regen
    killHeal: 25,           // health given back for every kill (never above maxHp)
    spawnProtect: 3,        // seconds of invulnerability after spawning
    endProtectOnFire: true, // firing a shot ends spawn protection early
    respawnMs: 3000,        // wait after dying; then the player presses Space to spawn
    eye: 1.55, height: 1.7, radius: 0.35, personal: 0.8, // personal = how close (m) two players can stand, middle to middle
    headR: 0.25, headY: 1.55,               // head sphere (standing)
    bodyR: 0.35, bodyY0: 0.35, bodyY1: 1.3, // body capsule (vertical segment + radius), standing
    walkSpeed: 6,           // m/s
    jumpSpeed: 8, padSpeed: 15.5, gravity: 25, // padSpeed = upward speed from a jump pad
    stepUp: 0.4,            // highest ledge (m) you can walk onto without jumping
    slide: {                // Shift while running
      speed: 10,            // m/s at the start of a slide, fades out over `time`
      endSpeed: 2.5,        // m/s at the very end
      time: 0.9,            // seconds a slide lasts
      cooldown: 1.2,        // seconds after a slide ends before the next one
      eye: 1.0, height: 1.1, // camera height and collision height while sliding
      headY: 0.95, bodyY1: 0.7, // hitbox while sliding (what the SERVER uses; head is lower, so you are a smaller target)
      minSpeed: 3,          // you must be moving at least this fast to start a slide
    },
    crouch: { eye: 1.05, height: 1.2, headY: 1.05, bodyY1: 0.8, speed: 2.8 }, // Shift while standing still (hold)
  },
  range: 150,              // max ray length (m)
  originMaxOffset: 2.0,    // how far (m) the client's reported eye may be from the server's last known position
  spread: { recoverTime: 0.3, heatMax: 1.5 }, // heat (extra degrees) from sustained fire, decays to 0 in recoverTime
  // Aim assist (settings slider 0-100 %, default 20 %). Numbers are for 100 %.
  aimAssist: { angle: 7, range: 60, slow: 0.6, pull: 4 }, // cone (degrees), max distance (m), how much the mouse slows on a target, how hard it follows
  lag: { viewDelay: 0.1, maxRewind: 0.45 }, // enemies are drawn 0.1 s in the past (smooth); the server rewinds them by the same time when you shoot (at most maxRewind)
  spectate: { after: 0.9, stay: 1.4, back: 3.1, side: 0.5, up: 1.6 }, // watching others while dead: seconds until it starts and after their death; camera metres behind, to the right and above their feet
  assistDmg: 30,           // damage you must have done to a player who is then killed by somebody else to get an assist
  multiKillSec: 4,         // kills within this time count as double / triple kill
  switchTime: 0.35,        // seconds before you can shoot after changing gun
  // Game modes: tdm = team deathmatch, ffa = everyone against everyone, gun = gun game (like ffa; every 2 kills you get the next gun),
  // dom = domination, ctf = capture the flag, bomb = plant or stop the bomb (one life per round), kc = kill confirmed, melee = teams without guns
  modes: { tdm: 'Teams', ffa: 'Solo', gun: 'Guns', dom: 'Domination', ctf: 'Flags', bomb: 'Bomb', kc: 'Tags', melee: 'Melee' },
  modeText: { tdm: 'Team against team. Every kill is a point', ffa: 'Everyone for themselves. Every kill is a point', gun: 'Every two kills you get the next gun', dom: 'Stand in A, B and C to take them. They bring points', ctf: 'Take their flag and bring it to your own', bomb: 'One life per round. Plant the bomb or stop it', kc: 'A kill only counts when you pick up the tag', melee: 'Team against team, no guns. Choose your weapon in the loadout' },
  // Limits that can be picked in the lobby: [choices, normal, what is counted]. A mode that is not here uses match.scoreLimits (kills).
  limits: { dom: [[50, 100, 150], 100, 'Points'], ctf: [[1, 3, 5], 3, 'Flags'], bomb: [[2, 3, 5], 3, 'Rounds'], kc: [[10, 20, 30], 20, 'Tags'] },
  goals: { // radius / reach in metres, everything else in seconds
    dom: { radius: 3.5, time: 5, every: 3 },                                             // time to take a place alone / each place brings 1 point every ... seconds
    ctf: { radius: 1.7, back: 20 },                                                      // a flag on the floor goes home by itself after this time
    kc: { radius: 1.5, life: 30 },
    bomb: { radius: 3.5, reach: 2.2, round: 90, plant: 4, fuse: 35, defuse: 6, pause: 5 }, // plant and defuse = how long somebody has to stay there
  },
  gunGame: { order: ['smg', 'ak', 'shotgun', 'burst', 'sniper', 'revolver', 'pistol'], killsEach: 2 },
  // Powers: everybody picks two (keys E and F, can be changed in the settings). cd = seconds until it can be used again (keeps counting while you are dead).
  // throw = how hard it is thrown (m/s) and after how many seconds it goes off
  powers: {
    pick: 2, default: ['dash', 'smoke'],
    list: {
      dash: { name: 'Dash', desc: 'Quick burst the way you move', cd: 8, speed: 23, time: 0.18 },
      heal: { name: 'Heal', desc: 'You and friends nearby get 50 health', cd: 22, hp: 50, time: 2, radius: 6 },
      smoke: { name: 'Smoke', desc: 'A cloud nobody can see through', cd: 18, radius: 3.5, life: 11, throw: { speed: 17, fuse: 0.9 } },
      flash: { name: 'Flash', desc: 'Blinds enemies who look at it', cd: 22, blind: 2.2, radius: 28, throw: { speed: 20, fuse: 0.65 } },
      scan: { name: 'Scan', desc: 'Shows enemies through walls', cd: 24, radius: 32, time: 3 },
      shield: { name: 'Shield', desc: 'A wall that stops bullets', cd: 24, width: 4.2, height: 2.3, dist: 2.2, life: 8, hp: 300 },
      boom: { name: 'Grenade', desc: 'Big damage around it', cd: 22, dmg: 80, min: 20, radius: 5.5, throw: { speed: 17, fuse: 1.3 } },
    },
  },
  // Throwing knives, everybody has them in every mode except Melee (key G). count = per life, wait = seconds between two throws, speed (m/s) and drop (m/s²) = the flight,
  // life = seconds until it disappears in the air, stay = seconds it sticks in a wall
  kunai: { name: 'Kunai', count: 2, dmg: 50, wait: 0.45, speed: 34, drop: 7, life: 2.5, stay: 6 },
  // Bots: the lobby option fills every team up to this many players. react = seconds before they shoot, error = aim error (degrees),
  // turn = degrees per second, burst = seconds they hold the trigger
  bots: { fill: [0, 1, 3, 5], default: 0, defaultSkill: 'normal', names: ['Bolt', 'Pixel', 'Turbo', 'Echo', 'Nova', 'Rusty', 'Zigzag', 'Comet', 'Bingo', 'Tango'],
    skills: { // rest = how much longer the pauses between bursts are, view = how far they see (m), smart = how often they throw things and go looking for you (0 to 1),
      // cover = how often they hide to reload, to heal, from grenades and between two bursts, team = how often they walk with a friend and help (0 to 1)
      easy: { name: 'Easy', react: 1.8, error: 10.5, turn: 90, burst: 0.25, rest: 3.7, view: 30, smart: 0.15, cover: 0.35, team: 0.6 },
      normal: { name: 'Mid', react: 1.4, error: 8.5, turn: 120, burst: 0.3, rest: 2.9, view: 36, smart: 0.3, cover: 0.6, team: 0.75 },
      hard: { name: 'Hard', react: 0.65, error: 3.7, turn: 240, burst: 0.5, rest: 1.4, view: 60, smart: 1, cover: 0.6, team: 0.85 } } },
  // Match options (the lobby lets players pick one of each; 0 minutes = no time limit)
  match: { timeMinutes: [0, 3, 5, 10], defaultTime: 5, scoreLimits: [10, 20, 30], defaultScore: 20 },
  // Guns: each player picks ONE before the match and can only use that gun until they die (then keep it or change it).
  // Change any number here: damage, rpm, spread (degrees), range falloff (m), pellets (shotgun fires several rays per shot).
  // ads.speedMult = walking speed while aiming (0.5 = half as fast).
  // reserve: Infinity = never run out of spare ammo (you still have to reload).
  // recoil (degrees): up / side = kick per shot, max = the aim never climbs higher than this, recover = how fast it comes back down.
  defaultWeapon: 'rifle',
  weapons: {
    rifle: {
      id: 'rifle', name: 'Rifle', desc: 'Balanced', rpm: 600, dmg: 22, headMult: 2.0, pellets: 1,
      mag: 30, reserve: Infinity, reload: 2.2,
      spread: { stand: 0.5, move: 1.5, air: 3.0, slide: 2.0, crouch: 0.35 }, heatPerShot: 0.12,
      falloff: { start: 30, end: 70, min: 0.7 },
      recoil: { up: 0.5, side: 0.18, max: 3.5, recover: 7 },
      ads: { time: 0.16, fovMult: 0.65, spreadMult: 0.35, speedMult: 0.5, recoilMult: 0.7 },
    },
    smg: {
      id: 'smg', name: 'SMG', desc: 'Fast, close', rpm: 900, dmg: 14, headMult: 1.8, pellets: 1,
      mag: 40, reserve: Infinity, reload: 2.3,
      spread: { stand: 0.8, move: 1.8, air: 3.5, slide: 1.8, crouch: 0.6 }, heatPerShot: 0.1,
      falloff: { start: 15, end: 45, min: 0.5 },
      recoil: { up: 0.1, side: 0.05, max: 0.7, recover: 9 },
      ads: { time: 0.12, fovMult: 0.8, spreadMult: 0.5, speedMult: 0.68, recoilMult: 0.7 },
    },
    ak: { // hits harder than the rifle, but kicks a lot more
      id: 'ak', name: 'AK', desc: 'Hits hard, kicks', rpm: 480, dmg: 27, headMult: 2.0, pellets: 1,
      mag: 30, reserve: Infinity, reload: 2.4,
      spread: { stand: 0.65, move: 2.0, air: 3.5, slide: 2.4, crouch: 0.45 }, heatPerShot: 0.16,
      falloff: { start: 30, end: 70, min: 0.7 },
      recoil: { up: 0.85, side: 0.32, max: 5, recover: 6.5 },
      ads: { time: 0.18, fovMult: 0.7, spreadMult: 0.35, speedMult: 0.48, recoilMult: 0.7 },
    },
    burst: { // three shots per press; burstPause = seconds between two bursts
      id: 'burst', name: 'Burst', desc: 'Three at once', rpm: 900, burst: 3, burstPause: 0.3, dmg: 29, headMult: 1.9, pellets: 1,
      mag: 30, reserve: Infinity, reload: 2.3,
      spread: { stand: 0.45, move: 1.4, air: 3.0, slide: 1.9, crouch: 0.3 }, heatPerShot: 0.1,
      falloff: { start: 35, end: 80, min: 0.7 },
      recoil: { up: 0.55, side: 0.15, max: 3.5, recover: 8 },
      ads: { time: 0.17, fovMult: 0.6, spreadMult: 0.3, speedMult: 0.5, recoilMult: 0.7 },
    },
    heavy: {
      id: 'heavy', name: 'UMP', desc: 'Slow, strong SMG', rpm: 540, dmg: 23, headMult: 1.8, pellets: 1,
      mag: 25, reserve: Infinity, reload: 2.4,
      spread: { stand: 0.7, move: 1.5, air: 3.2, slide: 1.6, crouch: 0.5 }, heatPerShot: 0.1,
      falloff: { start: 18, end: 50, min: 0.55 },
      recoil: { up: 0.3, side: 0.1, max: 1.8, recover: 8 },
      ads: { time: 0.13, fovMult: 0.78, spreadMult: 0.45, speedMult: 0.62, recoilMult: 0.7 },
    },
    sawed: { // two shots, deadly when you stand next to somebody
      id: 'sawed', name: 'Sawed-off', desc: 'Two huge shots', rpm: 200, dmg: 12, headMult: 1.3, pellets: 10, semi: true,
      mag: 2, reserve: Infinity, reload: 1.9,
      spread: { stand: 6.0, move: 6.5, air: 7.5, slide: 6.0, crouch: 5.5 }, heatPerShot: 0,
      falloff: { start: 2, end: 12, min: 0.05 },
      recoil: { up: 5.5, side: 1.2, max: 10, recover: 6 },
      ads: { time: 0.14, fovMult: 0.88, spreadMult: 0.75, speedMult: 0.6, recoilMult: 0.85 },
    },
    dmr: { // one shot per click, with a scope: two body shots or one headshot; long pause between shots
      id: 'dmr', name: 'Marksman', desc: 'Scope, one per click', rpm: 100, dmg: 52, headMult: 2.1, pellets: 1, semi: true, scope: true,
      mag: 12, reserve: Infinity, reload: 2.4,
      spread: { stand: 2.6, move: 4.5, air: 7.0, slide: 4.5, crouch: 1.8 }, heatPerShot: 0.3,
      falloff: { start: 200, end: 300, min: 1 },
      recoil: { up: 2.6, side: 0.5, max: 6, recover: 6 },
      ads: { time: 0.2, fovMult: 0.42, spreadMult: 0.03, speedMult: 0.38, recoilMult: 0.75 },
    },
    shotgun: {
      id: 'shotgun', name: 'Shotgun', desc: 'Heavy hits', rpm: 80, dmg: 13, headMult: 1.5, pellets: 8,
      mag: 6, reserve: Infinity, reload: 2.6,
      spread: { stand: 4.0, move: 5.0, air: 6.0, slide: 4.5, crouch: 3.6 }, heatPerShot: 0,
      falloff: { start: 3, end: 22, min: 0.1 },
      recoil: { up: 4.5, side: 0.8, max: 8, recover: 6 },
      ads: { time: 0.18, fovMult: 0.85, spreadMult: 0.6, speedMult: 0.5, recoilMult: 0.8 },
    },
    sniper: { // body = 90 damage (a full-health player is left on 10 HP), head = always a kill
      id: 'sniper', name: 'Sniper', desc: 'One shot', rpm: 32, dmg: 90, headMult: 3, pellets: 1, scope: true,
      mag: 5, reserve: Infinity, reload: 2.8,
      spread: { stand: 4.0, move: 6.0, air: 9.0, slide: 6.0, crouch: 3.0 }, heatPerShot: 0,
      falloff: { start: 200, end: 300, min: 1 },
      recoil: { up: 7, side: 1.0, max: 9, recover: 4.5 },
      ads: { time: 0.25, fovMult: 0.28, spreadMult: 0.02, speedMult: 0.28, recoilMult: 0.8 },
    },
    pistol: { // everybody carries it as the second gun (Q). semi = one shot per click
      id: 'pistol', name: 'Pistol', desc: 'Backup', rpm: 380, dmg: 22, headMult: 2, pellets: 1, semi: true, secondary: true,
      mag: 12, reserve: Infinity, reload: 1.4,
      spread: { stand: 0.6, move: 1.3, air: 2.6, slide: 1.4, crouch: 0.4 }, heatPerShot: 0.25,
      falloff: { start: 20, end: 45, min: 0.6 },
      recoil: { up: 1.3, side: 0.3, max: 4, recover: 9 },
      ads: { time: 0.1, fovMult: 0.8, spreadMult: 0.35, speedMult: 0.8, recoilMult: 0.75 },
    },
    revolver: { // the other sidearm: a headshot kills
      id: 'revolver', name: 'Revolver', desc: 'Slow and strong', rpm: 110, dmg: 52, headMult: 2, pellets: 1, semi: true, secondary: true,
      mag: 6, reserve: Infinity, reload: 2.2,
      spread: { stand: 0.5, move: 1.6, air: 3.2, slide: 1.8, crouch: 0.35 }, heatPerShot: 0.4,
      falloff: { start: 22, end: 50, min: 0.55 },
      recoil: { up: 4, side: 0.6, max: 7, recover: 7 },
      ads: { time: 0.13, fovMult: 0.75, spreadMult: 0.3, speedMult: 0.72, recoilMult: 0.75 },
    },
  },
};
// Only in the mode "Melee", everybody picks one in the loadout. reach = metres, angle = degrees left and right of the aim that still hit, rpm = swings per minute,
// back = damage factor from behind, move = how it is used: swing, chop (slow, from above) or stab.
const melee = (id, name, desc, move, dmg, rpm, reach, back, angle) => ({ id, name, desc, move, melee: true, dmg, rpm, reach, back, angle, headMult: 1, pellets: 1, mag: 1, reserve: Infinity, reload: 1,
  spread: { stand: 0, move: 0, air: 0, slide: 0, crouch: 0 }, heatPerShot: 0, falloff: { start: 9, end: 10, min: 1 }, recoil: { up: 0, side: 0, max: 1, recover: 9 }, ads: { time: 0.2, fovMult: 1, spreadMult: 1, speedMult: 1, recoilMult: 1 } });
Object.assign(CONFIG.weapons, {
  bat: melee('bat', 'Bat', 'Good at everything', 'swing', 55, 100, 2.5, 2, 40),
  katana: melee('katana', 'Katana', 'Longest reach', 'swing', 42, 120, 3, 2, 40),
  axe: melee('axe', 'Axe', 'Slow, hits hard', 'chop', 70, 75, 2.4, 1.5, 35),
  hammer: melee('hammer', 'Hammer', 'Very slow, huge hit', 'chop', 90, 48, 2.6, 1.5, 35),
  crowbar: melee('crowbar', 'Crowbar', 'Quick swings', 'swing', 36, 160, 2.3, 2, 40),
  bayonet: melee('bayonet', 'Bayonet', 'Deadly from behind', 'stab', 40, 150, 2.1, 2.5, 30),
});
export const MELEE_IDS = Object.keys(CONFIG.weapons).filter(id => CONFIG.weapons[id].melee);
export const WEAPON_IDS = Object.keys(CONFIG.weapons).filter(id => !CONFIG.weapons[id].secondary && !CONFIG.weapons[id].melee); // the guns you can choose
export const SIDEARMS = Object.keys(CONFIG.weapons).filter(id => CONFIG.weapons[id].secondary); // the second gun (Q)
export const POWERS = CONFIG.powers.list, POWER_IDS = Object.keys(POWERS);
export const limitsOf = mode => CONFIG.limits[mode] || [CONFIG.match.scoreLimits, CONFIG.match.defaultScore, 'Kills']; // [choices, normal, name]
export const nameOfKill = id => (id === 'kunai' ? CONFIG.kunai : CONFIG.weapons[id] || POWERS[id] || CONFIG.weapons.rifle).name; // a gun, the grenade or a kunai
export const weaponOf = id => CONFIG.weapons[id] || CONFIG.weapons[CONFIG.defaultWeapon];
// Player skins: client/assets/chars/<name>.glb. The server gives every player a random one that nobody else is using.
export const SKINS = ['adventurer', 'astronaut', 'banana', 'beach', 'business-man', 'casual', 'farmer', 'hoodie', 'king', 'punk', 'swat', 'woman', 'worker'];
