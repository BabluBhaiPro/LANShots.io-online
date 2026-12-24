// Which key does what. Everything can be changed under Settings > Controls; the choice is saved with the other settings (settings.keys).
export const ACTIONS = [ // [name, text in the settings, key at the start]. Mouse buttons are called Mouse0 (left), Mouse1 (middle), Mouse2 (right), Mouse3 ...
  ['forward', 'Forward', 'KeyW'], ['fire', 'Shoot', 'Mouse0'], ['back', 'Back', 'KeyS'], ['aim', 'Aim', 'Mouse2'], ['left', 'Left', 'KeyA'], ['reload', 'Reload', 'KeyR'], ['right', 'Right', 'KeyD'], ['swap', 'Change gun', 'KeyQ'],
  ['jump', 'Jump, spawn', 'Space'], ['power1', 'Power 1', 'KeyE'], ['slide', 'Slide, crouch', 'ShiftLeft'], ['power2', 'Power 2', 'KeyF'], ['board', 'Scoreboard', 'Tab'], ['loadout', 'Loadout', 'KeyB'], ['kunai', 'Throw kunai', 'KeyG']];
export const DEFAULT_KEYS = Object.fromEntries(ACTIONS.map(([id, , code]) => [id, code]));
export const cleanKeys = saved => { // saved keys over the normal ones; nothing may be used twice
  const out = { ...DEFAULT_KEYS }; if (saved && typeof saved === 'object') for (const id in out) if (typeof saved[id] === 'string' && usable(saved[id])) out[id] = saved[id];
  if (saved && typeof saved === 'object') for (const id in out) if (!(id in saved) && Object.entries(out).some(([k, v]) => k !== id && v === out[id])) out[id] = ['KeyT', 'KeyV', 'KeyC', 'KeyX', 'KeyZ', 'KeyH'].find(c => !Object.values(out).includes(c)) || out[id]; // an action that is new since then, but its key is taken
  return new Set(Object.values(out)).size === ACTIONS.length ? out : { ...DEFAULT_KEYS };
};
export const usable = code => /^(Mouse\d|Key[A-Z]|Digit\d|Numpad\w+|Arrow\w+|Space|Tab|Enter|Backspace|Shift(Left|Right)|CapsLock|Minus|Equal|Bracket(Left|Right)|Semicolon|Quote|Backslash|IntlBackslash|Comma|Period|Slash|Insert|Delete|Home|End|Page(Up|Down))$/.test(code); // Ctrl, Alt and F keys belong to the browser (Ctrl+W closes the game!)
export const actionOf = (keys, code) => { for (const id in keys) if (keys[id] === code) return id; return ''; };
export function setKey(keys, id, code) { // a key that was used by something else is swapped with it
  const other = actionOf(keys, code), out = { ...keys, [id]: code }; if (other && other !== id) out[other] = keys[id]; return out;
}
const NAMES = { Mouse0: 'Left mouse', Mouse1: 'Middle mouse', Mouse2: 'Right mouse', ShiftLeft: 'Shift', ShiftRight: 'Right shift', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Backslash: '\\', IntlBackslash: '<', Comma: ',', Period: '.', Slash: '/', CapsLock: 'Caps', PageUp: 'Page up', PageDown: 'Page down' };
export const keyName = code => NAMES[code] || code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ').replace(/^Mouse(\d)$/, (_, n) => 'Mouse ' + (Number(n) + 1));
