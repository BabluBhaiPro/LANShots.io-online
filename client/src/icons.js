// Small drawings for the powers, the menus and the phone buttons (SVG, 24 x 24, drawn in the colour of the text around them).
const L = 'fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"';
const DRAW = {
  dash: `<path ${L} d="M5 5l7 7-7 7M13 5l7 7-7 7"/>`,
  heal: '<path fill="currentColor" d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>',
  smoke: '<path fill="currentColor" d="M7 19a5 5 0 0 1-.6-9.96A6 6 0 0 1 18 9.6 4.8 4.8 0 0 1 17.500 19z"/>',
  flash: '<path fill="currentColor" d="M12 1l2.300 6.200L20.500 4 17.300 9.900 23 12l-5.700 2.100L20.500 20l-6.200-3.200L12 23l-2.300-6.200L3.500 20l3.200-5.900L1 12l5.700-2.100L3.500 4l6.200 3.200z"/>',
  scan: `<circle cx="12" cy="12" r="2.600" fill="currentColor"/><path ${L} d="M7.200 7.200a6.800 6.800 0 0 0 0 9.600M16.800 7.200a6.800 6.800 0 0 1 0 9.600M3.800 3.800a11.600 11.600 0 0 0 0 16.400M20.200 3.800a11.600 11.600 0 0 1 0 16.400"/>`,
  shield: '<path fill="currentColor" d="M12 2l8 3v6c0 5-3.300 9-8 11-4.700-2-8-6-8-11V5z"/>',
  kunai: `<path fill="currentColor" d="M22 2l-3.200 10.200-3.600-.7-.7-3.600L11.800 5.200z"/><path ${L} d="M15 9l-7 7"/><circle ${L} cx="5.500" cy="18.500" r="2.700"/>`,
  // phone buttons
  fire: '<path fill="currentColor" d="M14.200 3.200c2.600-1 4.900-1.300 6.600-1-.1 1.700-.5 4-1.500 6.600l-1.900 1.900-5-5zM11.300 6.700l5 5-7.700 7.700-5-5zM2.500 15.500l5 5-1.300 1.300c-.5.5-1.200.5-1.700 0l-3.300-3.300c-.5-.5-.5-1.200 0-1.700z"/>',
  aim: `<circle ${L} cx="12" cy="12" r="7"/><path ${L} d="M12 1.800v5M12 17.200v5M1.800 12h5M17.200 12h5"/><circle cx="12" cy="12" r="1.500" fill="currentColor"/>`,
  jump: `<circle cx="12" cy="6" r="2.300" fill="currentColor"/><path ${L} d="M5 3.500l4.500 6.500h5L19 3.500M12 10.500v3.500M12 14l-4 1.200.8 3M12 14l4 1.200-.8 3M6 22h12"/>`,
  slide: `<circle cx="6.500" cy="7" r="2.300" fill="currentColor"/><path ${L} d="M7 11.500l2.500 5.500h5.500l6.500 1M10 17l4.500-4 3 3.500M7.500 12.500l5-1.500M2 21.500h20"/>`,
  crouch: `<circle cx="13" cy="5.500" r="2.300" fill="currentColor"/><path ${L} d="M11.800 10l-3.300 5.500h6l-1 6M8.500 15.500l-2.500 2.500 1 3.500M12 10.500l3.500 2 3-1"/>`,
  stand: `<circle cx="12" cy="3.700" r="2.300" fill="currentColor"/><path ${L} d="M12 8.200v6.300l-3 7M12 14.500l3 7M12 8.700l-4 4.300M12 8.700l4 4.300"/>`,
  reload: `<path ${L} d="M20.500 12a8.500 8.500 0 1 1-2.600-6.100M21 2v5h-5"/><path fill="currentColor" d="M12 6.500c1.500 1.300 2.200 2.700 2.200 4.500v2.500H9.800V11c0-1.800.7-3.200 2.200-4.500zM9.800 14.500h4.400V17H9.800z"/>`,
  // menus
  swap: `<path ${L} d="M4 8.500h15M15 4l4.500 4.500L15 13M20 16.500H5M9 12.500l-4.500 4L9 20.500"/>`,
  board: '<path fill="currentColor" d="M3 13h5v8H3zM9.500 4h5v17h-5zM16 9.500h5V21h-5z"/>',
  gear: '<path fill="currentColor" fill-rule="evenodd" d="M10 2h4l.6 2.700 1.700.7 2.300-1.500 2.800 2.800-1.500 2.300.7 1.700 2.700.6v4l-2.700.6-.7 1.700 1.500 2.300-2.800 2.800-2.300-1.500-1.700.7L14 24h-4l-.6-2.700-1.700-.7-2.300 1.500-2.800-2.800L4.100 17l-.7-1.700L.7 14.700v-4l2.700-.6.7-1.700L2.600 6.100l2.800-2.800 2.300 1.500 1.700-.7zM12 8.500a4.200 4.200 0 1 0 0 8.400 4.200 4.200 0 0 0 0-8.400z" transform="translate(.6 .2) scale(.95 .93)"/>',
  leave: `<path ${L} d="M14 4H5v16h9M10 12h11M17 7.500l4.500 4.500-4.500 4.500"/>`,
  link: `<path ${L} d="M10 14a4.500 4.500 0 0 0 6.400 0l3.200-3.200a4.500 4.500 0 0 0-6.400-6.400L12 5.600M14 10a4.500 4.500 0 0 0-6.400 0l-3.200 3.200a4.500 4.500 0 0 0 6.400 6.400l1.200-1.200"/>`,
  edit: `<path ${L} d="M4 20l1-4.500L16 4.500l3.500 3.500L8.500 19z"/>`,
  check: `<path ${L} stroke-width="3.400" d="M4 12.500l5.500 5.500L20 6.500"/>`,
  flag: `<path ${L} d="M5.500 22V3"/><path fill="currentColor" d="M7 3.500c4-2 7 2 13 0v10c-6 2-9-2-13 0z"/>`,
  tag: '<path fill="currentColor" fill-rule="evenodd" d="M8 2h8a3 3 0 0 1 3 3v14a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3zm4 2.500a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400zM8.500 11v2h7v-2zm0 4v2h7v-2z"/>',
  boom: `<circle cx="10.500" cy="14.500" r="7" fill="currentColor"/><path ${L} d="M15.500 9l2-2c1-1 2.500-.5 3 .8"/>`,
};
export const icon = id => `<svg viewBox="0 0 24 24" aria-hidden="true">${DRAW[id] || ''}</svg>`;
export const iconURL = (id, color = '#ffffff') => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" color="${color}">${DRAW[id] || ''}</svg>`);
